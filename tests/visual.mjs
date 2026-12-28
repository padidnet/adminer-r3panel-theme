import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";
import { chromium } from "playwright";
import { startTestServer } from "./server.mjs";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const baselineDir = join(root, "tests", "visual", "baselines");
const outputDir = join(root, "test-results");
const updateBaselines = process.env.UPDATE_VISUAL === "1";
const threshold = Number(process.env.VISUAL_THRESHOLD || 0.02);
const executablePath =
  process.env.CHROMIUM_PATH || (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);

mkdirSync(baselineDir, { recursive: true });
mkdirSync(outputDir, { recursive: true });

const browser = await chromium.launch({ executablePath });
const server = await startTestServer({ root });
const failures = [];

async function capture(name, fn) {
  const context = await browser.newContext({
    deviceScaleFactor: 1,
    colorScheme: "light",
    reducedMotion: "reduce",
  });
  try {
    const page = await context.newPage();
    await fn(page, context);
    // The shared demo banner is browser chrome, not part of the theme UI
    // under visual regression; hide it and restore the un-offset layout.
    await page.evaluate(() => {
      if (!document.getElementById("browser-demo-banner")) return;
      document.documentElement.classList.remove("has-browser-demo-banner");
      const style = document.createElement("style");
      style.textContent = "#browser-demo-banner{display:none!important}";
      document.head.appendChild(style);
    });
    const actualBuffer = await page.screenshot({ animations: "disabled", caret: "hide" });
    const baselinePath = join(baselineDir, `${name}.png`);
    if (updateBaselines || !existsSync(baselinePath)) {
      writeFileSync(baselinePath, actualBuffer);
      console.log(`updated visual baseline: ${name}.png`);
      return;
    }
    const expected = PNG.sync.read(readFileSync(baselinePath));
    const actual = PNG.sync.read(actualBuffer);
    assert.equal(actual.width, expected.width, `${name}: width changed`);
    assert.equal(actual.height, expected.height, `${name}: height changed`);
    const diff = new PNG({ width: expected.width, height: expected.height });
    const changed = pixelmatch(expected.data, actual.data, diff.data, expected.width, expected.height, {
      threshold: 0.2,
      includeAA: false,
    });
    const ratio = changed / (expected.width * expected.height);
    if (ratio > threshold) {
      const diffPath = join(outputDir, `visual-${name}-diff.png`);
      writeFileSync(diffPath, PNG.sync.write(diff));
      writeFileSync(join(outputDir, `visual-${name}-actual.png`), actualBuffer);
      throw new Error(`${name}: ${(ratio * 100).toFixed(2)}% pixels changed (limit ${(threshold * 100).toFixed(2)}%); diff: ${diffPath}`);
    }
    console.log(`ok - visual ${name}: ${(ratio * 100).toFixed(3)}% changed`);
  } finally {
    await context.close();
  }
}

async function loadDemo(page) {
  await page.goto(`${server.url}/`, { waitUntil: "domcontentloaded", timeout: 120000 });
  await page.waitForURL(/\/app\/index\.php/, { timeout: 120000 });
  await page.waitForSelector("#at-adminer-root", { timeout: 30000 });
  await page.waitForTimeout(250);
  await page.goto(`${server.url}/app/index.php?sqlite=&username=demo&db=demo.sqlite&select=customers`, {
    waitUntil: "domcontentloaded",
    timeout: 30000,
  });
  await page.waitForSelector("#table.at-data-grid", { timeout: 60000 });
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(2, 2);
  await page.waitForTimeout(400);
}

try {
  await capture("desktop-database", async (page) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${server.url}/`, { waitUntil: "domcontentloaded", timeout: 120000 });
    await page.waitForURL(/\/app\/index\.php/, { timeout: 120000 });
    await page.waitForSelector(".at-database-bulk-list .at-database-edit", { timeout: 30000 });
    await page.evaluate(() => document.fonts.ready);
    await page.mouse.move(2, 2);
    await page.waitForTimeout(400);
  });
  await capture("desktop-light", async (page) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await loadDemo(page);
  });
  await capture("desktop-dark", async (page) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.emulateMedia({ colorScheme: "dark" });
    await loadDemo(page);
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), "dark");
  });
  await capture("mobile-orders", async (page) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`${server.url}/`, { waitUntil: "domcontentloaded", timeout: 120000 });
    await page.waitForURL(/\/app\/index\.php/, { timeout: 120000 });
    await page.waitForSelector("#at-adminer-root", { timeout: 30000 });
    await page.waitForTimeout(200);
    await page.goto(`${server.url}/app/index.php?sqlite=&username=demo&db=demo.sqlite&select=orders`, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await page.waitForSelector("#table.at-data-grid", { timeout: 60000 });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(350);
  });
  await capture("rtl-login", async (page) => {
    await page.setViewportSize({ width: 900, height: 700 });
    await page.goto(`${server.url}/__fixture/rtl.html`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".at-login-panel");
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(200);
  });
} catch (error) {
  failures.push(error);
  console.error(error?.message || error);
} finally {
  await browser.close();
  await server.close();
}

if (failures.length) process.exit(1);
console.log("Visual regression checks passed");
