import { mkdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const base = process.env.DEMO_URL || "http://127.0.0.1:8081";
const outDir = process.env.SCREENSHOTS_OUT ? resolve(process.env.SCREENSHOTS_OUT) : join(root, "assets");
const viewport = { width: 1200, height: 960 };
const mobileViewport = { width: 390, height: 844 };

await mkdir(outDir, { recursive: true });

const browser = await chromium.launch();
const errors = [];

function track(page, colorScheme) {
  page.on("pageerror", (error) => errors.push(`${colorScheme} [${page.url()}]: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (text.includes("Failed to load resource: the server responded with a status of 403")) return;
    errors.push(`${colorScheme} console: ${text}`);
  });
}

async function newPage(colorScheme, viewportSize = viewport, mobile = false) {
  const context = await browser.newContext({
    viewport: viewportSize,
    deviceScaleFactor: 1,
    colorScheme,
    locale: "en-US",
    hasTouch: mobile,
    isMobile: mobile,
  });
  const page = await context.newPage();
  track(page, colorScheme);
  return { context, page };
}

async function login(page) {
  await page.goto(`${base}/`);
  await page.waitForSelector(".at-adminer-header", { timeout: 30000 });
  await page.waitForTimeout(250);
}

async function shot(page, name) {
  await page.waitForTimeout(250);
  await page.screenshot({ path: join(outDir, `${name}.png`), type: "png" });
}

const databasesPath = "?server=127.0.0.1&username=adminer_demo";
const databasePath = "?server=127.0.0.1&username=adminer_demo&db=adminer_demo";
const dataPath = `${databasePath}&select=orders`;
const views = [
  { name: "adminer-databases", path: databasesPath, wait: ".at-databases-workspace" },
  { name: "adminer-database", path: databasePath, wait: ".at-database-workspace" },
  { name: "adminer-data", path: dataPath, wait: ".at-data-workspace" },
  { name: "adminer-structure", path: `${databasePath}&table=orders`, wait: ".tab-bar" },
  { name: "adminer-create-table", path: `${databasePath}&create=`, wait: ".at-create-form" },
];

for (const colorScheme of ["dark", "light"]) {
  const { context, page } = await newPage(colorScheme);
  await login(page);

  for (const view of views) {
    await page.goto(`${base}/${view.path}`);
    await page.waitForSelector(view.wait, { timeout: 30000 });
    await shot(page, `${view.name}-${colorScheme}`);
  }

  // Inline editing capture.
  await page.goto(`${base}/${dataPath}`);
  await page.waitForSelector(".at-data-workspace", { timeout: 30000 });
  const editable = page.locator("#table tbody td.at-data-cell[data-at-edit-href]").first();
  if (await editable.count()) {
    await editable.click();
    await page.waitForSelector(".at-inline-editing input, .at-inline-editing textarea", { timeout: 10000 });
    await shot(page, `adminer-inline-${colorScheme}`);
    await page.keyboard.press("Escape");
  }

  // Full edit form capture.
  await page.goto(`${base}/${databasePath}&edit=orders&where[id]=1`);
  await page.waitForSelector(".at-edit-form, .at-generic-form, .at-adminer-main", { timeout: 30000 });
  await shot(page, `adminer-edit-form-${colorScheme}`);

  // Mobile data page + mobile search/filter panel.
  const mobile = await newPage(colorScheme, mobileViewport, true);
  await login(mobile.page);
  await mobile.page.goto(`${base}/${dataPath}`);
  await mobile.page.waitForSelector(".at-data-workspace", { timeout: 30000 });
  await shot(mobile.page, `adminer-mobile-${colorScheme}`);
  const searchToggle = mobile.page.locator(".at-table-search-toggle").first();
  if (await searchToggle.count()) {
    await searchToggle.tap();
    await mobile.page.waitForTimeout(200);
    await shot(mobile.page, `adminer-mobile-filters-${colorScheme}`);
  }
  await mobile.context.close();

  // Login page capture.
  const loginView = await newPage(colorScheme);
  await loginView.page.goto(`${base}/?noautologin=1`);
  await loginView.page.waitForSelector(".at-login-shell", { timeout: 30000 });
  await shot(loginView.page, `adminer-login-${colorScheme}`);
  await loginView.context.close();

  await context.close();
}

// Compose the hero showcase 5:4 image with a diagonal cut combining dark
// (left) and light (right) captures of the data explorer.
const darkData = (await readFile(join(outDir, "adminer-data-dark.png"))).toString("base64");
const lightData = (await readFile(join(outDir, "adminer-data-light.png"))).toString("base64");
const heroContext = await browser.newContext({ viewport, deviceScaleFactor: 1 });
const heroPage = await heroContext.newPage();
await heroPage.setContent(`<!doctype html>
<html>
  <body style="margin:0;width:${viewport.width}px;height:${viewport.height}px;overflow:hidden;background:#000">
    <img src="data:image/png;base64,${darkData}" alt="" style="position:absolute;inset:0;width:100%;height:100%;display:block" />
    <img src="data:image/png;base64,${lightData}" alt="" style="position:absolute;inset:0;width:100%;height:100%;display:block;clip-path:polygon(60.72% 0, 100% 0, 100% 100%, 39.28% 100%)" />
    <svg viewBox="0 0 1200 960" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none" aria-hidden="true">
      <line x1="728.6" y1="0" x2="471.4" y2="960" stroke="rgba(255,255,255,0.35)" stroke-width="2" />
    </svg>
  </body>
</html>`);
await heroPage.waitForLoadState("load");
await heroPage.screenshot({ path: join(outDir, "adminer-hero.png"), type: "png" });
await heroContext.close();

await browser.close();

if (errors.length) {
  console.error("Screenshot run reported browser errors:");
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}
console.log(`Screenshots written to ${outDir}`);
