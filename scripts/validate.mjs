import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const jsPath = join(root, "adminer.js");
const cssPath = join(root, "adminer.css");

for (const file of [jsPath, cssPath]) {
  const stat = statSync(file);
  if (!stat.isFile() || stat.size < 1000) {
    throw new Error(`${file} is missing or unexpectedly small`);
  }
}

execFileSync(process.execPath, ["--check", jsPath], { stdio: "inherit" });

const js = readFileSync(jsPath, "utf8");
const css = readFileSync(cssPath, "utf8");
postcss.parse(css);

for (const marker of [
  "at-adminer-header",
  "at-sidebar",
  "at-data-workspace",
  "at-breadcrumb-add-row",
  "at-table-edit",
  "tab-bar",
  "user-menu-trigger",
]) {
  if (!js.includes(marker)) throw new Error(`adminer.js missing theme marker: ${marker}`);
}

const compactCss = css.replace(/\s+/g, "");
for (const marker of [
  "prefers-color-scheme:dark",
  "#at-adminer-root",
  ".at-adminer-header",
  ".at-sidebar",
  ".at-data-workspace",
  ".tab-bar",
  "--at-surface:var(--surface)",
]) {
  if (!compactCss.includes(marker)) throw new Error(`adminer.css missing theme marker: ${marker}`);
}

if (css.includes("@import")) throw new Error("adminer.css must not use @import");
if (css.includes("url(http") || css.includes("url(//")) {
  throw new Error("adminer.css must not load remote assets");
}
if (/\br3panel\b/i.test(js)) {
  throw new Error("adminer.js must not contain project-specific r3panel branding");
}

console.log(`Adminer theme assets valid: adminer.js ${js.length} bytes, adminer.css ${css.length} bytes`);
