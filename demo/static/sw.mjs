import { PhpCgiWebBase } from './vendor/php-cgi-wasm/PhpCgiWebBase.mjs';
import Php84CgiWorker from './vendor/php-cgi-wasm/php8.4-cgi-worker.mjs';

const ASSET_VERSION = '__ASSET_VERSION__';
const baseUrl = new URL('./', import.meta.url);
const prefix = new URL('./', self.location.href).pathname + 'app/';
const assetUrl = (path) => new URL(path + '?v=' + ASSET_VERSION, baseUrl).href;

class DemoPhpCgiWorker extends PhpCgiWebBase {
  constructor(options) {
    super(Promise.resolve({ default: Php84CgiWorker }), { version: '8.4', ...options });
  }

  async _beforeRequest(php) {
    await super._beforeRequest(php);
    const seed = '/preload/seed/demo.sqlite';
    const persist = '/persist/demo.sqlite';
    const live = '/preload/www/demo.sqlite';
    const marker = '/config/demo-seed-version';
    let version = '';
    if (php.FS.analyzePath(marker).exists) {
      version = new TextDecoder().decode(php.FS.readFile(marker)).trim();
    }
    if (!php.FS.analyzePath(persist).exists || version !== ASSET_VERSION) {
      php.FS.writeFile(persist, php.FS.readFile(seed));
      php.FS.writeFile(marker, ASSET_VERSION, { encoding: 'utf8' });
    }
    php.FS.writeFile(live, php.FS.readFile(persist));
  }

  async _afterRequest(php) {
    const persist = '/persist/demo.sqlite';
    const live = '/preload/www/demo.sqlite';
    if (php.FS.analyzePath(live).exists) {
      php.FS.writeFile(persist, php.FS.readFile(live));
    }
    await super._afterRequest(php);
  }
}

const php = new DemoPhpCgiWorker({
  prefix,
  docroot: '/preload/www',
  entrypoint: 'index.php',
  staticFS: false,
  staticCacheTime: 0,
  locateFile: (path) => (path === 'libxml2.so' ? 'data:,' : undefined),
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
  php.handleFetchEvent(event);
});
