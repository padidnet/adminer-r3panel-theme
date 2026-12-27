// Shared loader for the static demo root page and GitHub Pages 404 deep-link fallback.
const status = document.getElementById('status');
const detail = document.getElementById('detail');
const progress = document.getElementById('progress');
const progressBar = document.getElementById('progress-bar');
const progressLabel = document.getElementById('progress-label');

const PREFETCH_CACHE_PREFIX = 'adminer-demo-prefetch-';
const UPDATE_CHECK_KEY = 'adminerThemeDemoLastUpdateCheck';
const UPDATE_CHECK_INTERVAL = 5 * 60 * 1000;
const formatMiB = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MiB`;

function markUpdateChecked() {
  try {
    localStorage.setItem(UPDATE_CHECK_KEY, String(Date.now()));
  } catch {
    // Update throttling is optional when storage is unavailable.
  }
}

function shouldCheckForUpdates() {
  try {
    const last = Number(localStorage.getItem(UPDATE_CHECK_KEY) || '0');
    if (Number.isFinite(last) && Date.now() - last < UPDATE_CHECK_INTERVAL) return false;
    localStorage.setItem(UPDATE_CHECK_KEY, String(Date.now()));
  } catch {
    return true;
  }
  return true;
}

function setProgress(loaded, total) {
  if (!progress || !progressBar || !progressLabel) return;
  const percent = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 0;
  progress.hidden = false;
  progressBar.style.width = `${percent}%`;
  progressLabel.textContent = `${formatMiB(loaded)} / ${formatMiB(total)} (${percent}%)`;
}

async function readResponseBytes(response, onBytes) {
  if (!response.body) {
    const buffer = await response.arrayBuffer();
    onBytes(buffer.byteLength);
    return;
  }
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    onBytes(value.byteLength);
  }
}

async function waitForActiveWorker(registration) {
  const deadline = Date.now() + 15000;
  while ((registration.installing || registration.waiting) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

export async function startStaticDemo({ basePath, deepLink = false }) {
  try {
    if (!('serviceWorker' in navigator)) {
      throw new Error('This demo requires browser Service Worker support.');
    }
    if (!('caches' in window)) {
      throw new Error('This demo requires browser Cache Storage support.');
    }
    const baseUrl = new URL(basePath, location.origin);
    const manifestUrl = new URL('static/manifest.json', baseUrl).href;
    let manifestResponse = null;
    if (!navigator.serviceWorker.controller) {
      // A hard reload bypasses the service worker and HTTP cache; reuse the
      // cached manifest so only the document itself needs the network.
      const cachedNames = (await caches.keys()).filter((name) =>
        name.startsWith(PREFETCH_CACHE_PREFIX),
      );
      for (const name of cachedNames) {
        const cachedManifest = await (await caches.open(name)).match(manifestUrl);
        if (cachedManifest) {
          manifestResponse = cachedManifest;
          break;
        }
      }
    }
    if (!manifestResponse) {
      manifestResponse = await fetch(manifestUrl, { cache: 'no-store' });
    }
    if (!manifestResponse.ok) {
      throw new Error(`Could not load the demo manifest (HTTP ${manifestResponse.status})`);
    }
    const manifestCopy = manifestResponse.clone();
    const manifest = await manifestResponse.json();
    const files = Array.isArray(manifest.files) ? manifest.files : [];
    const total = files.reduce((sum, file) => sum + Number(file.bytes || 0), 0);
    const cacheName = PREFETCH_CACHE_PREFIX + manifest.version;
    const cache = await caches.open(cacheName);
    await cache.put(manifestUrl, manifestCopy);
    let loaded = 0;
    setProgress(0, total);

    for (const file of files) {
      const url = new URL(file.url, baseUrl).href;
      let response = await cache.match(url);
      if (response) {
        await readResponseBytes(response, (bytes) => {
          loaded += bytes;
          setProgress(loaded, total);
        });
        continue;
      }
      const networkResponse = await fetch(url, { cache: 'no-store' });
      if (!networkResponse.ok) {
        throw new Error(`Could not load ${file.url} (HTTP ${networkResponse.status})`);
      }
      const cacheWrite = cache.put(url, networkResponse.clone());
      await readResponseBytes(networkResponse, (bytes) => {
        loaded += bytes;
        setProgress(loaded, total);
      });
      await cacheWrite;
    }
    setProgress(Math.max(loaded, total), total);

    // Cache the small demo shell too, so later visits and offline reloads are
    // served entirely by the service worker instead of GitHub Pages.
    for (const path of ['index.html', '404.html']) {
      const url = new URL(path, baseUrl).href;
      if (await cache.match(url)) continue;
      try {
        const response = await fetch(url, { cache: 'no-store' });
        if (response.ok) await cache.put(url, response);
      } catch {
        // The shell cache is an offline optimization; keep going if one file fails.
      }
    }

    const oldCaches = (await caches.keys()).filter(
      (name) => name.startsWith(PREFETCH_CACHE_PREFIX) && name !== cacheName,
    );
    await Promise.all(oldCaches.map((name) => caches.delete(name)));

    status.textContent = 'Starting PHP runtime…';
    detail.textContent = 'Initializing the in-browser PHP 8.4 server and Adminer.';
    let registration = await navigator.serviceWorker.getRegistration(basePath);
    if (!registration || !registration.active) {
      registration = await navigator.serviceWorker.register(
        new URL('sw.mjs', baseUrl).href,
        { scope: basePath, type: 'module' },
      );
      markUpdateChecked();
    } else if (navigator.onLine && shouldCheckForUpdates()) {
      // Revalidate the worker occasionally so deployments are picked up;
      // Adminer's own requests stay local through the active service worker.
      try {
        await registration.update();
      } catch {
        // Offline or transient update failures keep the active worker usable.
      }
    }
    registration = (await navigator.serviceWorker.ready) || registration;
    await waitForActiveWorker(registration);

    if (deepLink) {
      location.replace(location.href);
    } else {
      location.href = new URL('app/index.php', baseUrl).href;
    }
  } catch (error) {
    if (status) status.textContent = 'Could not start the serverless Adminer demo';
    if (detail) detail.textContent = error instanceof Error ? error.message : String(error);
  }
}
