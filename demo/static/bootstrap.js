// Shared loader for the static demo root page and GitHub Pages 404 deep-link fallback.
const status = document.getElementById('status');
const detail = document.getElementById('detail');
const progress = document.getElementById('progress');
const progressBar = document.getElementById('progress-bar');
const progressLabel = document.getElementById('progress-label');

const ASSET_CACHE_NAME = 'adminer-demo-assets';
const LEGACY_CACHE_PREFIX = 'adminer-demo-prefetch-';
const HASH_LENGTH = 16;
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

async function readVerifiedResponse(response, expectedHash, onBytes) {
  const chunks = [];
  let size = 0;
  if (!response.body) {
    const buffer = await response.arrayBuffer();
    size = buffer.byteLength;
    onBytes(size);
    chunks.push(new Uint8Array(buffer));
  } else {
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.byteLength;
      onBytes(value.byteLength);
    }
  }
  const buffer = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.byteLength;
  }
  if (expectedHash) {
    const actualHash = await hashPrefix(buffer.buffer);
    if (actualHash && actualHash !== expectedHash) {
      throw new Error(`Checksum mismatch for ${new URL(response.url).pathname}`);
    }
  }
  return new Response(buffer, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

async function hashPrefix(buffer) {
  if (!globalThis.crypto?.subtle) return null;
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, HASH_LENGTH);
}

async function migrateLegacyAsset(cache, url, expectedHash) {
  if (!expectedHash) return false;
  const targetPath = new URL(url).pathname;
  const legacyNames = (await caches.keys()).filter((name) =>
    name.startsWith(LEGACY_CACHE_PREFIX),
  );
  for (const name of legacyNames) {
    const legacy = await caches.open(name);
    for (const key of await legacy.keys()) {
      if (new URL(key.url).pathname !== targetPath) continue;
      const candidate = await legacy.match(key);
      if (!candidate) continue;
      const actualHash = await hashPrefix(await candidate.clone().arrayBuffer());
      if (actualHash !== expectedHash) continue;
      await cache.put(url, candidate.clone());
      return true;
    }
  }
  return false;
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
    const cache = await caches.open(ASSET_CACHE_NAME);
    let manifestResponse = null;
    if (!navigator.serviceWorker.controller) {
      // A hard reload bypasses the service worker and HTTP cache; reuse the
      // cached manifest so only the document itself needs the network.
      const manifestPath = new URL(manifestUrl).pathname;
      for (const request of await cache.keys()) {
        if (new URL(request.url).pathname !== manifestPath) continue;
        manifestResponse = await cache.match(request);
        if (manifestResponse) break;
      }
    }
    if (!manifestResponse) {
      manifestResponse = await fetch(manifestUrl, { cache: 'no-store' });
    }
    if (!manifestResponse.ok) {
      throw new Error(`Could not load the demo manifest (HTTP ${manifestResponse.status})`);
    }
    const manifestBuffer = await manifestResponse.arrayBuffer();
    const manifestHash = await hashPrefix(manifestBuffer);
    const manifest = JSON.parse(new TextDecoder().decode(manifestBuffer));
    const files = Array.isArray(manifest.files) ? manifest.files : [];
    const total = files.reduce((sum, file) => sum + Number(file.bytes || 0), 0);
    const manifestCacheUrl = manifestHash
      ? `${manifestUrl}?h=${manifestHash}`
      : manifestUrl;
    if (manifestHash) {
      await cache.put(
        manifestCacheUrl,
        new Response(manifestBuffer, { headers: { 'Content-Type': 'application/json' } }),
      );
    }
    const expectedUrls = new Set([manifestCacheUrl]);
    let loaded = 0;
    setProgress(0, total);

    for (const file of files) {
      const url = new URL(file.url, baseUrl).href;
      expectedUrls.add(url);
      let present = Boolean(await cache.match(url));
      if (!present && file.hash) {
        present = await migrateLegacyAsset(cache, url, file.hash);
      }
      if (present) {
        loaded += Number(file.bytes || 0);
        setProgress(loaded, total);
        continue;
      }
      const networkResponse = await fetch(url, { cache: 'no-store' });
      if (!networkResponse.ok) {
        throw new Error(`Could not load ${file.url} (HTTP ${networkResponse.status})`);
      }
      const verifiedResponse = await readVerifiedResponse(
        networkResponse,
        file.hash,
        (bytes) => {
          loaded += bytes;
          setProgress(loaded, total);
        },
      );
      await cache.put(url, verifiedResponse);
    }
    setProgress(Math.max(loaded, total), total);

    const staleRequests = (await cache.keys()).filter(
      (request) => !expectedUrls.has(request.url),
    );
    await Promise.all(staleRequests.map((request) => cache.delete(request)));
    const legacyCaches = (await caches.keys()).filter((name) =>
      name.startsWith(LEGACY_CACHE_PREFIX),
    );
    await Promise.all(legacyCaches.map((name) => caches.delete(name)));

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
