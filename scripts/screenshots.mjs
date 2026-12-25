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
  if ((await page.locator("#breadcrumb #jump").count()) !== 0) {
    errors.push(`${colorScheme}: global jump search is still in the breadcrumbs`);
  }
  try {
    await page.keyboard.press("Control+K");
    await page.waitForSelector(".at-action-search-host #jump input", { timeout: 5000 });
    try {
      await page.waitForFunction(
        () =>
          document.activeElement ===
          document.querySelector(".at-action-search-host #jump input"),
        null,
        { timeout: 2500 },
      );
    } catch {
      errors.push(`${colorScheme}: Ctrl+K did not focus the actions search`);
    }
    await page.locator(".at-new-button").click();
  } catch (error) {
    errors.push(`${colorScheme}: actions search was not available in the dropdown: ${error.message}`);
  }

  // Account dropdown: fixed chevron placement and compact donation note.
  try {
    await page.locator(".user-menu-trigger").click();
    await page.waitForSelector(".user-menu-note", { timeout: 5000 });
    const noteText = await page.locator(".user-menu-note").innerText();
    if (!noteText.includes("Jakub Vrana") || !noteText.includes("Donate")) {
      errors.push(`${colorScheme}: account menu donation note is incomplete`);
    }
    if (!(await page.locator(".user-menu-chevron").isVisible())) {
      errors.push(`${colorScheme}: account menu chevron is not visible`);
    }
    await page.locator(".user-menu-trigger").click();
  } catch (error) {
    errors.push(`${colorScheme}: account dropdown test failed: ${error.message}`);
  }

  // Narrow headers hide the brand and shrink the database picker.
  try {
    await page.setViewportSize({ width: 720, height: 900 });
    await page.waitForTimeout(100);
    if (await page.locator(".header-brand").isVisible()) {
      errors.push(`${colorScheme}: brand stayed visible in a narrow header`);
    }
    const narrowDbBox = await page.locator(".at-db-picker .at-dropdown").boundingBox();
    if (narrowDbBox && narrowDbBox.width > 150) {
      errors.push(`${colorScheme}: database dropdown did not shrink in a narrow header`);
    }
    await page.setViewportSize({ width: 1200, height: 960 });
    await page.waitForTimeout(100);
    if (!(await page.locator(".header-brand").isVisible())) {
      errors.push(`${colorScheme}: brand did not return at normal width`);
    }
  } catch (error) {
    errors.push(`${colorScheme}: responsive header test failed: ${error.message}`);
  }

  // Hosts can opt out of the donation note through AdminerThemeConfig.
  try {
    const quiet = await newContext(colorScheme);
    await quiet.context.addInitScript(() => {
      window.AdminerThemeConfig = { showDonationNote: false };
    });
    await login(quiet.page);
    await quiet.page.locator(".user-menu-trigger").click();
    await quiet.page.waitForSelector(".user-menu-panel", { timeout: 5000 });
    if ((await quiet.page.locator(".user-menu-note").count()) !== 0) {
      errors.push(`${colorScheme}: donation note stayed visible with showDonationNote=false`);
    }
    await quiet.context.close();
  } catch (error) {
    errors.push(`${colorScheme}: donation note opt-out test failed: ${error.message}`);
  }

  // Verify row selection updates Selected (N), bulk actions, and footer visibility.
  await page.goto(`${base}/${dataPath}`);
  await page.waitForSelector(".at-data-workspace", { timeout: 30000 });

  // Mobile layout: no page-level horizontal overflow; header and filter fit.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(150);
  try {
    const metrics = await page.evaluate(() => ({
      docWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.scrollWidth,
      viewport: window.innerWidth,
    }));
    if (metrics.docWidth > metrics.viewport + 1 || metrics.bodyWidth > metrics.viewport + 1) {
      errors.push(
        `${colorScheme}: mobile page overflows horizontally (${metrics.docWidth}/${metrics.bodyWidth} vs ${metrics.viewport})`,
      );
    }
    if (await page.locator(".header-brand").isVisible()) {
      errors.push(`${colorScheme}: brand is visible in the mobile header`);
    }
    if (await page.locator(".at-db-label").isVisible()) {
      errors.push(`${colorScheme}: database label is visible in the mobile header`);
    }
    if ((await page.locator('select[name="db"] option[value="information_schema"]').count()) !== 0) {
      errors.push(`${colorScheme}: system databases are still selectable in the header picker`);
    }
    if (!(await page.locator(".at-data-filter-form .at-add-row-button").isVisible())) {
      errors.push(`${colorScheme}: Add row is missing on the editable mobile table`);
    }
    const stickyHeader = await page.evaluate(() => {
      const th = document.querySelector("#table.at-data-grid thead th");
      const td = document.querySelector("#table.at-data-grid thead td");
      const style = (el) => (el ? getComputedStyle(el) : null);
      const thStyle = style(th);
      const tdStyle = style(td);
      return Boolean(
        thStyle &&
          tdStyle &&
          thStyle.position === "sticky" &&
          tdStyle.position === "sticky" &&
          tdStyle.top === "0px",
      );
    });
    if (!stickyHeader) {
      errors.push(`${colorScheme}: mobile table header is not sticky over both header cells`);
    }
    const userBox = await page.locator(".user-menu-trigger").boundingBox();
    if (!userBox || userBox.x < 0 || userBox.x + userBox.width > metrics.viewport + 1) {
      errors.push(`${colorScheme}: user menu does not fit in the mobile header`);
    }
    const mobileSearch = page.locator('.at-data-filter-form input[name="where[0][val]"]');
    const mobileSearchBox = await mobileSearch.boundingBox();
    if (!mobileSearchBox || mobileSearchBox.x < 0 || mobileSearchBox.x + mobileSearchBox.width > metrics.viewport + 1) {
      errors.push(`${colorScheme}: mobile search input overflows the viewport`);
    }
    const gridBox = await page.locator(".at-data-grid-wrap").boundingBox();
    if (!gridBox || gridBox.x < 0 || gridBox.x + gridBox.width > metrics.viewport + 1) {
      errors.push(`${colorScheme}: data grid wrapper overflows the mobile viewport`);
    }
    const headerCheckBox = await page
      .locator("#table thead td input[type=checkbox]")
      .boundingBox();
    const rowCheckBox = await page
      .locator("#table tbody tr:first-child input[type=checkbox]")
      .boundingBox();
    if (
      headerCheckBox &&
      rowCheckBox &&
      Math.abs(
        headerCheckBox.x + headerCheckBox.width - (rowCheckBox.x + rowCheckBox.width),
      ) > 2
    ) {
      errors.push(`${colorScheme}: select-all checkbox is not aligned with row checkboxes`);
    }

    // Mobile row selection must reveal the bulk actions footer.
    const mobileCheck = page.locator("#table tbody tr input[type=checkbox]").first();
    await mobileCheck.check();
    try {
      await page.waitForFunction(
        () => {
          const footer = document.querySelector(".at-result-footer");
          return Boolean(footer && !footer.hidden);
        },
        null,
        { timeout: 5000 },
      );
      if (!(await page.locator(".at-result-footer").isVisible())) {
        errors.push(`${colorScheme}: selected rows did not reveal bulk actions on mobile`);
      }
    } catch {
      errors.push(`${colorScheme}: selected rows did not reveal bulk actions on mobile`);
    }
    await mobileCheck.uncheck();
    await page.waitForFunction(
      () => {
        const footer = document.querySelector(".at-result-footer");
        return Boolean(footer && footer.hidden);
      },
      null,
      { timeout: 5000 },
    ).catch(() => errors.push(`${colorScheme}: mobile bulk actions stayed visible after unchecking`));

    // Mobile Advanced panel must sit below search, with action buttons at the bottom.
    if ((await page.locator(".at-filter-more-toggle").innerText()).trim() !== "Advanced") {
      errors.push(`${colorScheme}: filter toggle is not labeled Advanced`);
    }
    await page.locator(".at-filter-more-toggle").click();
    await page.waitForTimeout(50);
    if (!(await page.locator(".at-filter-more").isVisible())) {
      errors.push(`${colorScheme}: mobile Advanced panel did not open`);
    }
    const mobileOrder = await page.evaluate(() => {
      const rect = (selector) => document.querySelector(selector)?.getBoundingClientRect();
      const input = rect('.at-data-filter-form input[name="where[0][val]"]');
      const searchScope = rect('.at-data-filter-form select[name="where[0][col]"]');
      const more = rect(".at-filter-more");
      const button = rect('.at-data-filter-form input[type="submit"]');
      const toggle = rect(".at-filter-more-toggle");
      const addRow = rect(".at-data-filter-form .at-add-row-button");
      if (!input || !searchScope || !more || !button || !toggle || !addRow) return null;
      const sameButtonRow = Math.abs(button.top - toggle.top) < 3 && Math.abs(button.top - addRow.top) < 3;
      return {
        fieldsUnderInput:
          searchScope.top >= input.bottom - 1 && more.top >= searchScope.bottom - 1,
        buttonsAtBottom: button.top >= more.bottom - 1 && sameButtonRow,
      };
    });
    if (!mobileOrder || !mobileOrder.fieldsUnderInput || !mobileOrder.buttonsAtBottom) {
      errors.push(`${colorScheme}: mobile Advanced fields are not above the bottom action row`);
    }
    if (await page.locator(".at-data-workspace .at-data-filter-form").count()) {
      errors.push(`${colorScheme}: table card still contains the search form`);
    }
    const mobileFilterMetrics = await page.evaluate(() => ({
      docWidth: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
    }));
    if (mobileFilterMetrics.docWidth > mobileFilterMetrics.viewport + 1) {
      errors.push(`${colorScheme}: mobile Filters panel causes horizontal overflow`);
    }
    if ((await page.locator(".at-filter-select-row select").count()) < 2) {
      errors.push(`${colorScheme}: mobile Columns controls are not styled as rows`);
    }
    const columnsText = await page.locator(".at-filter-select-row").first().innerText().catch(() => "");
    if (columnsText.includes(")")) {
      errors.push(`${colorScheme}: stray Columns parenthesis is still rendered`);
    }
    await page.screenshot({
      path: join(outDir, `adminer-mobile-filters-${colorScheme}.png`),
      type: "png",
    });
    await page.locator(".at-filter-more-toggle").click();

    await page.screenshot({
      path: join(outDir, `adminer-mobile-${colorScheme}.png`),
      type: "png",
    });
  } catch (error) {
    errors.push(`${colorScheme}: mobile layout test failed: ${error.message}`);
  }
  await page.setViewportSize(viewport);
  await page.waitForTimeout(150);

  try {
    const crumbBox = await page.locator("#breadcrumb").boundingBox();
    const filterBox = await page.locator(".at-data-filter-form").boundingBox();
    const cardBox = await page.locator(".at-data-workspace").boundingBox();
    const sidebarBox = await page.locator(".at-sidebar").boundingBox();
    const headerLeftBox = await page.locator(".at-header-left").boundingBox();
    if (
      !crumbBox ||
      !filterBox ||
      !cardBox ||
      Math.abs(crumbBox.x - filterBox.x) > 1 ||
      Math.abs(filterBox.x - cardBox.x) > 1 ||
      Math.abs(crumbBox.x + crumbBox.width - (cardBox.x + cardBox.width)) > 1
    ) {
      errors.push(`${colorScheme}: breadcrumb, search bar, and table card are not aligned`);
    }
    if (sidebarBox && headerLeftBox && Math.abs(sidebarBox.x - headerLeftBox.x) > 1) {
      errors.push(`${colorScheme}: floating sidebar is not aligned with the header content`);
    }
    if (sidebarBox) {
      const sidebarChrome = await page.locator(".at-sidebar").evaluate((el) => {
        const style = getComputedStyle(el);
        return {
          radius: parseFloat(style.borderTopLeftRadius) || 0,
          border: parseFloat(style.borderTopWidth) || 0,
        };
      });
      if (sidebarChrome.radius <= 0 || sidebarChrome.border <= 0) {
        errors.push(`${colorScheme}: sidebar is not rendered as a floating card`);
      }
    }
  } catch (error) {
    errors.push(`${colorScheme}: alignment test failed: ${error.message}`);
  }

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

  // Verify the in-table search/filter controls are back and functional.
  try {
    const filterForm = page.locator(".at-data-filter-form");
    if (!(await filterForm.isVisible())) {
      errors.push(`${colorScheme}: in-table filter form is not visible`);
    }
    const searchValue = page.locator('.at-data-filter-form input[name="where[0][val]"]');
    if (!(await searchValue.isVisible())) {
      errors.push(`${colorScheme}: in-table search input is hidden`);
    }
    if (await page.locator(".at-filter-more").isVisible()) {
      errors.push(`${colorScheme}: advanced filter panel should start collapsed`);
    }
    if (await page.locator('.at-filter-search select[name="where[0][col]"]').isVisible()) {
      errors.push(`${colorScheme}: search column selector should be hidden until Filters open`);
    }
    await page.locator(".at-filter-more-toggle").click();
    if (!(await page.locator(".at-filter-more").isVisible())) {
      errors.push(`${colorScheme}: Filters toggle did not open the advanced filter panel`);
    }
    if (!(await page.locator('.at-filter-search select[name="where[0][col]"]').isVisible())) {
      errors.push(`${colorScheme}: search column selector did not appear with Filters open`);
    }
    await page.locator(".at-filter-more-toggle").click();
    if (await page.locator(".at-filter-more").isVisible()) {
      errors.push(`${colorScheme}: Filters toggle did not close the advanced filter panel`);
    }
    await page.locator(".at-filter-more-toggle").click();
    await page.locator('.at-data-filter-form select[name="where[0][col]"]').selectOption("status");
    await page.locator('.at-data-filter-form select[name="where[0][op]"]').selectOption("=");
    await searchValue.fill("pending");
    await Promise.all([
      page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 15000 }),
      page.locator('.at-data-filter-form input[type="submit"]').click(),
    ]);
    await page.waitForSelector(".at-data-workspace:not(.at-database-workspace)", {
      timeout: 15000,
    });
    const statuses = await page.locator('#table tbody td[id$="[status]"]').allInnerTexts();
    if (!statuses.length || statuses.some((text) => text.trim() !== "pending")) {
      errors.push(`${colorScheme}: in-table search did not filter rows to pending status`);
    }
  } catch (error) {
    errors.push(`${colorScheme}: in-table search test failed: ${error.message}`);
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
    try {
      await page.waitForFunction(
        () => {
          const sizes = [...document.querySelectorAll(".at-database-workspace .at-database-size")];
          const rows = [...document.querySelectorAll(".at-database-workspace .at-database-rows")];
          const total = document.querySelector(".at-database-workspace .at-database-total");
          return (
            sizes.length > 0 &&
            rows.length === sizes.length &&
            sizes.every((el) => (el.textContent || "").trim().length > 0) &&
            rows.every((el) => (el.textContent || "").trim().length > 0) &&
            (total?.textContent || "").includes("Database size")
          );
        },
        null,
        { timeout: 10000 },
      );
    } catch {
      errors.push(`${colorScheme}: database view did not show table sizes, row counts, and database size`);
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
    const dbNames = await page
      .locator(".at-databases-workspace a.at-database-open")
      .allInnerTexts()
      .then((items) => items.map((name) => name.trim().toLowerCase()));
    if (dbNames.some((name) => name === "information_schema")) {
      errors.push(`${colorScheme}: database list still shows system databases`);
    }
    if ((await page.locator(".at-sidebar-databases a.at-database-open").count()) < 1) {
      errors.push(`${colorScheme}: sidebar does not list databases when none is selected`);
    }
    try {
      await page.waitForFunction(
        () => {
          const sizes = [...document.querySelectorAll(".at-databases-workspace .at-database-size")];
          const tables = [...document.querySelectorAll(".at-databases-workspace .at-database-tables")];
          return (
            sizes.length > 0 &&
            tables.length === sizes.length &&
            sizes.every((el) => /\b(B|KiB|MiB|GiB|TiB)\b/.test(el.textContent || "")) &&
            tables.every((el) => /\d+ tables?/.test(el.textContent || ""))
          );
        },
        null,
        { timeout: 10000 },
      );
    } catch {
      errors.push(`${colorScheme}: database list did not show database sizes and table counts`);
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

  // Verify insert/edit row forms use the themed card and layout.
  try {
    await page.goto(
      `${base}/?server=127.0.0.1&username=adminer_demo&db=adminer_demo&edit=customers`,
    );
    await page.waitForSelector(".at-edit-form", { timeout: 30000 });
    if ((await page.locator("#content > h2").count()) !== 0) {
      errors.push(`${colorScheme}: edit form still renders a duplicate page heading`);
    }
    const layoutStyle = await page.locator(".at-edit-form table.layout").evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        border: style.borderTopWidth,
        padding: style.paddingTop,
        background: style.backgroundColor,
      };
    });
    if (layoutStyle.border !== "0px" || layoutStyle.padding !== "0px") {
      errors.push(`${colorScheme}: edit form table still renders a nested card`);
    }
    if (layoutStyle.background !== "rgba(0, 0, 0, 0)") {
      errors.push(`${colorScheme}: edit form table background is not transparent`);
    }
    if ((await page.locator('.at-edit-form input[name="save"]').count()) !== 1) {
      errors.push(`${colorScheme}: edit form lost its save token/state`);
    }
    if (!(await page.locator('.at-edit-form input[type="submit"]').first().isVisible())) {
      errors.push(`${colorScheme}: edit form submit button is hidden`);
    }
    await page.screenshot({
      path: join(outDir, `adminer-edit-form-${colorScheme}.png`),
      type: "png",
    });
  } catch (error) {
    errors.push(`${colorScheme}: edit form theme test failed: ${error.message}`);
  }

  // Verify data query errors are rendered inside the new workspace/filter UI
  // instead of falling back to Adminer's raw filter fieldsets.
  try {
    await page.goto(
      `${base}/?server=127.0.0.1&username=adminer_demo&db=information_schema&select=INNODB_CMPMEM`,
    );
    await page.waitForSelector(".at-data-error-workspace", { timeout: 30000 });
    if ((await page.locator("#content > form#form").count()) !== 0) {
      errors.push(`${colorScheme}: error page still renders raw Adminer filter form`);
    }
    if ((await page.locator(".at-data-error-workspace .at-data-filter-form, .at-data-error-workspace .at-data-query-line, .at-data-error-workspace .at-filter-more-toggle").count()) !== 0) {
      errors.push(`${colorScheme}: error page still shows filter/query clutter`);
    }
    if ((await page.locator(".at-data-error-workspace > .error, .at-data-error-workspace > .message").count()) < 1) {
      errors.push(`${colorScheme}: error page did not show the Adminer error message`);
    }
  } catch (error) {
    errors.push(`${colorScheme}: error page theme test failed: ${error.message}`);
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
