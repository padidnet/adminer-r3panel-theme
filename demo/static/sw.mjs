import { PhpCgiWebBase } from './vendor/php-cgi-wasm/PhpCgiWebBase.mjs';
import Php84CgiWorker from './vendor/php-cgi-wasm/php8.4-cgi-worker.mjs';

const ASSET_HASHES = __ASSET_HASHES__;
const CACHE_NAME = 'adminer-demo-assets';
const APP_STATIC_CACHE = 'adminer-demo-app-static';
const LEGACY_CACHE_PREFIX = 'adminer-demo-prefetch-';
const HASH_LENGTH = 16;
const baseUrl = new URL('./', import.meta.url);
const scopePath = new URL('./', self.location.href).pathname;
const prefix = scopePath + 'app/';
const seedVersion = ASSET_HASHES['static/files/demo.sqlite'];

function assetUrl(path) {
  const key = path.replace(/^(\.\/|\/)+/, '');
  const hash = ASSET_HASHES[key];
  const suffix = hash ? '?h=' + hash : '';
  return new URL(path + suffix, baseUrl).href;
}

async function hashPrefix(buffer) {
  if (!globalThis.crypto?.subtle) return null;
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, HASH_LENGTH);
}

async function migrateLegacyAsset(cache, url, expectedHash) {
  if (!expectedHash) return null;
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
      return candidate;
    }
  }
  return null;
}

// The page prefetches runtime assets into Cache Storage with visible progress.
// Serve those responses to the PHP runtime so they are not fetched from the
// network a second time when this worker initializes.
const prefetchCache = caches.open(CACHE_NAME);
const networkFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  if (request.method === 'GET') {
    const cache = await prefetchCache;
    const cached = await cache.match(request.url);
    if (cached) return cached;
    const expectedHash = new URL(request.url).searchParams.get('h');
    if (expectedHash) {
      const migrated = await migrateLegacyAsset(cache, request.url, expectedHash);
      if (migrated) return migrated;
    }
    const response = await networkFetch(input, init);
    if (response.ok && expectedHash) {
      try {
        await cache.put(request.url, response.clone());
      } catch {
        // A cache write failure should not prevent the runtime from loading.
      }
    }
    return response;
  }
  return networkFetch(input, init);
};

class DemoPhpCgiWorker extends PhpCgiWebBase {
  constructor(options) {
    super(Promise.resolve({ default: Php84CgiWorker }), { version: '8.4', ...options });
  }

  async _request(request, php) {
    const previousMethod = this._requestMethod;
    this._requestMethod = (request.method || 'GET').toUpperCase();
    try {
      return await super._request(request, php);
    } finally {
      this._requestMethod = previousMethod;
    }
  }

  async _waitForPreloads(php) {
    const required = [
      '/preload/www/index.php',
      '/preload/www/adminer.php',
      '/preload/www/demo-shim.js',
      '/preload/www/adminer.js',
      '/preload/www/adminer.css',
      '/preload/seed/demo.sqlite',
    ];
    const deadline = Date.now() + 20000;
    for (;;) {
      const missing = required.filter((path) => !php.FS.analyzePath(path).exists);
      if (!missing.length) return;
      if (Date.now() >= deadline) {
        throw new Error('Timed out waiting for preloaded files: ' + missing.join(', '));
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  async _beforeRequest(php) {
    let stage = 'wait-preloads';
    try {
      // php-cgi-wasm 0.2.0 starts FS.createPreloadedFile() asynchronously without
      // awaiting it; wait for our demo files before touching them.
      await this._waitForPreloads(php);
      // Runtime refresh already hydrated IndexedDB and loaded init settings.
      this.initialized = true;
      const seed = '/preload/seed/demo.sqlite';
      const persist = '/persist/demo.sqlite';
      const live = '/preload/www/demo.sqlite';
      const marker = '/config/demo-seed-version';
      stage = 'read-marker';
      let version = '';
      if (php.FS.analyzePath(marker).exists) {
        version = new TextDecoder().decode(php.FS.readFile(marker)).trim();
      }
      stage = 'seed-persist';
      if (!php.FS.analyzePath(persist).exists || version !== seedVersion) {
        php.FS.writeFile(persist, php.FS.readFile(seed));
        stage = 'write-marker';
        php.FS.writeFile(marker, seedVersion, { encoding: 'utf8' });
      }
      stage = 'copy-live';
      php.FS.writeFile(live, php.FS.readFile(persist));
    } catch (error) {
      if (error && typeof error === 'object') error.demoStage = stage;
      throw error;
    }
  }

  async _afterRequest(php) {
    const method = this._requestMethod || 'GET';
    // Read-only GET requests do not modify the persisted demo database.
    // Skipping the IndexedDB sync keeps cached page loads fast; mutations
    // (POST/PUT/PATCH/DELETE) are still persisted immediately.
    if (method === 'GET' || method === 'HEAD') return;
    const persist = '/persist/demo.sqlite';
    const live = '/preload/www/demo.sqlite';
    if (php.FS.analyzePath(live).exists) {
      php.FS.writeFile(persist, php.FS.readFile(live));
    }
    await super._afterRequest(php);
  }

  _errorResponse(request, error) {
    const details = {};
    if (error && typeof error === 'object') {
      for (const key of ['name', 'message', 'code', 'errno', 'demoStage']) {
        if (error[key] !== undefined) details[key] = String(error[key]);
      }
    } else {
      details.message = String(error);
    }
    console.error('php-wasm request failed', details);
    return new Response(
      '500: Internal Server Error.\n' + JSON.stringify(details, null, 2) + '\n',
      { status: 500, headers: { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' } },
    );
  }
}

const php = new DemoPhpCgiWorker({
  prefix,
  docroot: '/preload/www',
  entrypoint: 'index.php',
  staticFS: false,
  staticCacheTime: 0,
  locateFile: (path) => {
    if (path === 'libxml2.so') return 'data:,';
    if (/^[0-9a-f]{40}\.wasm$/i.test(path)) {
      return assetUrl('./vendor/php-cgi-wasm/' + path);
    }
    return undefined;
  },
  sharedLibs: [
    { name: 'php8.4-sqlite.so', url: assetUrl('./vendor/php-wasm-sqlite/php8.4-sqlite.so'), ini: true },
    { name: 'libsqlite3.so', url: assetUrl('./vendor/php-wasm-sqlite/libsqlite3.so'), ini: false },
    { name: 'php8.4-zlib.so', url: assetUrl('./vendor/php-wasm-zlib/php8.4-zlib.so'), ini: true },
    { name: 'libz.so', url: assetUrl('./vendor/php-wasm-zlib/libz.so'), ini: false },
  ],
  files: [
    { parent: '/preload/www/', name: 'index.php', url: assetUrl('./static/files/index.php.txt') },
    { parent: '/preload/www/', name: 'adminer.php', url: assetUrl('./static/files/adminer.php.txt') },
    { parent: '/preload/www/', name: 'demo-shim.js', url: assetUrl('./static/files/demo-shim.js') },
    { parent: '/preload/www/', name: 'adminer.js', url: assetUrl('./static/files/adminer.js') },
    { parent: '/preload/www/', name: 'adminer.css', url: assetUrl('./static/files/adminer.css') },
    { parent: '/preload/seed/', name: 'demo.sqlite', url: assetUrl('./static/files/demo.sqlite') },
  ],
  types: {
    css: 'text/css; charset=utf-8',
    js: 'text/javascript; charset=utf-8',
    sqlite: 'application/octet-stream',
    svg: 'image/svg+xml',
  },
});

const resultPattern = new RegExp(
  '^' + prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + 'result-[a-z0-9-]+$',
  'i',
);

self.addEventListener('install', (event) => php.handleInstallEvent(event));
self.addEventListener('activate', (event) => php.handleActivateEvent(event));
self.addEventListener('message', (event) => php.handleMessageEvent(event));
async function serveCachedDemoFile(request, url) {
  const cache = await prefetchCache;
  let key = url.href;
  if (url.pathname === scopePath || url.pathname === scopePath + 'index.html') {
    key = assetUrl('./index.html');
  } else if (url.pathname === scopePath + '404.html') {
    key = assetUrl('./404.html');
  } else if (url.pathname === scopePath + 'static/manifest.json') {
    key = assetUrl('./static/manifest.json');
  }
  const cached = (await cache.match(key)) || (await cache.match(url.href));
  if (cached) return cached;
  const expectedHash = new URL(key).searchParams.get('h');
  if (expectedHash) {
    const migrated = await migrateLegacyAsset(cache, key, expectedHash);
    if (migrated) return migrated;
  }
  const response = await networkFetch(url.href, {
    cache: 'no-store',
    credentials: 'same-origin',
  });
  if (response.ok && response.type === 'basic') {
    try {
      let matchesHash = true;
      if (expectedHash) {
        const actualHash = await hashPrefix(await response.clone().arrayBuffer());
        matchesHash = !actualHash || actualHash === expectedHash;
      }
      if (matchesHash) await cache.put(key, response.clone());
    } catch {
      // The fallback response is still usable even when caching is unavailable.
    }
  }
  return response;
}

const appAssetRoutes = new Map([
  [prefix + 'adminer.css', { asset: './static/files/adminer.css', type: 'text/css; charset=utf-8' }],
  [prefix + 'adminer.js', { asset: './static/files/adminer.js', type: 'text/javascript; charset=utf-8' }],
  [prefix + 'demo-shim.js', { asset: './static/files/demo-shim.js', type: 'text/javascript; charset=utf-8' }],
]);

async function servePreloadedAppAsset(request, spec) {
  const cache = await prefetchCache;
  const cached = await cache.match(assetUrl(spec.asset));
  if (cached) {
    try {
      const body = await cached.arrayBuffer();
      return new Response(body, {
        status: 200,
        headers: { 'Content-Type': spec.type, 'Cache-Control': 'no-store' },
      });
    } catch {
      // Fall back to the PHP runtime if the cached response is unavailable.
    }
  }
  return php.request(request);
}

async function serveAdminerStaticFile(request, url) {
  const cache = await caches.open(APP_STATIC_CACHE);
  const key = url.href;
  const cached = await cache.match(key);
  if (cached) return cached;
  const response = await php.request(request);
  if (response instanceof Response && response.ok) {
    try {
      await cache.put(key, response.clone());
    } catch {
      // Do not fail the response if the static cache is unavailable.
    }
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method === 'GET' && resultPattern.test(url.pathname)) {
    event.respondWith(
      caches
        .open('php-wasm-demo-results')
        .then((cache) => cache.match(url.pathname))
        .then(
          (response) =>
            response ||
            new Response('Result expired. Please resubmit the form.', {
              status: 404,
              headers: { 'Content-Type': 'text/plain; charset=utf-8' },
            }),
        ),
    );
    return;
  }
  // Keep every demo-owned request off the GitHub network once the worker is
  // active: Adminer routes go to the local PHP-WASM runtime, and shell/assets
  // are served from Cache Storage.
  if (
    event.request.method === 'GET' &&
    url.origin === self.location.origin &&
    url.pathname.startsWith(scopePath) &&
    !url.pathname.startsWith(prefix)
  ) {
    event.respondWith(serveCachedDemoFile(event.request, url));
    return;
  }
  if (
    event.request.method === 'GET' &&
    url.origin === self.location.origin &&
    url.pathname.startsWith(prefix)
  ) {
    const preloaded = appAssetRoutes.get(url.pathname);
    if (preloaded) {
      event.respondWith(servePreloadedAppAsset(event.request, preloaded));
      return;
    }
    if (url.pathname === prefix + 'index.php' && url.searchParams.has('file')) {
      event.respondWith(serveAdminerStaticFile(event.request, url));
      return;
    }
  }
  php.handleFetchEvent(event);
});
