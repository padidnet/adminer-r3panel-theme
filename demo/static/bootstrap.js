// Shared loader for the static demo root page and GitHub Pages 404 deep-link fallback.
const status = document.getElementById('status');
const detail = document.getElementById('detail');
const progress = document.getElementById('progress');
const progressBar = document.getElementById('progress-bar');
const progressLabel = document.getElementById('progress-label');
const assetList = document.getElementById('asset-list');

const ASSET_CACHE_NAME = 'adminer-demo-assets';
const LEGACY_CACHE_PREFIX = 'adminer-demo-prefetch-';
const HASH_LENGTH = 16;
const DOWNLOAD_CONCURRENCY = 5;
const UPDATE_CHECK_KEY = 'adminerThemeDemoLastUpdateCheck';
const UPDATE_CHECK_INTERVAL = 5 * 60 * 1000;
const formatMiB = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
const formatSize = (bytes) =>
  bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MiB`
    : `${Math.max(1, Math.round(bytes / 1024))} KiB`;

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

function setOverallProgress(loaded, total, phase = 'downloading') {
  if (!progress || !progressBar || !progressLabel) return;
  const percent = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 100;
  progress.hidden = false;
  progress.dataset.phase = phase;
  progressBar.style.width = `${percent}%`;
  progressLabel.textContent =
    total > 0
      ? `${formatMiB(Math.min(loaded, total))} / ${formatMiB(total)} (${percent}%)`
      : 'All assets cached';
}

async function hashPrefix(buffer) {
  if (!globalThis.crypto?.subtle) return null;
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, HASH_LENGTH);
}

function createAssetEntry(file, baseUrl) {
  const label =
    file.label ||
    new URL(file.url, baseUrl).pathname.split('/').filter(Boolean).pop() ||
    'Asset';
  const item = document.createElement('li');
  item.className = 'asset-row';
  item.dataset.state = 'checking';
  const head = document.createElement('div');
  head.className = 'asset-head';
  const name = document.createElement('span');
  name.className = 'asset-name';
  name.textContent = label;
  name.title = label;
  const stateText = document.createElement('span');
  stateText.className = 'asset-state';
  stateText.textContent = 'Checking…';
  head.append(name, stateText);
  const bar = document.createElement('div');
  bar.className = 'asset-bar';
  const fill = document.createElement('div');
  fill.className = 'asset-fill';
  bar.appendChild(fill);
  item.append(head, bar);
  assetList?.appendChild(item);
  return {
    file,
    label,
    url: new URL(file.url, baseUrl).href,
    total: Math.max(0, Number(file.bytes || 0)),
    item,
    fill,
    stateText,
    needed: false,
  };
}

function updateAssetEntry(entry, state, loadedBytes = 0, message = '') {
  entry.item.dataset.state = state;
  let percent = 0;
  let text = 'Checking…';
  if (state === 'queued') {
    text = 'Queued';
  } else if (state === 'downloading') {
    percent =
      entry.total > 0
        ? Math.max(0, Math.min(100, Math.round((loadedBytes / entry.total) * 100)))
        : 0;
    text =
      entry.total > 0
        ? `${formatSize(loadedBytes)} / ${formatSize(entry.total)}`
        : 'Downloading…';
  } else if (state === 'verifying') {
    percent = 100;
    text = 'Verifying…';
  } else if (state === 'verified') {
    percent = 100;
    text = `Verified · ${formatSize(entry.total)}`;
  } else if (state === 'cached') {
    percent = 100;
    text = `Cached · ${formatSize(entry.total)}`;
  } else if (state === 'failed') {
    percent = 100;
    text = message || 'Failed';
  }
  entry.fill.style.width = `${percent}%`;
  entry.stateText.textContent = text;
}

async function readVerifiedResponse(response, expectedHash, onBytes, onVerifying) {
  const chunks = [];
  let size = 0;
  if (!response.body) {
    const buffer = await response.arrayBuffer();
    size = buffer.byteLength;
    onBytes?.(size);
    chunks.push(new Uint8Array(buffer));
  } else {
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.byteLength;
      onBytes?.(value.byteLength);
    }
  }
  const buffer = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.byteLength;
  }
  onVerifying?.();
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
    const entries = files.map((file) => {
      const entry = createAssetEntry(file, baseUrl);
      expectedUrls.add(entry.url);
      return entry;
    });
    if (status && entries.length) status.textContent = 'Checking cached assets…';

    const cachedChecks = await Promise.all(
      entries.map(async (entry) => Boolean(await cache.match(entry.url))),
    );
    let cachedCount = 0;
    let totalBytes = 0;
    for (let index = 0; index < entries.length; index++) {
      const entry = entries[index];
      if (cachedChecks[index]) {
        cachedCount++;
        updateAssetEntry(entry, 'cached');
      } else {
        entry.needed = true;
        totalBytes += entry.total;
        updateAssetEntry(entry, 'queued');
      }
    }
    const neededEntries = entries.filter((entry) => entry.needed);
    let loadedBytes = 0;
    let failure = null;
    const activeDownloads = new Set();
    const activeVerifications = new Set();

    const updatePhase = () => {
      if (failure) return;
      if (activeVerifications.size > 0) {
        if (progress) progress.dataset.phase = 'verifying';
      } else if (activeDownloads.size > 0) {
        if (progress) progress.dataset.phase = 'downloading';
      }
      if (status) {
        if (activeDownloads.size && activeVerifications.size) {
          status.textContent = `Downloading ${activeDownloads.size} · verifying ${activeVerifications.size}…`;
        } else if (activeVerifications.size) {
          status.textContent = `Verifying ${activeVerifications.size} asset${activeVerifications.size === 1 ? '' : 's'}…`;
        } else if (activeDownloads.size) {
          status.textContent = cachedCount
            ? `Updating ${neededEntries.length} of ${entries.length} assets…`
            : `Downloading ${neededEntries.length} assets…`;
        }
      }
      if (detail) {
        detail.textContent = activeVerifications.size
          ? 'Checking SHA-256 checksums before caching.'
          : `Fetching up to ${DOWNLOAD_CONCURRENCY} assets in parallel.`;
      }
    };

    setOverallProgress(0, totalBytes, totalBytes > 0 ? 'downloading' : 'done');
    if (neededEntries.length) {
      if (status) {
        status.textContent = cachedCount
          ? `Updating ${neededEntries.length} of ${entries.length} assets…`
          : `Downloading ${neededEntries.length} assets…`;
      }
      if (detail) detail.textContent = `Fetching up to ${DOWNLOAD_CONCURRENCY} assets in parallel.`;
    } else {
      if (status) status.textContent = 'All assets cached';
      if (detail) detail.textContent = 'Cached files match the current manifest.';
    }

    const loadEntry = async (entry) => {
      if (failure) return;
      activeDownloads.add(entry);
      updateAssetEntry(entry, 'downloading', 0);
      updatePhase();
      try {
        if (entry.file.hash && (await migrateLegacyAsset(cache, entry.url, entry.file.hash))) {
          activeDownloads.delete(entry);
          loadedBytes += entry.total;
          updateAssetEntry(entry, 'cached');
          setOverallProgress(
            Math.min(loadedBytes, totalBytes),
            totalBytes,
            activeVerifications.size ? 'verifying' : 'downloading',
          );
          updatePhase();
          return;
        }
        const response = await fetch(entry.url, { cache: 'no-store' });
        if (!response.ok) {
          throw new Error(`Could not load ${entry.file.url} (HTTP ${response.status})`);
        }
        let fileBytes = 0;
        const verifiedResponse = await readVerifiedResponse(
          response,
          entry.file.hash,
          (bytes) => {
            fileBytes += bytes;
            loadedBytes += bytes;
            updateAssetEntry(entry, 'downloading', fileBytes);
            setOverallProgress(
              Math.min(loadedBytes, totalBytes),
              totalBytes,
              activeVerifications.size ? 'verifying' : 'downloading',
            );
          },
          () => {
            activeDownloads.delete(entry);
            activeVerifications.add(entry);
            updateAssetEntry(entry, 'verifying', entry.total);
            setOverallProgress(Math.min(loadedBytes, totalBytes), totalBytes, 'verifying');
            updatePhase();
          },
        );
        await cache.put(entry.url, verifiedResponse);
        activeVerifications.delete(entry);
        updateAssetEntry(entry, 'verified', entry.total);
        updatePhase();
      } catch (error) {
        activeDownloads.delete(entry);
        activeVerifications.delete(entry);
        failure = error;
        updateAssetEntry(entry, 'failed', entry.total, 'Failed');
        if (progress) progress.dataset.phase = 'failed';
        throw error;
      }
    };

    if (neededEntries.length) {
      let cursor = 0;
      const worker = async () => {
        while (!failure) {
          const index = cursor++;
          if (index >= neededEntries.length) return;
          try {
            await loadEntry(neededEntries[index]);
          } catch {
            return;
          }
        }
      };
      const workerCount = Math.min(DOWNLOAD_CONCURRENCY, neededEntries.length);
      await Promise.all(Array.from({ length: workerCount }, () => worker()));
      if (failure) throw failure;
      setOverallProgress(totalBytes, totalBytes, 'done');
    } else {
      setOverallProgress(0, 0, 'done');
    }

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
