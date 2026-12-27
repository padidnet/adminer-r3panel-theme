// Shared loader for the static demo root page and GitHub Pages 404 deep-link fallback.
const status = document.getElementById('status');
const detail = document.getElementById('detail');
const progress = document.getElementById('progress');
const progressBar = document.getElementById('progress-bar');
const progressLabel = document.getElementById('progress-label');

const PREFETCH_CACHE_PREFIX = 'adminer-demo-prefetch-';
const formatMiB = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MiB`;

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
    const manifestResponse = await fetch(new URL('static/manifest.json', baseUrl), {
      cache: 'no-store',
    });
    if (!manifestResponse.ok) {
      throw new Error(`Could not load the demo manifest (HTTP ${manifestResponse.status})`);
    }
    const manifest = await manifestResponse.json();
    const files = Array.isArray(manifest.files) ? manifest.files : [];
    const total = files.reduce((sum, file) => sum + Number(file.bytes || 0), 0);
    const cacheName = PREFETCH_CACHE_PREFIX + manifest.version;
    const cache = await caches.open(cacheName);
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

    const oldCaches = (await caches.keys()).filter(
      (name) => name.startsWith(PREFETCH_CACHE_PREFIX) && name !== cacheName,
    );
    await Promise.all(oldCaches.map((name) => caches.delete(name)));

    status.textContent = 'Starting PHP runtime…';
    detail.textContent = 'Initializing the in-browser PHP 8.4 server and Adminer.';
    const registration = await navigator.serviceWorker.register(
      new URL('sw.mjs', baseUrl).href,
      { scope: basePath, type: 'module' },
    );
    await navigator.serviceWorker.ready;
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
