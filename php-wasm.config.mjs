// Adminer r3panel theme showcase built with php-wasm-static-template.
// Theme assets come from the root `npm run build` output (adminer.js/adminer.css).
export default {
  dependencies: [
    "php-cgi-wasm@latest",
    "php-wasm-sqlite@latest",
    "php-wasm-zlib@latest",
  ],
  phpVersion: "8.4",
  entrypoint: "index.php",
  extensions: [
    {
      package: "php-wasm-sqlite",
      files: [
        {
          file: "php8.4-sqlite.so",
          output: "vendor/php-wasm-sqlite/php8.4-sqlite.so",
          label: "PHP SQLite extension",
          lib: { name: "php8.4-sqlite.so", ini: true },
        },
        {
          file: "libsqlite3.so",
          output: "vendor/php-wasm-sqlite/libsqlite3.so",
          label: "SQLite library",
          lib: { name: "libsqlite3.so", ini: false },
        },
      ],
    },
    {
      package: "php-wasm-zlib",
      files: [
        {
          file: "php8.4-zlib.so",
          output: "vendor/php-wasm-zlib/php8.4-zlib.so",
          label: "PHP zlib extension",
          lib: { name: "php8.4-zlib.so", ini: true },
        },
        {
          file: "libz.so",
          output: "vendor/php-wasm-zlib/libz.so",
          label: "zlib library",
          lib: { name: "libz.so", ini: false },
        },
      ],
    },
  ],
  preload: [
    {
      source: "demo/static/files/index.php",
      output: "static/files/index.php.txt",
      label: "Adminer demo wrapper",
      parent: "/preload/www/",
      name: "index.php",
    },
    {
      source: "demo/adminer.php",
      output: "static/files/adminer.php.txt",
      label: "Adminer",
      parent: "/preload/www/",
      name: "adminer.php",
    },
    {
      source: "adminer.js",
      output: "static/files/adminer.js",
      label: "Adminer theme JS",
      parent: "/preload/www/",
      name: "adminer.js",
    },
    {
      source: "adminer.css",
      output: "static/files/adminer.css",
      label: "Adminer theme CSS",
      parent: "/preload/www/",
      name: "adminer.css",
    },
  ],
  formShim: {
    asset: "static/files/demo-shim.js",
    label: "Browser form shim",
    preload: { parent: "/preload/www/", name: "demo-shim.js" },
    route: { path: "demo-shim.js", type: "text/javascript; charset=utf-8" },
  },
  appAssetRoutes: [
    { path: "adminer.css", asset: "static/files/adminer.css", type: "text/css; charset=utf-8" },
    { path: "adminer.js", asset: "static/files/adminer.js", type: "text/javascript; charset=utf-8" },
  ],
  seed: {
    ddl: "demo/static/schema.sqlite.sql",
    insertsFrom: "demo/schema.sql",
    output: "static/files/demo.sqlite",
    label: "Demo SQLite database",
    parent: "/preload/seed/",
    name: "demo.sqlite",
    persist: "/persist/demo.sqlite",
    live: "/preload/www/demo.sqlite",
    marker: "/config/demo-seed-version",
  },
  staticFileRequest: { entrypoint: "index.php", param: "file" },
  sharedRuntime: {
    manifestUrl: "https://padidnet.github.io/php-wasm-static-template/runtime-manifest.json",
  },
  siteConfig: "site.config.json",
  logo: "assets/logo.svg",
  labels: { index: "Loading page", fallback: "Deep-link fallback" },
  demoBanner: {
    title: "Adminer r3panel theme demo",
    repoUrl: "https://github.com/padidnet/adminer-r3panel-theme",
  },
  publisher: {
    name: "padidadmin",
    email: "362358943+padidadmin@users.noreply.github.com",
  },
  publishMessage: "Update static Adminer demo",
};
