import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const args = process.argv.slice(2);
const outIndex = args.indexOf("--out");
const outPath = resolve(outIndex >= 0 ? args[outIndex + 1] : args[0] || "demo/adminer.php");
const apiUrl = process.env.ADMINER_RELEASE_API || "https://api.github.com/repos/vrana/adminer/releases/latest";
const headers = {
  "User-Agent": "adminer-r3panel-theme-demo",
  Accept: "application/vnd.github+json",
};
const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
if (token) headers.Authorization = `Bearer ${token}`;

const releaseResponse = await fetch(apiUrl, { headers });
if (!releaseResponse.ok) {
  throw new Error(`Adminer release lookup failed: HTTP ${releaseResponse.status}`);
}
const release = await releaseResponse.json();
const assets = Array.isArray(release.assets) ? release.assets : [];
const assetsByVersion = assets
  .map((asset) => ({ asset, match: /^adminer-\d+\.\d+\.\d+\.php$/.exec(asset.name || "") }))
  .filter((entry) => entry.match)
  .sort((a, b) => b.match[0].localeCompare(a.match[0], undefined, { numeric: true }));
const entry = assetsByVersion[0];
if (!entry) throw new Error(`No compiled Adminer PHP asset found in release ${release.tag_name || "?"}`);
const digest = String(entry.asset.digest || "");
const expected = digest.startsWith("sha256:") ? digest.slice(7).toLowerCase() : "";
if (!/^[0-9a-f]{64}$/.test(expected)) {
  throw new Error(`Adminer release asset ${entry.asset.name} has no SHA-256 digest`);
}
const download = await fetch(entry.asset.browser_download_url, {
  headers: { "User-Agent": headers["User-Agent"] },
  redirect: "follow",
});
if (!download.ok) throw new Error(`Adminer download failed: HTTP ${download.status}`);
const bytes = Buffer.from(await download.arrayBuffer());
const actual = createHash("sha256").update(bytes).digest("hex");
if (actual !== expected) {
  throw new Error(`Adminer SHA-256 mismatch for ${entry.asset.name}: ${actual} != ${expected}`);
}
await mkdir(dirname(outPath), { recursive: true });
await writeFile(outPath, bytes);
console.log(`Adminer ${release.tag_name || entry.match[0]} -> ${outPath} (sha256 ${actual})`);
