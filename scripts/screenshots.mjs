import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const base = process.env.DEMO_URL || "http://127.0.0.1:8081";
const outDir = join(root, "assets");
const viewport = { width: 960, height: 1280 };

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
  page.on("pageerror", (error) => errors.push(`${colorScheme}: ${error.message}`));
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
  {
    name: "adminer-edit",
    path: "?server=127.0.0.1&username=adminer_demo&db=adminer_demo&edit=orders&where[id]=1",
    wait: "form#form",
  },
];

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

await browser.close();

if (errors.length > 0) {
  console.error("Screenshot run reported browser errors:");
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

console.log(`Screenshots written to ${outDir}`);
