import { mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const base = process.env.DEMO_URL || "http://127.0.0.1:8081";
const outDir = join(root, "assets");
const viewport = { width: 1200, height: 960 };

await mkdir(outDir, { recursive: true });

const browser = await chromium.launch();
const errors = [];

async function newContext(colorScheme) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    colorScheme,
    locale: "en-US",
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => {
    errors.push(`${colorScheme} [${page.url()}]: ${error.message}\n${error.stack || ""}`);
  });
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    // Adminer intentionally returns 403 with a valid login page; the browser
    // logs that HTTP status as a console error even though JS did not fail.
    const text = message.text();
    if (text.includes("Failed to load resource: the server responded with a status of 403")) return;
    errors.push(`${colorScheme} console: ${text}`);
  });
  return { context, page };
}

async function login(page) {
  await page.goto(`${base}/`);
  await page.waitForSelector(".at-adminer-header", { timeout: 30000 });
  await page.waitForTimeout(250);
}

const views = [
  {
    name: "adminer-data",
    path: "?server=127.0.0.1&username=adminer_demo&db=adminer_demo&select=orders",
    wait: ".at-data-workspace",
  },
  {
    name: "adminer-structure",
    path: "?server=127.0.0.1&username=adminer_demo&db=adminer_demo&table=orders",
    wait: ".tab-bar",
  },
];
const dataPath = "?server=127.0.0.1&username=adminer_demo&db=adminer_demo&select=orders";

for (const colorScheme of ["dark", "light"]) {
  const { context, page } = await newContext(colorScheme);
  await login(page);
  for (const view of views) {
    const target = `${base}/${view.path}`;
    await page.goto(target);
    try {
      await page.waitForSelector(view.wait, { timeout: 30000 });
    } catch (error) {
      const text = (await page.locator("body").innerText().catch(() => "")).slice(0, 800);
      console.error(`Failed ${target} -> ${page.url()} (${await page.title()})\n${text}`);
      throw error;
    }
    await page.waitForTimeout(300);
    await page.screenshot({
      path: join(outDir, `${view.name}-${colorScheme}.png`),
      type: "png",
    });
  }

  // Verify row selection updates the Selected (N) counter and bulk actions.
  await page.goto(`${base}/${dataPath}`);
  await page.waitForSelector(".at-data-workspace", { timeout: 30000 });
  const firstRowCheckbox = page.locator("#table tbody tr input[type=checkbox]").first();
  await firstRowCheckbox.check();
  try {
    await page.waitForFunction(
      () => (document.querySelector("#selected")?.textContent || "").trim() === "(1)",
      null,
      { timeout: 5000 },
    );
  } catch (error) {
    errors.push(`${colorScheme}: row selection counter did not update to (1)`);
  }
  await firstRowCheckbox.uncheck();
  try {
    await page.waitForFunction(
      () => (document.querySelector("#selected")?.textContent || "").trim() === "(0)",
      null,
      { timeout: 5000 },
    );
  } catch (error) {
    errors.push(`${colorScheme}: row selection counter did not reset to (0)`);
  }

  // Verify plain cell click enters Adminer inline editing with Save enabled.
  await page.locator("#table tbody td.at-data-cell").first().click();
  try {
    await page.waitForSelector(
      "#table tbody td.at-data-cell input, #table tbody td.at-data-cell textarea",
      { timeout: 5000 },
    );
    if (!(await page.locator("#save").isEnabled())) {
      errors.push(`${colorScheme}: inline-edit Save button stayed disabled`);
    }
    if ((await page.locator('.at-result-form input[name="token"]').count()) === 0) {
      errors.push(`${colorScheme}: result form lost its CSRF token`);
    }
  } catch (error) {
    errors.push(`${colorScheme}: clicking a cell did not start inline editing`);
  }
  await page.waitForTimeout(250);
  await page.screenshot({
    path: join(outDir, `adminer-inline-${colorScheme}.png`),
    type: "png",
  });
  // Save the unchanged value to verify the inline-edit POST still carries a
  // valid Adminer CSRF token and does not return 403.
  try {
    const navigation = page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 10000 });
    await page.locator("#save").click();
    const response = await navigation;
    if (response && response.status() >= 400) {
      errors.push(`${colorScheme}: inline-edit save failed with HTTP ${response.status()}`);
    }
    if ((await page.locator("body").innerText()).includes("Invalid CSRF token")) {
      errors.push(`${colorScheme}: inline-edit save reported invalid CSRF token`);
    }
  } catch (error) {
    errors.push(`${colorScheme}: inline-edit save did not complete: ${error.message}`);
  }
  await context.close();

  const loginContext = await newContext(colorScheme);
  await loginContext.page.goto(`${base}/?noautologin=1`);
  await loginContext.page.waitForSelector(".at-login-shell", { timeout: 30000 });
  await loginContext.page.waitForTimeout(250);
  await loginContext.page.screenshot({
    path: join(outDir, `adminer-login-${colorScheme}.png`),
    type: "png",
  });
  await loginContext.context.close();
}

// Compose the hero showcase 5:4 image with a 15-degree (off vertical) diagonal
// cut combining dark (left) and light (right) captures of the data explorer.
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

if (errors.length > 0) {
  console.error("Screenshot run reported browser errors:");
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

console.log(`Screenshots written to ${outDir}`);
