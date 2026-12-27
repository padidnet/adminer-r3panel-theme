import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const positional = args.filter((arg) => !arg.startsWith("--"));
const adminerFlag = args.indexOf("--adminer");
const adminerSource = resolve(
  adminerFlag >= 0 ? args[adminerFlag + 1] : join(root, "demo", "adminer.php"),
);
const outDir = resolve(positional[0] || process.env.STATIC_DEMO_OUT || join(root, "dist-static-demo"));

const fail = (message) => {
  console.error(`static demo build failed: ${message}`);
  process.exit(1);
};
const copy = (source, dest) => {
  if (!existsSync(source)) fail(`missing ${relative(root, source)}`);
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(source, dest);
};
const copyLicense = (source, destDir, names) => {
  for (const name of names) {
    const sourcePath = join(source, name);
    if (existsSync(sourcePath)) copy(sourcePath, join(destDir, name));
  }
};
const packageVersion = (packageDir) => {
  try {
    return JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8")).version || "?";
  } catch {
    return "?";
  }
};

if (!existsSync(join(root, "adminer.js")) || !existsSync(join(root, "adminer.css"))) {
  fail("root adminer.js/adminer.css are missing; run npm run build first");
}
if (!existsSync(adminerSource)) {
  fail(`missing Adminer source at ${adminerSource}; run node scripts/fetch-adminer.mjs first`);
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
mkdirSync(join(outDir, "static", "files"), { recursive: true });
mkdirSync(join(outDir, "vendor"), { recursive: true });

const bootstrapSource = readFileSync(
  join(root, "demo", "static", "bootstrap.js"),
  "utf8",
).replace(/^export\s+/gm, "");
for (const page of ["index.html", "404.html"]) {
  const template = readFileSync(join(root, "demo", "static", page), "utf8");
  if (!template.includes("/*__BOOTSTRAP_INLINE__*/")) {
    fail(`${page} is missing the bootstrap inline marker`);
  }
  writeFileSync(
    join(outDir, page),
    template.replace("/*__BOOTSTRAP_INLINE__*/", bootstrapSource),
  );
}
copy(join(root, "demo", "static", "bootstrap.js"), join(outDir, "bootstrap.js"));
copy(join(root, "demo", "static", "sw.mjs"), join(outDir, "sw.mjs"));
copy(join(root, "demo", "static", "files", "index.php"), join(outDir, "static", "files", "index.php.txt"));
copy(join(root, "demo", "static", "files", "demo-shim.js"), join(outDir, "static", "files", "demo-shim.js"));
copy(join(root, "adminer.js"), join(outDir, "static", "files", "adminer.js"));
copy(join(root, "adminer.css"), join(outDir, "static", "files", "adminer.css"));
copy(adminerSource, join(outDir, "static", "files", "adminer.php.txt"));
writeFileSync(join(outDir, ".nojekyll"), "");

const cgiPackage = join(root, "node_modules", "php-cgi-wasm");
const sqlitePackage = join(root, "node_modules", "php-wasm-sqlite");
const zlibPackage = join(root, "node_modules", "php-wasm-zlib");
if (!existsSync(cgiPackage)) fail("node_modules/php-cgi-wasm is missing; install latest php-wasm demo packages");
if (!existsSync(sqlitePackage)) fail("node_modules/php-wasm-sqlite is missing");
if (!existsSync(zlibPackage)) fail("node_modules/php-wasm-zlib is missing");

const cgiVendor = join(outDir, "vendor", "php-cgi-wasm");
const workerSource = join(cgiPackage, "php8.4-cgi-worker.mjs");
const workerWasm = /["']([0-9a-f]{40}\.wasm)["']/.exec(readFileSync(workerSource, "utf8"))?.[1];
if (!workerWasm) fail("could not find the PHP 8.4 wasm asset in php-cgi-wasm");
for (const file of [
  "PhpCgiWebBase.mjs",
  "PhpCgiBase.mjs",
  "php8.4-cgi-worker.mjs",
  "breakoutRequest.mjs",
  "parseResponse.mjs",
  "fsOps.mjs",
  "resolveDependencies.mjs",
  "webTransactions.mjs",
  "idbfsSync.mjs",
  workerWasm,
]) {
  copy(join(cgiPackage, file), join(cgiVendor, file));
}
copyLicense(cgiPackage, cgiVendor, ["LICENSE", "LICENSE-GPL", "NOTICE"]);

const sqliteVendor = join(outDir, "vendor", "php-wasm-sqlite");
for (const file of ["php8.4-sqlite.so", "libsqlite3.so"]) {
  copy(join(sqlitePackage, file), join(sqliteVendor, file));
}
copyLicense(sqlitePackage, sqliteVendor, ["LICENSE", "LICENSE-GPL", "NOTICE"]);

const zlibVendor = join(outDir, "vendor", "php-wasm-zlib");
for (const file of ["php8.4-zlib.so", "libz.so"]) {
  copy(join(zlibPackage, file), join(zlibVendor, file));
}
copyLicense(zlibPackage, zlibVendor, ["LICENSE", "LICENSE-GPL", "NOTICE"]);

const mysqlSchema = readFileSync(join(root, "demo", "schema.sql"), "utf8");
const insertAt = mysqlSchema.search(/^INSERT INTO /m);
if (insertAt < 0) fail("demo/schema.sql has no INSERT statements");
const sqliteDdl = readFileSync(join(root, "demo", "static", "schema.sqlite.sql"), "utf8");
const sqlTemp = join(tmpdir(), `adminer-theme-demo-${process.pid}.sql`);
const sqliteOut = join(outDir, "static", "files", "demo.sqlite");
writeFileSync(sqlTemp, `${sqliteDdl}\n${mysqlSchema.slice(insertAt)}\n`);
const python = spawnSync(
  "python3",
  [
    "-c",
    [
      "import pathlib, sqlite3, sys",
      "out = pathlib.Path(sys.argv[1])",
      "if out.exists(): out.unlink()",
      "sql = pathlib.Path(sys.argv[2]).read_text()",
      "db = sqlite3.connect(out)",
      "db.executescript(sql)",
      "db.commit()",
      "db.execute('VACUUM')",
      "db.close()",
    ].join("\n"),
    sqliteOut,
    sqlTemp,
  ],
  { encoding: "utf8" },
);
rmSync(sqlTemp, { force: true });
if (python.status !== 0) fail(`could not build SQLite demo database: ${python.stderr || python.stdout}`);

const walkFiles = (dir, base = dir) => {
  const result = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    const stat = statSync(full);
    if (stat.isDirectory()) result.push(...walkFiles(full, base));
    else if (stat.isFile()) result.push({ path: relative(base, full), size: stat.size });
  }
  return result;
};

const ASSET_HASH_LENGTH = 16;
const hashFile = (fullPath) =>
  createHash("sha256").update(readFileSync(fullPath)).digest("hex").slice(0, ASSET_HASH_LENGTH);
const manifestAssets = [
  `vendor/php-cgi-wasm/${workerWasm}`,
  "vendor/php-wasm-sqlite/php8.4-sqlite.so",
  "vendor/php-wasm-sqlite/libsqlite3.so",
  "vendor/php-wasm-zlib/php8.4-zlib.so",
  "vendor/php-wasm-zlib/libz.so",
  "static/files/index.php.txt",
  "static/files/adminer.php.txt",
  "static/files/demo-shim.js",
  "static/files/adminer.js",
  "static/files/adminer.css",
  "static/files/demo.sqlite",
  "index.html",
  "404.html",
];
const assetLabels = {
  [`vendor/php-cgi-wasm/${workerWasm}`]: "PHP 8.4 WebAssembly runtime",
  "vendor/php-wasm-sqlite/php8.4-sqlite.so": "PHP SQLite extension",
  "vendor/php-wasm-sqlite/libsqlite3.so": "SQLite library",
  "vendor/php-wasm-zlib/php8.4-zlib.so": "PHP zlib extension",
  "vendor/php-wasm-zlib/libz.so": "zlib library",
  "static/files/index.php.txt": "Adminer demo wrapper",
  "static/files/adminer.php.txt": "Adminer",
  "static/files/demo-shim.js": "Demo form shim",
  "static/files/adminer.js": "Adminer theme JS",
  "static/files/adminer.css": "Adminer theme CSS",
  "static/files/demo.sqlite": "Demo SQLite database",
  "index.html": "Demo loading page",
  "404.html": "Demo deep-link fallback",
};
const assetHashes = {};
const manifestFiles = manifestAssets.map((path) => {
  const fullPath = join(outDir, path);
  const hash = hashFile(fullPath);
  assetHashes[path] = hash;
  return {
    url: `${path}?h=${hash}`,
    hash,
    bytes: statSync(fullPath).size,
    label: assetLabels[path] || path,
  };
});
const manifestPath = join(outDir, "static", "manifest.json");
writeFileSync(manifestPath, JSON.stringify({ files: manifestFiles }, null, 2) + "\n");
const manifestHash = hashFile(manifestPath);
assetHashes["static/manifest.json"] = manifestHash;
const swPath = join(outDir, "sw.mjs");
const swTemplate = readFileSync(swPath, "utf8");
if (!swTemplate.includes("__ASSET_HASHES__")) fail("sw.mjs is missing the asset hashes placeholder");
writeFileSync(swPath, swTemplate.replace("__ASSET_HASHES__", JSON.stringify(assetHashes, null, 2)));

const files = walkFiles(outDir);
const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
console.log(
  `Static demo assembled in ${relative(root, outDir)} (${files.length} files, ${(totalBytes / 1024 / 1024).toFixed(1)} MiB)`,
);
console.log(
  `versions: php-cgi-wasm ${packageVersion(cgiPackage)}, php-wasm-sqlite ${packageVersion(sqlitePackage)}, php-wasm-zlib ${packageVersion(zlibPackage)}, manifest ${manifestHash}`,
);
