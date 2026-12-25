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

const databasesPath = "?server=127.0.0.1&username=adminer_demo";
const databasePath = "?server=127.0.0.1&username=adminer_demo&db=adminer_demo";
const dataPath = "?server=127.0.0.1&username=adminer_demo&db=adminer_demo&select=orders";
const views = [
  {
    name: "adminer-databases",
    path: databasesPath,
    wait: ".at-databases-workspace",
  },
  {
    name: "adminer-database",
    path: databasePath,
    wait: ".at-database-workspace",
  },
  {
    name: "adminer-data",
    path: dataPath,
    wait: ".at-data-workspace",
  },
  {
    name: "adminer-structure",
    path: "?server=127.0.0.1&username=adminer_demo&db=adminer_demo&table=orders",
    wait: ".tab-bar",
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

  // Breadcrumb hosts the sidebar toggle inside the page bar.
  const sidebarToggle = page.locator("#breadcrumb .at-sidebar-toggle");
  if ((await sidebarToggle.count()) !== 1) {
    errors.push(`${colorScheme}: sidebar toggle is not inside the breadcrumbs`);
  }
  if ((await page.locator(".at-adminer-header .at-sidebar-toggle").count()) !== 0) {
    errors.push(`${colorScheme}: sidebar toggle is still present in the header`);
  }
  const toggleBox = await sidebarToggle.boundingBox();
  const firstCrumbBox = await page.locator("#breadcrumb a").first().boundingBox();
  if (toggleBox && firstCrumbBox && toggleBox.x > firstCrumbBox.x) {
    errors.push(`${colorScheme}: sidebar toggle is not positioned before the breadcrumb trail`);
  }

  // Verify row selection updates Selected (N), bulk actions, and footer visibility.
  await page.goto(`${base}/${dataPath}`);
  await page.waitForSelector(".at-data-workspace", { timeout: 30000 });
  const resultsFooter = page.locator(".at-result-footer");
  if (await resultsFooter.isVisible()) {
    errors.push(`${colorScheme}: bulk action footer is visible with no rows selected`);
  }
  const firstRowCheckbox = page.locator("#table tbody tr input[type=checkbox]").first();
  await firstRowCheckbox.check();
  try {
    await page.waitForFunction(
      () => (document.querySelector("#selected")?.textContent || "").trim() === "(1)",
      null,
      { timeout: 5000 },
    );
    if (!(await resultsFooter.isVisible())) {
      errors.push(`${colorScheme}: bulk action footer stayed hidden after selecting a row`);
    }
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
    if (await resultsFooter.isVisible()) {
      errors.push(`${colorScheme}: bulk action footer stayed visible after clearing selection`);
    }
  } catch (error) {
    errors.push(`${colorScheme}: row selection counter did not reset to (0)`);
  }

  // Verify plain cell click enters Adminer inline editing with in-cell actions.
  const firstCell = page.locator("#table tbody td.at-data-cell").first();
  const firstCellBefore = (await firstCell.innerText()).trim();
  await firstCell.click();
  try {
    await page.waitForSelector(
      "#table tbody td.at-data-cell input, #table tbody td.at-data-cell textarea",
      { timeout: 5000 },
    );
    const inlineSave = page.locator("#table tbody td.at-data-cell button.at-inline-save").first();
    const inlineCancel = page.locator("#table tbody td.at-data-cell button.at-inline-cancel").first();
    if (!(await inlineSave.isVisible()) || !(await inlineCancel.isVisible())) {
      errors.push(`${colorScheme}: in-cell Save/Cancel buttons are not visible`);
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

  // Cancel restores the cell locally without saving.
  try {
    await firstCell.locator("button.at-inline-cancel").click();
    if (await firstCell.locator("input, textarea").count()) {
      errors.push(`${colorScheme}: Cancel did not exit inline editing`);
    }
    if ((await firstCell.innerText()).trim() !== firstCellBefore) {
      errors.push(`${colorScheme}: Cancel did not restore the original cell value`);
    }
  } catch (error) {
    errors.push(`${colorScheme}: inline Cancel failed: ${error.message}`);
  }

  // Verify per-cell Save saves only the edited cell and restores other open
  // inline edits as pending after Adminer's native redirect.
  const statusCell = (row) =>
    page.locator(`#table tbody tr:nth-child(${row}) td[id$="[status]"]`);
  try {
    const originalFirst = (await statusCell(1).innerText()).trim();
    const originalSecond = (await statusCell(2).innerText()).trim();
    const editedFirst = originalFirst === "completed" ? "shipped" : "completed";
    const editedSecond = originalSecond === "cancelled" ? "shipped" : "cancelled";

    await statusCell(1).click();
    await statusCell(1).locator("input").fill(editedFirst);
    await statusCell(2).click();
    await statusCell(2).locator("input").fill(editedSecond);

    let navigation = page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 15000 });
    await statusCell(1).locator("button.at-inline-save").click();
    let response = await navigation;
    if (response && response.status() >= 400) {
      errors.push(`${colorScheme}: per-cell save failed with HTTP ${response.status()}`);
    }
    await page.waitForSelector(".at-data-workspace", { timeout: 15000 });
    let restored = false;
    try {
      await page.waitForFunction(
        (expected) =>
          document.querySelector('#table tbody tr:nth-child(2) td[id$="[status]"] input')?.value ===
          expected,
        editedSecond,
        { timeout: 10000 },
      );
      restored = true;
    } catch (error) {
      errors.push(`${colorScheme}: second pending cell was not restored after per-cell save`);
    }
    if ((await statusCell(1).innerText()).trim() !== editedFirst) {
      errors.push(`${colorScheme}: per-cell save did not persist the clicked cell`);
    }
    if (restored && (await statusCell(2).locator("button.at-inline-cancel").count()) === 0) {
      errors.push(`${colorScheme}: restored pending cell lacks Cancel action`);
    }
    if ((await page.locator("body").innerText()).includes("Invalid CSRF token")) {
      errors.push(`${colorScheme}: per-cell save reported invalid CSRF token`);
    }

    // Cancel the second pending edit; it must not have been saved with the first.
    if (restored) {
      await statusCell(2).locator("button.at-inline-cancel").click();
    }
    if ((await statusCell(2).innerText()).trim() !== originalSecond) {
      errors.push(`${colorScheme}: per-cell Cancel did not keep the second cell unchanged`);
    }

    // Restore the first row's original value so dark/light tests stay isolated.
    await statusCell(1).click();
    await statusCell(1).locator("input").fill(originalFirst);
    navigation = page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 15000 });
    await statusCell(1).locator("button.at-inline-save").click();
    response = await navigation;
    if (response && response.status() >= 400) {
      errors.push(`${colorScheme}: restore save failed with HTTP ${response.status()}`);
    }
    await page.waitForSelector(".at-data-workspace", { timeout: 15000 });
    if ((await statusCell(1).innerText()).trim() !== originalFirst) {
      errors.push(`${colorScheme}: original value was not restored`);
    }
  } catch (error) {
    errors.push(`${colorScheme}: per-cell save test failed: ${error.message}`);
  }

  // Verify the simplified database overview links to table data and hides the
  // raw Adminer search/stats/bulk action clutter.
  try {
    await page.goto(`${base}/${databasePath}`);
    await page.waitForSelector(".at-database-workspace", { timeout: 30000 });
    if ((await page.locator(".at-database-workspace table").count()) !== 0) {
      errors.push(`${colorScheme}: database view still renders Adminer's raw stats table`);
    }
    if ((await page.locator("#content > p.links, #content > h2").count()) !== 0) {
      errors.push(`${colorScheme}: database view still renders raw heading/action links`);
    }
    if ((await page.locator("#content h3#routines, #content h3#events").count()) !== 0) {
      errors.push(`${colorScheme}: database view still renders secondary Adminer sections`);
    }
    const databaseLinks = page.locator(".at-database-list a.at-database-link");
    if ((await databaseLinks.count()) < 1) {
      errors.push(`${colorScheme}: database view has no table links`);
    } else {
      const href = await databaseLinks.first().getAttribute("href");
      if (!/[?&]select=/.test(href || "")) {
        errors.push(`${colorScheme}: database table link does not target the data section: ${href}`);
      }
      await Promise.all([
        page.waitForURL((url) => /[?&]select=/.test(url.search), { timeout: 30000 }),
        databaseLinks.first().click(),
      ]);
      await page.waitForSelector(".at-data-workspace:not(.at-database-workspace)", {
        timeout: 30000,
      });
      if (!/[?&]select=/.test(page.url())) {
        errors.push(`${colorScheme}: clicking a database table did not open data: ${page.url()}`);
      }
    }
  } catch (error) {
    errors.push(`${colorScheme}: database view test failed: ${error.message}`);
  }

  // Verify the simplified Select database view lists databases cleanly and
  // opens the database overview.
  try {
    await page.goto(`${base}/${databasesPath}`);
    await page.waitForSelector(".at-databases-workspace", { timeout: 30000 });
    if ((await page.locator(".at-databases-workspace table").count()) !== 0) {
      errors.push(`${colorScheme}: database list still renders Adminer's raw table`);
    }
    if ((await page.locator("#content > p.links, #content > h2, #content .plugins").count()) !== 0) {
      errors.push(`${colorScheme}: database list still renders raw server/status clutter`);
    }
    const dbListLinks = page.locator(".at-databases-workspace a.at-database-open");
    if ((await dbListLinks.count()) < 1) {
      errors.push(`${colorScheme}: database list has no database links`);
    } else {
      const href = await dbListLinks.first().getAttribute("href");
      if (!/[?&]db=/.test(href || "")) {
        errors.push(`${colorScheme}: database list link is missing db parameter: ${href}`);
      }
      await Promise.all([
        page.waitForSelector(".at-database-workspace:not(.at-databases-workspace)", {
          timeout: 30000,
        }),
        dbListLinks.first().click(),
      ]);
      if (!/[?&]db=/.test(page.url()) || /[?&]select=|&table=/.test(page.url())) {
        errors.push(`${colorScheme}: database list did not open database overview: ${page.url()}`);
      }
    }
  } catch (error) {
    errors.push(`${colorScheme}: database list test failed: ${error.message}`);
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
