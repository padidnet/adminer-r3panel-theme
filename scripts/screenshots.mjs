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

async function actionRowMetrics(page, selector) {
  return page
    .locator(selector)
    .first()
    .evaluate((row) => {
      const form = row.closest("form");
      if (!form) return null;
      const isVisible = (el) => {
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        return (
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          rect.width > 1 &&
          rect.height > 1
        );
      };
      const rowStyle = getComputedStyle(row);
      const rowRect = row.getBoundingClientRect();
      const formRect = form.getBoundingClientRect();
      const childRects = [...row.children].filter(isVisible).map((el) => el.getBoundingClientRect());
      if (!childRects.length) return null;
      const left = Math.min(...childRects.map((rect) => rect.left));
      const right = Math.max(...childRects.map((rect) => rect.right));
      const top = Math.min(...childRects.map((rect) => rect.top));
      const bottom = Math.max(...childRects.map((rect) => rect.bottom));
      const visibleFormChildren = [...form.children].filter(isVisible);
      return {
        justify: rowStyle.justifyContent,
        groupMid: (left + right) / 2,
        formMid: (formRect.left + formRect.right) / 2,
        rowLeft: rowRect.left,
        rowRight: rowRect.right,
        groupTop: top,
        groupBottom: bottom,
        isLast: visibleFormChildren.at(-1) === row,
        rowHeight: rowRect.height,
      };
    });
}

async function formCardMetrics(page, selector) {
  return page.locator(selector).first().evaluate((el) => {
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const content = document.querySelector("#content")?.getBoundingClientRect();
    return {
      width: rect.width,
      contentWidth: content?.width || 0,
      left: rect.left,
      right: rect.right,
      border: parseFloat(style.borderTopWidth) || 0,
      radius: parseFloat(style.borderTopLeftRadius) || 0,
      background: style.backgroundColor,
    };
  });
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
  {
    name: "adminer-create-table",
    path: "?server=127.0.0.1&username=adminer_demo&db=adminer_demo&create=",
    wait: ".at-create-form",
  },
];

for (const colorScheme of ["dark", "light"]) {
  const { context, page } = await newContext(colorScheme);
  let dataSidebarRowStyle = null;
  let newRowButtonColors = null;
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
    if (
      ["adminer-structure", "adminer-create-table"].includes(view.name) &&
      (await page.locator("#breadcrumb .at-breadcrumb-actions").count()) !== 0
    ) {
      errors.push(`${colorScheme}: ${view.name} still shows breadcrumb database actions`);
    }
    const viewToolsBox = await page.locator(".at-sidebar-tools").boundingBox();
    const viewCrumbBox = await page.locator("#breadcrumb").boundingBox();
    if (
      !viewToolsBox ||
      !viewCrumbBox ||
      Math.abs(viewToolsBox.y + viewToolsBox.height - (viewCrumbBox.y + viewCrumbBox.height)) > 1
    ) {
      errors.push(`${colorScheme}: ${view.name} sidebar separator does not align with breadcrumb separator`);
    }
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
    if ((await page.locator(".at-global-search-toggle").count()) !== 0) {
      errors.push(`${colorScheme}: header action search button should be removed`);
    }
    if ((await page.locator(".at-new-menu-list .at-action-search").count()) !== 0) {
      errors.push(`${colorScheme}: action search is still inside the sidebar menu`);
    }
    await page.keyboard.press("Control+K");
    await page.waitForSelector("#breadcrumb.at-action-search-open #jump input[type='search']", {
      timeout: 5000,
    });
    await page.waitForSelector("#jump-list li", { timeout: 5000 });
    try {
      await page.waitForFunction(
        () =>
          document.activeElement ===
          document.querySelector("#breadcrumb.at-action-search-open #jump input[type='search']"),
        null,
        { timeout: 2500 },
      );
    } catch {
      errors.push(`${colorScheme}: Ctrl+K did not focus the global search`);
    }
    if (await page.locator(".at-breadcrumb-trail").isVisible()) {
      errors.push(`${colorScheme}: breadcrumb trail stayed visible in actions search`);
    }
    const allOptions = await page.locator("#jump-list li a").allInnerTexts();
    if (allOptions.length < 2) {
      errors.push(`${colorScheme}: global search did not show all options by default`);
    }
    const jumpInput = page.locator("#breadcrumb.at-action-search-open #jump input[type='search']");
    await jumpInput.fill("orders");
    await page.waitForTimeout(50);
    const filteredOptions = await page.locator("#jump-list li a").allInnerTexts();
    if (
      !filteredOptions.length ||
      filteredOptions.some((name) => !name.toLowerCase().includes("orders")) ||
      filteredOptions.length >= allOptions.length
    ) {
      errors.push(`${colorScheme}: global search did not filter options as expected all=${JSON.stringify(allOptions)} filtered=${JSON.stringify(filteredOptions)}`);
    }
    await jumpInput.fill("");
    await page.waitForTimeout(50);
    if ((await page.locator("#jump-list li").count()) !== allOptions.length) {
      errors.push(`${colorScheme}: clearing global search did not restore all options`);
    }
    await page.keyboard.press("Escape");
    await page.waitForTimeout(50);
    if ((await page.locator("#breadcrumb.at-action-search-open").count()) !== 0) {
      errors.push(`${colorScheme}: global search did not close with Escape`);
    }
    if ((await page.locator("#breadcrumb #jump").count()) !== 0) {
      errors.push(`${colorScheme}: global jump input did not move back out of the breadcrumb`);
    }
  } catch (error) {
    errors.push(`${colorScheme}: global search test failed: ${error.message}`);
  }

  // Account dropdown: favicon, version, theme selector, donation note, logout.
  try {
    const favicon = await page.evaluate(() => {
      const links = [...document.querySelectorAll('link[rel~="icon"]')];
      return { count: links.length, href: links[0]?.getAttribute("href") || "" };
    });
    if (!favicon.href.startsWith("data:image/svg+xml") || favicon.href.includes("data:image/gif")) {
      errors.push(`${colorScheme}: favicon is not the database brand SVG icon`);
    }
    const versionText = ((await page.locator(".user-menu-trigger .user-menu-version").innerText()) || "").trim();
    if (!/^Adminer \d+\.\d+\.\d+$/.test(versionText)) {
      errors.push(`${colorScheme}: user menu trigger does not show the Adminer version: ${versionText}`);
    }
    await page.locator(".user-menu-trigger").click();
    await page.waitForSelector(".user-menu-note", { timeout: 5000 });
    const noteText = await page.locator(".user-menu-note").innerText();
    if (!noteText.includes("Jakub Vrana") || !noteText.includes("Donate")) {
      errors.push(`${colorScheme}: account menu donation note is incomplete`);
    }
    if (!(await page.locator(".user-menu-chevron").isVisible())) {
      errors.push(`${colorScheme}: account menu chevron is not visible`);
    }
    const themeOptions = page.locator(".at-theme-option");
    const themeLabels = await themeOptions.allInnerTexts();
    if (JSON.stringify(themeLabels) !== JSON.stringify(["System", "Light", "Dark"])) {
      errors.push(`${colorScheme}: account menu theme options are wrong: ${JSON.stringify(themeLabels)}`);
    }
    const themeIcons = await themeOptions.evaluateAll((els) =>
      els.map((el) => Boolean(el.querySelector("svg"))),
    );
    if (themeIcons.some((present) => !present)) {
      errors.push(`${colorScheme}: account menu theme options are missing SVG icons`);
    }
    if ((await page.locator(".user-menu-logout svg").count()) !== 1) {
      errors.push(`${colorScheme}: account menu logout button is missing its SVG icon`);
    }
    if ((await page.locator(".at-dropdown-row .user-menu-role-label svg").count()) < 1) {
      errors.push(`${colorScheme}: account menu language row is missing its SVG icon`);
    }
    const systemButton = themeOptions.filter({ hasText: /^System$/ }).first();
    const lightButton = themeOptions.filter({ hasText: /^Light$/ }).first();
    const darkButton = themeOptions.filter({ hasText: /^Dark$/ }).first();
    if ((await systemButton.getAttribute("aria-pressed")) !== "true") {
      errors.push(`${colorScheme}: System theme is not selected by default`);
    }
    const themeState = () =>
      page.evaluate(() => ({
        attr: document.documentElement.getAttribute("data-theme"),
        bg: getComputedStyle(document.documentElement).getPropertyValue("--bg").trim(),
        scheme: getComputedStyle(document.documentElement).colorScheme,
      }));
    await lightButton.click();
    await page.waitForTimeout(80);
    const lightState = await themeState();
    if (lightState.attr !== "light" || lightState.bg !== "#dde5ec" || lightState.scheme !== "light") {
      errors.push(`${colorScheme}: Light theme selection did not apply: ${JSON.stringify(lightState)}`);
    }
    if ((await lightButton.getAttribute("aria-pressed")) !== "true") {
      errors.push(`${colorScheme}: Light theme option is not marked selected`);
    }
    await darkButton.click();
    await page.waitForTimeout(80);
    const darkState = await themeState();
    if (darkState.attr !== "dark" || darkState.bg !== "#151b22" || darkState.scheme !== "dark") {
      errors.push(`${colorScheme}: Dark theme selection did not apply: ${JSON.stringify(darkState)}`);
    }
    await systemButton.click();
    await page.waitForTimeout(80);
    const systemState = await themeState();
    if (
      systemState.attr !== null ||
      systemState.scheme !== colorScheme ||
      systemState.bg !== (colorScheme === "dark" ? "#151b22" : "#dde5ec")
    ) {
      errors.push(`${colorScheme}: System theme selection did not restore OS theme: ${JSON.stringify(systemState)}`);
    }
    const logoutButton = page.locator(".user-menu-logout");
    if (
      (await logoutButton.count()) !== 1 ||
      !(await logoutButton.isVisible()) ||
      !((await logoutButton.innerText()) || "").toLowerCase().includes("log out")
    ) {
      errors.push(`${colorScheme}: account menu logout button is missing`);
    }
    await page.locator(".user-menu-trigger").click();
  } catch (error) {
    errors.push(`${colorScheme}: account dropdown test failed: ${error.message}`);
  }

  // Narrow headers keep the brand icon and shrink the database picker.
  try {
    if ((await page.locator(".header-brand .brand-copy").count()) !== 0) {
      errors.push(`${colorScheme}: header still renders brand copy text`);
    }
    if ((await page.locator(".header-brand .brand-mark").count()) !== 1) {
      errors.push(`${colorScheme}: header brand logo is missing`);
    }
    await page.setViewportSize({ width: 720, height: 900 });
    await page.waitForTimeout(100);
    if (!(await page.locator(".header-brand").isVisible())) {
      errors.push(`${colorScheme}: brand icon is hidden in a narrow header`);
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

  // Hosts can opt out of generic actions through AdminerThemeConfig.
  try {
    const quiet = await newContext(colorScheme);
    await quiet.context.addInitScript(() => {
      window.AdminerThemeConfig = {
        showDonationNote: false,
        showCreateDatabase: false,
        showLogout: false,
      };
    });
    await login(quiet.page);
    await quiet.page.locator(".user-menu-trigger").click();
    await quiet.page.waitForSelector(".user-menu-panel", { timeout: 5000 });
    if ((await quiet.page.locator(".user-menu-note").count()) !== 0) {
      errors.push(`${colorScheme}: donation note stayed visible with showDonationNote=false`);
    }
    if ((await quiet.page.locator(".user-menu-logout").count()) !== 0) {
      errors.push(`${colorScheme}: logout stayed visible with showLogout=false`);
    }
    await quiet.page.goto(`${base}/${databasesPath}`);
    await quiet.page.waitForSelector(".at-databases-workspace", { timeout: 30000 });
    if ((await quiet.page.locator(".at-sidebar-database-add").count()) !== 0) {
      errors.push(`${colorScheme}: database creation action stayed visible with showCreateDatabase=false`);
    }
    await quiet.context.close();
  } catch (error) {
    errors.push(`${colorScheme}: config opt-out test failed: ${error.message}`);
  }

  // Verify the generic theme logout button submits Adminer's logout form.
  try {
    const logoutContext = await newContext(colorScheme);
    await login(logoutContext.page);
    await logoutContext.page.locator(".user-menu-trigger").click();
    await logoutContext.page.waitForSelector(".user-menu-panel", { timeout: 5000 });
    await logoutContext.page.locator(".user-menu-logout").click();
    await logoutContext.page.waitForSelector(".at-login-shell", { timeout: 15000 });
    await logoutContext.context.close();
  } catch (error) {
    errors.push(`${colorScheme}: logout action test failed: ${error.message}`);
  }

  // Verify row selection updates Selected (N), bulk actions, and footer visibility.
  await page.goto(`${base}/${dataPath}`);
  await page.waitForSelector(".at-data-workspace", { timeout: 30000 });

  // Mobile layout: no page-level horizontal overflow; header and search fit.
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
    if (!(await page.locator(".header-brand").isVisible())) {
      errors.push(`${colorScheme}: brand database icon is hidden in the mobile header`);
    }
    if (await page.locator(".at-db-label").isVisible()) {
      errors.push(`${colorScheme}: database label is visible in the mobile header`);
    }
    const mobileContentAlignment = await page.evaluate(() => {
      const content = document.querySelector(".at-content-slot")?.getBoundingClientRect();
      const main = document.querySelector(".at-adminer-main")?.getBoundingClientRect();
      const inner = document.querySelector("#content")?.getBoundingClientRect();
      const style = document.querySelector("#content")
        ? getComputedStyle(document.querySelector("#content"))
        : null;
      return {
        contentLeft: content?.left,
        mainLeft: main?.left,
        innerLeft: inner?.left,
        marginLeft: style?.marginLeft,
      };
    });
    if (
      mobileContentAlignment.contentLeft === undefined ||
      mobileContentAlignment.mainLeft === undefined ||
      mobileContentAlignment.innerLeft === undefined ||
      Math.abs(mobileContentAlignment.contentLeft - mobileContentAlignment.mainLeft) > 1 ||
      Math.abs(mobileContentAlignment.innerLeft - mobileContentAlignment.contentLeft) > 1 ||
      mobileContentAlignment.marginLeft !== "0px"
    ) {
      errors.push(
        `${colorScheme}: mobile content is shifted by Adminer's 10px margin: ${JSON.stringify(mobileContentAlignment)}`,
      );
    }
    const pickerOptions = await page
      .locator('select[name="db"] option')
      .evaluateAll((options) => options.map((option) => option.value));
    if (!pickerOptions.includes("information_schema")) {
      errors.push(`${colorScheme}: information_schema is missing from the header picker`);
    }
    if (!(await page.locator(".at-breadcrumb-trail").isVisible())) {
      errors.push(`${colorScheme}: breadcrumb trail is hidden on mobile by default`);
    }
    if (!(await page.locator(".at-table-search-toggle").isVisible())) {
      errors.push(`${colorScheme}: in-table search toggle is missing`);
    }
    const mobileTableSearchBox = await page.locator(".at-table-search-toggle").boundingBox();
    const mobileAddRowBox = await page.locator(".at-add-row-button").boundingBox();
    if (
      !mobileTableSearchBox ||
      !mobileAddRowBox ||
      mobileAddRowBox.x < mobileTableSearchBox.x ||
      Math.abs(mobileTableSearchBox.y - mobileAddRowBox.y) > 3 ||
      mobileAddRowBox.x - (mobileTableSearchBox.x + mobileTableSearchBox.width) > 20
    ) {
      errors.push(`${colorScheme}: in-table search button is not next to New Row`);
    }
    if (!(await page.locator(".at-add-row-button").isVisible())) {
      errors.push(`${colorScheme}: New Row is missing on the editable mobile table`);
    }
    if (((await page.locator(".at-add-row-button").innerText()) || "").trim() !== "New Row") {
      errors.push(`${colorScheme}: Add row button is not labeled New Row on mobile`);
    }
    if ((await page.locator("#breadcrumb .at-breadcrumb-actions").count()) !== 0) {
      errors.push(`${colorScheme}: table view shows database actions on mobile`);
    }
    if (await page.locator('.at-data-filter-form input[name="where[0][val]"]').isVisible()) {
      errors.push(`${colorScheme}: search input should be hidden until search icon is clicked`);
    }
    const crumbBoxMobile = await page.locator("#breadcrumb").boundingBox();
    const addRowBoxMobile = await page.locator(".at-add-row-button").boundingBox();
    if (
      crumbBoxMobile &&
      addRowBoxMobile &&
      Math.abs(
        crumbBoxMobile.x + crumbBoxMobile.width - (addRowBoxMobile.x + addRowBoxMobile.width),
      ) > 2
    ) {
      errors.push(`${colorScheme}: Add row is not at the end of the mobile breadcrumbs`);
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

    await page.screenshot({
      path: join(outDir, `adminer-mobile-${colorScheme}.png`),
      type: "png",
    });

    // Open the icon-only search field in the breadcrumb area.
    await page.locator(".at-table-search-toggle").click();
    await page.waitForTimeout(80);
    if (await page.locator(".at-breadcrumb-trail").isVisible()) {
      errors.push(`${colorScheme}: breadcrumb trail stayed visible in mobile search mode`);
    }
    const mobileSearch = page.locator('.at-data-filter-form input[name="where[0][val]"]');
    if (!(await mobileSearch.isVisible())) {
      errors.push(`${colorScheme}: mobile search input did not appear`);
    }
    const mobileSearchBox = await mobileSearch.boundingBox();
    if (
      !mobileSearchBox ||
      mobileSearchBox.x < 0 ||
      mobileSearchBox.x + mobileSearchBox.width > metrics.viewport + 1
    ) {
      errors.push(`${colorScheme}: mobile search input overflows the viewport`);
    }
    const mobileButtons = await Promise.all(
      [
        ".at-data-filter-form input[type=submit]",
        ".at-filter-more-toggle",
        ".at-table-search-toggle",
        ".at-add-row-button",
      ].map((selector) => page.locator(selector).boundingBox()),
    );
    if (
      mobileButtons.some((box) => !box) ||
      Math.max(...mobileButtons.map((box) => box.top)) -
        Math.min(...mobileButtons.map((box) => box.top)) >
        3
    ) {
      errors.push(`${colorScheme}: mobile Search/Advanced/New Row are not compact in one row`);
    }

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
      const addRow = rect(".at-add-row-button");
      if (!input || !searchScope || !more || !button || !toggle || !addRow) return null;
      return {
        fieldsUnderInput: more.top >= input.bottom - 1 && searchScope.top >= more.top - 1,
        buttonsSameRow:
          Math.abs(button.top - toggle.top) < 3 && Math.abs(button.top - addRow.top) < 3,
        panelUnderRow: more.top >= Math.max(button.bottom, addRow.bottom) - 1,
      };
    });
    if (
      !mobileOrder ||
      !mobileOrder.fieldsUnderInput ||
      !mobileOrder.buttonsSameRow ||
      !mobileOrder.panelUnderRow
    ) {
      errors.push(`${colorScheme}: mobile Advanced layout ordering is wrong`);
    }
    if (await page.locator(".at-data-workspace .at-data-filter-form").count()) {
      errors.push(`${colorScheme}: table card still contains the search form`);
    }
    const mobileFilterMetrics = await page.evaluate(() => ({
      docWidth: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
    }));
    if (mobileFilterMetrics.docWidth > mobileFilterMetrics.viewport + 1) {
      errors.push(`${colorScheme}: mobile Advanced panel causes horizontal overflow`);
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
    await page.locator(".at-table-search-toggle").click();
    await page.waitForTimeout(80);
    if (!(await page.locator(".at-breadcrumb-trail").isVisible())) {
      errors.push(`${colorScheme}: closing search did not restore the mobile breadcrumbs`);
    }
  } catch (error) {
    errors.push(`${colorScheme}: mobile layout test failed: ${error.message}`);
  }
  await page.setViewportSize(viewport);
  await page.waitForTimeout(150);

  try {
    const crumbBox = await page.locator("#breadcrumb").boundingBox();
    const cardBox = await page.locator(".at-data-workspace").boundingBox();
    const sidebarBox = await page.locator(".at-sidebar").boundingBox();
    const headerLeftBox = await page.locator(".at-header-left").boundingBox();
    const addRowBox = await page.locator(".at-add-row-button").boundingBox();
    if (
      !crumbBox ||
      !cardBox ||
      Math.abs(crumbBox.x - cardBox.x) > 1 ||
      Math.abs(crumbBox.x + crumbBox.width - (cardBox.x + cardBox.width)) > 1
    ) {
      errors.push(`${colorScheme}: breadcrumb and table card are not aligned`);
    }
    if (
      addRowBox &&
      crumbBox &&
      Math.abs(addRowBox.x + addRowBox.width - (crumbBox.x + crumbBox.width)) > 2
    ) {
      errors.push(`${colorScheme}: New Row is not at the end of the breadcrumbs`);
    }
    if (sidebarBox && sidebarBox.height > 761) {
      errors.push(`${colorScheme}: sidebar pane exceeds its maximum height: ${sidebarBox.height}`);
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
      const sidebarToolsBox = await page.locator(".at-sidebar-tools").boundingBox();
      const sidebarSearchBox = await page.locator(".at-sidebar-tools .at-sidebar-search").boundingBox();
      const sidebarTableBox = await page.locator("#tables li").first().boundingBox();
      const contentSlotBox = await page.locator(".at-content-slot").boundingBox();
      const toolsBorder = await page.locator(".at-sidebar-tools").evaluate((el) => {
        return parseFloat(getComputedStyle(el).borderBottomWidth) || 0;
      });
      if (toolsBorder <= 0) {
        errors.push(`${colorScheme}: sidebar tools are not visually separated from table items`);
      }
      const searchChrome = await page.locator(".at-sidebar-search").evaluate((el) => {
        const style = getComputedStyle(el);
        return {
          border: parseFloat(style.borderTopWidth) || 0,
          background: style.backgroundColor,
        };
      });
      if (searchChrome.border !== 0 || searchChrome.background !== "rgba(0, 0, 0, 0)") {
        errors.push(`${colorScheme}: sidebar search still has an extra background or border`);
      }
      if (
        sidebarToolsBox &&
        crumbBox &&
        Math.abs(sidebarToolsBox.y + sidebarToolsBox.height - (crumbBox.y + crumbBox.height)) > 1
      ) {
        errors.push(`${colorScheme}: sidebar separator is not aligned with the breadcrumb separator`);
      }
      if (sidebarBox && contentSlotBox) {
        const sidebarGap = contentSlotBox.x - (sidebarBox.x + sidebarBox.width);
        if (Math.abs(sidebarGap - 12) > 1) {
          errors.push(`${colorScheme}: sidebar and content slot are not 12px apart: ${sidebarGap}`);
        }
      }
      if ((await page.locator("#tables.at-sidebar-list").count()) !== 1) {
        errors.push(`${colorScheme}: sidebar Tables list does not use the shared list component`);
      }
      dataSidebarRowStyle = await page.locator("#tables li").first().evaluate((li) => {
        const liStyle = getComputedStyle(li);
        const linkStyle = getComputedStyle(li.querySelector(".at-table-link"));
        return {
          border: liStyle.borderTopWidth,
          borderColor: liStyle.borderTopColor,
          background: liStyle.backgroundColor,
          radius: liStyle.borderTopLeftRadius,
          padding: liStyle.padding,
          height: Math.round(li.getBoundingClientRect().height * 100) / 100,
          linkPadding: linkStyle.padding,
          linkFontSize: linkStyle.fontSize,
          linkFontWeight: linkStyle.fontWeight,
          linkBackground: linkStyle.backgroundColor,
        };
      });
      const tablesHeading = page.locator(".at-sidebar-section-heading");
      if ((await tablesHeading.count()) !== 1) {
        errors.push(`${colorScheme}: sidebar Tables heading is missing`);
      } else {
        const tableItems = await page.locator("#tables li").count();
        const headingText = (await tablesHeading.locator(":scope > span").first().innerText())
          .replace(/\s+/g, " ")
          .trim()
          .toLowerCase();
        if (headingText !== `tables (${tableItems})`) {
          errors.push(`${colorScheme}: sidebar Tables heading is not 'Tables (${tableItems})': ${headingText}`);
        }
        const tablesCollapsible = await tablesHeading.evaluate((el) =>
          Boolean(el.closest(".at-sidebar-section")?.querySelector("button")),
        );
        if (tablesCollapsible) {
          errors.push(`${colorScheme}: sidebar Tables section is still collapsible`);
        }
        if ((await tablesHeading.locator(".badge").count()) !== 0) {
          errors.push(`${colorScheme}: sidebar Tables heading still renders a separate count badge`);
        }
        if (
          (await tablesHeading
            .locator(".at-sidebar-section-action, .at-sidebar-section-actions > *")
            .count()) !== 0 ||
          (await page.locator(".at-sidebar-query-add, .at-sidebar-table-add, .at-sidebar-create-button").count()) !== 0
        ) {
          errors.push(`${colorScheme}: sidebar Tables heading still contains action buttons`);
        }
        if ((await page.locator(".at-sidebar-refresh").count()) !== 0) {
          errors.push(`${colorScheme}: sidebar refresh button is still present`);
        }
        if (
          (await page.locator(
            "#breadcrumb .at-breadcrumb-actions, #breadcrumb .at-breadcrumb-query, #breadcrumb .at-breadcrumb-create-button",
          ).count()) !== 0
        ) {
          errors.push(`${colorScheme}: table data view still shows breadcrumb database actions`);
        }
        const newRowButton = page.locator("#breadcrumb .at-add-row-button");
        if ((await newRowButton.count()) !== 1 || !(await newRowButton.isVisible())) {
          errors.push(`${colorScheme}: New Row button is missing on the data view`);
        } else {
          if (((await newRowButton.innerText()) || "").trim() !== "New Row") {
            errors.push(`${colorScheme}: Add row button is not renamed New Row`);
          }
          newRowButtonColors = await newRowButton.evaluate((el) => {
            const style = getComputedStyle(el);
            return {
              background: style.backgroundColor,
              border: style.borderTopColor,
              color: style.color,
            };
          });
          const searchBox = await page.locator("#breadcrumb .at-table-search-toggle").boundingBox();
          const newRowBox = await newRowButton.boundingBox();
          if (
            !searchBox ||
            !newRowBox ||
            Math.abs(searchBox.y - newRowBox.y) > 2 ||
            newRowBox.x < searchBox.x + searchBox.width - 1
          ) {
            errors.push(`${colorScheme}: New Row is not aligned after the search button`);
          }
        }
      }
      const ellipsis = page.locator(".at-new-ellipsis");
      if ((await ellipsis.count()) !== 1 || ((await ellipsis.innerText()) || "").trim() !== "⋮") {
        errors.push(`${colorScheme}: sidebar more-actions button is not using a vertical ellipsis`);
      }
      const moreButton = page.locator(".at-new-button");
      if (await moreButton.isVisible()) {
        await moreButton.click();
        await page.waitForSelector(".at-new-menu-list", { timeout: 5000 });
        const menuText = ((await page.locator(".at-new-menu-list").innerText()) || "").toLowerCase();
        if (menuText.includes("new table") || (await page.locator(".at-new-menu-list .at-action-create").count()) !== 0) {
          errors.push(`${colorScheme}: New table is still inside the sidebar more-actions menu`);
        }
        if (menuText.includes("new query") || (await page.locator(".at-new-menu-list .at-action-query").count()) !== 0) {
          errors.push(`${colorScheme}: New query is still inside the sidebar more-actions menu`);
        }
        await page.keyboard.press("Escape");
        await page.waitForTimeout(50);
      }
      if (
        sidebarSearchBox &&
        sidebarTableBox &&
        Math.abs(sidebarSearchBox.x - sidebarTableBox.x) > 1
      ) {
        errors.push(`${colorScheme}: sidebar search and table items are not left-aligned`);
      }
      if (
        sidebarToolsBox &&
        crumbBox &&
        sidebarSearchBox &&
        Math.abs(sidebarSearchBox.y - crumbBox.y) > 2
      ) {
        errors.push(`${colorScheme}: sidebar tools and breadcrumb are not vertically aligned`);
      }
    }
    const tableHeaders = await page.evaluate(() => {
      const header = [...document.querySelectorAll("#table.at-data-grid thead tr > *")];
      const row = [...document.querySelectorAll("#table.at-data-grid tbody tr:first-child > *")];
      if (!header.length || header.length !== row.length) return null;
      const normalize = (value) =>
        value === "start" ? "left" : value === "end" ? "right" : value;
      const aligned = header.slice(2).every((cell, index) => {
        const dataCell = row[index + 2];
        if (!dataCell) return false;
        const headerAlign = normalize(getComputedStyle(cell).textAlign);
        const dataAlign = normalize(getComputedStyle(dataCell).textAlign);
        return headerAlign === dataAlign;
      });
      return {
        firstHeaderIsCheckbox: Boolean(header[0]?.querySelector('input[type="checkbox"]')),
        secondHeader: (header[1]?.textContent || "").trim(),
        firstRowIsCheckbox: Boolean(row[0]?.querySelector('input[type="checkbox"]')),
        secondRowNumber: (row[1]?.textContent || "").trim(),
        aligned,
      };
    });
    if (
      !tableHeaders ||
      !tableHeaders.firstHeaderIsCheckbox ||
      tableHeaders.secondHeader !== "#" ||
      !tableHeaders.firstRowIsCheckbox ||
      tableHeaders.secondRowNumber !== "1" ||
      !tableHeaders.aligned
    ) {
      errors.push(`${colorScheme}: table header row and data columns are not aligned correctly`);
    }
  } catch (error) {
    errors.push(`${colorScheme}: alignment test failed: ${error.message}`);
  }

  const resultsFooter = page.locator(".at-result-footer");
  if (await resultsFooter.isVisible()) {
    errors.push(`${colorScheme}: bulk action footer is visible with no rows selected`);
  }
  const dataExport = page.locator(".at-data-export");
  if ((await dataExport.count()) !== 1) {
    errors.push(`${colorScheme}: data export controls are missing`);
  } else {
    if (!(await dataExport.evaluate((el) => Boolean(el.closest(".at-result-footer"))))) {
      errors.push(`${colorScheme}: data export controls are not integrated into the selection footer`);
    }
    if (await dataExport.isVisible()) {
      errors.push(`${colorScheme}: data export controls are visible with no rows selected`);
    }
  }
  const firstRowCheckbox = page.locator("#table tbody tr input[type=checkbox]").first();
  await firstRowCheckbox.check();
  try {
    await page.waitForFunction(
      () =>
        (document.querySelector("#selected")?.textContent || "").trim() === "(1)" &&
        (document.querySelector("#selected2")?.textContent || "").trim() === "(1)",
      null,
      { timeout: 5000 },
    );
    if (!(await resultsFooter.isVisible())) {
      errors.push(`${colorScheme}: bulk action footer stayed hidden after selecting a row`);
    }
    if (!(await dataExport.isVisible())) {
      errors.push(`${colorScheme}: data export section did not appear after row selection`);
    } else {
      const exportLegend = dataExport.locator("legend");
      const exportLegendText = ((await exportLegend.innerText()) || "").replace(/\s+/g, " ").trim();
      if (!/export/i.test(exportLegendText) || !/\(1\)/.test(exportLegendText)) {
        errors.push(`${colorScheme}: data export legend is missing its title/count: ${exportLegendText}`);
      }
      if ((await exportLegend.locator("a").count()) !== 0) {
        errors.push(`${colorScheme}: data export legend is still an expand/collapse toggle`);
      }
      const exportLegendStyle = await exportLegend.evaluate((el) => {
        const style = getComputedStyle(el);
        const other = el
          .closest(".at-result-footer")
          ?.querySelector("fieldset:not(.at-data-export) > legend");
        const otherStyle = other ? getComputedStyle(other) : null;
        const controls = el
          .closest("fieldset")
          ?.querySelector("#fieldset-export");
        return {
          fontSize: style.fontSize,
          fontWeight: style.fontWeight,
          letterSpacing: style.letterSpacing,
          textTransform: style.textTransform,
          color: style.color,
          matchesOther:
            Boolean(otherStyle) &&
            otherStyle.fontSize === style.fontSize &&
            otherStyle.fontWeight === style.fontWeight &&
            otherStyle.letterSpacing === style.letterSpacing &&
            otherStyle.textTransform === style.textTransform &&
            otherStyle.color === style.color,
          controlsHidden: controls?.classList.contains("hidden") ?? true,
          controlsDisplay: controls ? getComputedStyle(controls).display : "none",
        };
      });
      if (!exportLegendStyle.matchesOther) {
        errors.push(`${colorScheme}: data export title style does not match the other footer section title`);
      }
      if (
        exportLegendStyle.controlsHidden ||
        exportLegendStyle.controlsDisplay === "none" ||
        !(await page.locator("#fieldset-export").isVisible())
      ) {
        errors.push(`${colorScheme}: data export controls are not always visible with selection`);
      }
      if (
        (await page.locator('#fieldset-export select[name="output"]').count()) !== 1 ||
        (await page.locator('#fieldset-export select[name="format"]').count()) !== 1 ||
        (await page.locator('#fieldset-export input[name="export"]').count()) !== 1
      ) {
        errors.push(`${colorScheme}: data export controls are incomplete`);
      }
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
    if (await dataExport.isVisible()) {
      errors.push(`${colorScheme}: data export controls stayed visible after clearing selection`);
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

  // Verify the icon-only search mode in the breadcrumb area and filter flow.
  try {
    if (!(await page.locator(".at-table-search-toggle").isVisible())) {
      errors.push(`${colorScheme}: search toggle icon is not visible`);
    }
    if (await page.locator('.at-data-filter-form input[name="where[0][val]"]').isVisible()) {
      errors.push(`${colorScheme}: search input should be hidden before clicking search icon`);
    }
    await page.locator(".at-table-search-toggle").click();
    await page.waitForTimeout(80);
    if (await page.locator(".at-breadcrumb-trail").isVisible()) {
      errors.push(`${colorScheme}: breadcrumb trail stayed visible in search mode`);
    }
    const searchValue = page.locator('.at-data-filter-form input[name="where[0][val]"]');
    if (!(await searchValue.isVisible())) {
      errors.push(`${colorScheme}: search input did not appear in the breadcrumb area`);
    }
    const desktopButtons = await Promise.all(
      [
        ".at-data-filter-form input[type=submit]",
        ".at-filter-more-toggle",
        ".at-table-search-toggle",
        ".at-add-row-button",
      ].map((selector) => page.locator(selector).boundingBox()),
    );
    if (
      desktopButtons.some((box) => !box) ||
      Math.max(...desktopButtons.map((box) => box.top)) -
        Math.min(...desktopButtons.map((box) => box.top)) >
        3
    ) {
      errors.push(`${colorScheme}: desktop Search/Advanced/New Row are not in one compact row`);
    }
    if (await page.locator(".at-filter-more").isVisible()) {
      errors.push(`${colorScheme}: advanced filter panel should start collapsed`);
    }
    if (await page.locator('.at-data-filter-form select[name="where[0][col]"]').isVisible()) {
      errors.push(`${colorScheme}: column selector should be hidden until Advanced opens`);
    }
    await page.locator(".at-filter-more-toggle").click();
    if (!(await page.locator(".at-filter-more").isVisible())) {
      errors.push(`${colorScheme}: Advanced toggle did not open the advanced filter panel`);
    }
    if (!(await page.locator('.at-data-filter-form select[name="where[0][col]"]').isVisible())) {
      errors.push(`${colorScheme}: column selector did not appear with Advanced open`);
    }
    await page.locator(".at-filter-more-toggle").click();
    if (await page.locator(".at-filter-more").isVisible()) {
      errors.push(`${colorScheme}: Advanced toggle did not close the advanced filter panel`);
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

  // Verify read-only tables hide the checkbox column/editing affordances and
  // pagination lazily covers the full result without Adminer's Load more link.
  try {
    await page.goto(
      `${base}/?server=127.0.0.1&username=adminer_demo&db=information_schema&select=COLLATIONS&limit=100`,
    );
    await page.waitForSelector(".at-data-workspace", { timeout: 30000 });
    await page.waitForTimeout(150);
    if ((await page.locator(".loadmore").count()) !== 0) {
      errors.push(`${colorScheme}: Load more data link is still rendered`);
    }
    if ((await page.locator(".at-data-workspace").innerText()).includes("Load more data")) {
      errors.push(`${colorScheme}: Load more data text is still visible`);
    }
    const grid = page.locator("#table.at-data-grid");
    const noCheck = await grid.evaluate((el) => el.classList.contains("at-no-check"));
    if (!noCheck) {
      errors.push(`${colorScheme}: read-only table is not marked as having no checkbox column`);
    }
    const readOnlyHeaders = await grid
      .locator("thead tr > *")
      .evaluateAll((cells) =>
        cells
          .filter((cell) => getComputedStyle(cell).display !== "none")
          .slice(0, 2)
          .map((cell) => (cell.textContent || "").trim().slice(0, 30)),
      );
    if (!readOnlyHeaders[0]?.startsWith("#") || readOnlyHeaders[0] === "COLLATION_NAME") {
      errors.push(`${colorScheme}: read-only table header does not start with the row number`);
    }
    const readOnlyRow = await grid
      .locator("tbody tr:first-child > *")
      .evaluateAll((cells) =>
        cells
          .filter((cell) => getComputedStyle(cell).display !== "none")
          .slice(0, 3)
          .map((cell) => ({
            text: (cell.textContent || "").trim().slice(0, 30),
            title: cell.getAttribute("title") || "",
            editHref: cell.getAttribute("data-at-edit-href"),
          })),
      );
    if (readOnlyRow[0]?.text !== "1") {
      errors.push(`${colorScheme}: read-only row does not start with its row number`);
    }
    if (readOnlyRow.some((cell) => cell.title.includes("Click to edit") || cell.editHref)) {
      errors.push(`${colorScheme}: read-only cells still advertise editing`);
    }
    if ((await grid.locator('input[name="check[]"], input#all-page').count()) !== 0) {
      errors.push(`${colorScheme}: read-only table still contains row checkboxes`);
    }
    const visibleCheckCells = await grid
      .locator("tbody td.at-check-cell")
      .evaluateAll((cells) => cells.filter((cell) => getComputedStyle(cell).display !== "none").length);
    if (visibleCheckCells !== 0) {
      errors.push(`${colorScheme}: read-only table still displays the checkbox column`);
    }
    const paginationInfo = (await page.locator(".at-pagination-info").innerText()) || "";
    const totalMatch = paginationInfo.match(/of ([0-9,]+) rows/i);
    const totalRows = totalMatch ? Number(totalMatch[1].replace(/,/g, "")) : 0;
    if (!Number.isFinite(totalRows) || totalRows <= 100) {
      errors.push(`${colorScheme}: read-only pagination does not show the full row count: ${paginationInfo}`);
    }
    await page.locator(".at-page-size select").selectOption("100");
    await page.waitForFunction(
      () => /Showing 1\u2013100 of /.test(document.querySelector(".at-pagination-info")?.textContent || ""),
      null,
      { timeout: 5000 },
    );
    await page.locator(".at-page-number").filter({ hasText: /^2$/ }).click();
    await page.waitForFunction(
      () => /Showing 101\u2013200 of /.test(document.querySelector(".at-pagination-info")?.textContent || ""),
      null,
      { timeout: 15000 },
    );
    const loadedRows = await grid.locator("tbody tr").count();
    if (loadedRows < 101) {
      errors.push(`${colorScheme}: lazy pagination did not load the next server page`);
    }
    const firstVisibleRow = await grid
      .locator("tbody tr:not([hidden]) td.at-row-number")
      .first()
      .innerText();
    if (firstVisibleRow.trim() !== "101") {
      errors.push(`${colorScheme}: second 100-row page does not start at row 101: ${firstVisibleRow}`);
    }
  } catch (error) {
    errors.push(`${colorScheme}: read-only table and lazy pagination test failed: ${error.message}`);
  }

  // Verify the data pagination footer only shows when more than one page exists.
  try {
    await page.goto(`${base}/${dataPath}`);
    await page.waitForSelector(".at-data-workspace", { timeout: 30000 });
    const dataPagination = page.locator(".at-data-pagination");
    if (!(await dataPagination.isVisible())) {
      errors.push(`${colorScheme}: multi-page table pagination footer is hidden`);
    }
    const pagedRowCount = await page.locator("#table tbody tr").count();
    await page.locator(".at-page-size select").selectOption("50");
    await page.waitForTimeout(100);
    if (
      (await dataPagination.isVisible()) ||
      !(await dataPagination.evaluate((el) => el.hidden)) ||
      (await page.locator("#table tbody tr:visible").count()) !== pagedRowCount
    ) {
      errors.push(`${colorScheme}: pagination footer stayed visible when only one page remained`);
    }
    await page.locator(".at-page-size select").evaluate((select) => {
      select.value = "25";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await page.waitForTimeout(100);
    if (!(await dataPagination.isVisible())) {
      errors.push(`${colorScheme}: pagination footer did not return when multiple pages existed again`);
    }
    await page.goto(`${base}/?server=127.0.0.1&username=adminer_demo&db=adminer_demo&select=products`);
    await page.waitForSelector(".at-data-workspace", { timeout: 30000 });
    const singlePageRows = await page.locator("#table tbody tr").count();
    if (
      singlePageRows < 1 ||
      (await page.locator(".at-data-pagination").isVisible()) ||
      !(await page.locator(".at-data-pagination").evaluate((el) => el.hidden)) ||
      (await page.locator("#table tbody tr:visible").count()) !== singlePageRows
    ) {
      errors.push(`${colorScheme}: single-page table still shows the pagination footer`);
    }
  } catch (error) {
    errors.push(`${colorScheme}: single-page pagination test failed: ${error.message}`);
  }

  // Verify the simplified database overview links to table data and hides the
  // raw Adminer search/stats/bulk action clutter.
  try {
    await page.goto(`${base}/${databasePath}`);
    await page.waitForSelector(".at-database-workspace", { timeout: 30000 });
    const overviewBackgrounds = await page.evaluate(() => {
      const style = (sel) => {
        const el = document.querySelector(sel);
        return el ? getComputedStyle(el).backgroundColor : null;
      };
      return {
        sidebarRow: style(".at-sidebar-list li"),
        sidebarLink: style(".at-sidebar-list .at-table-link"),
        mainRow: style(".at-database-list li"),
        mainLink: style(".at-database-list .at-database-link"),
      };
    });
    if (
      !overviewBackgrounds.sidebarRow ||
      overviewBackgrounds.sidebarRow !== overviewBackgrounds.mainRow ||
      overviewBackgrounds.sidebarLink !== "rgba(0, 0, 0, 0)" ||
      overviewBackgrounds.mainLink !== "rgba(0, 0, 0, 0)"
    ) {
      errors.push(
        `${colorScheme}: sidebar and database-view list backgrounds differ: ${JSON.stringify(overviewBackgrounds)}`,
      );
    }
    if ((await page.locator(".at-database-workspace table").count()) !== 0) {
      errors.push(`${colorScheme}: database view still renders Adminer's raw stats table`);
    }
    if ((await page.locator("#content > p.links, #content > h2").count()) !== 0) {
      errors.push(`${colorScheme}: database view still renders raw heading/action links`);
    }
    if ((await page.locator("#content h3#routines, #content h3#events").count()) !== 0) {
      errors.push(`${colorScheme}: database view still renders secondary Adminer sections`);
    }
    if ((await page.locator(".at-database-workspace .at-database-size").count()) !== 0) {
      errors.push(`${colorScheme}: database view still renders table byte sizes`);
    }
    if ((await page.locator(".at-database-actions, .at-database-search").count()) !== 0) {
      errors.push(`${colorScheme}: database view still renders the old inline action/search bars`);
    }
    if (
      (await page.locator(
        ".at-sidebar-query-add, .at-sidebar-table-add, .at-sidebar-create-button, .at-sidebar-section-actions",
      ).count()) !== 0
    ) {
      errors.push(`${colorScheme}: sidebar still renders action buttons on the database view`);
    }
    const overviewQuery = page.locator("#breadcrumb .at-breadcrumb-query");
    if ((await overviewQuery.count()) !== 1 || !(await overviewQuery.isVisible())) {
      errors.push(`${colorScheme}: database breadcrumb is missing the >_ query button`);
    } else {
      if (((await overviewQuery.innerText()) || "").trim() !== ">_") {
        errors.push(`${colorScheme}: database breadcrumb query button is not a >_ glyph`);
      }
      if (
        (await overviewQuery.getAttribute("title")) !== "Query" ||
        (await overviewQuery.getAttribute("aria-label")) !== "Query"
      ) {
        errors.push(`${colorScheme}: database breadcrumb query button is not titled Query`);
      }
      const queryHref = await overviewQuery.getAttribute("href");
      if (!/[?&]sql=/.test(queryHref || "")) {
        errors.push(`${colorScheme}: database breadcrumb query button does not target sql: ${queryHref}`);
      }
    }
    const overviewCreate = page.locator("#breadcrumb .at-breadcrumb-create-button");
    if ((await overviewCreate.count()) !== 1 || !(await overviewCreate.isVisible())) {
      errors.push(`${colorScheme}: breadcrumb New item menu is missing on the database view`);
    } else {
      const createGlyph = (await overviewCreate.locator(".at-breadcrumb-action-glyph").innerText()).trim();
      const createLabel = (await overviewCreate.locator(".at-breadcrumb-action-label").innerText())
        .replace(/\s+/g, " ")
        .trim();
      if (createGlyph !== "+" || createLabel !== "New ...") {
        errors.push(
          `${colorScheme}: breadcrumb create menu is not labeled '+ New ...': ${createGlyph} / ${createLabel}`,
        );
      }
      if (newRowButtonColors) {
        const actionColors = await page.evaluate(() => {
          const colors = (selector) => {
            const el = document.querySelector(selector);
            if (!el) return null;
            const style = getComputedStyle(el);
            return {
              background: style.backgroundColor,
              border: style.borderTopColor,
              color: style.color,
            };
          };
          return {
            query: colors("#breadcrumb .at-breadcrumb-query"),
            create: colors("#breadcrumb .at-breadcrumb-create-button"),
          };
        });
        if (
          JSON.stringify(actionColors.query) !== JSON.stringify(newRowButtonColors) ||
          JSON.stringify(actionColors.create) !== JSON.stringify(newRowButtonColors)
        ) {
          errors.push(
            `${colorScheme}: database breadcrumb actions do not match New Row colors: ${JSON.stringify(actionColors)} vs ${JSON.stringify(newRowButtonColors)}`,
          );
        }
      }
      const searchBox = await page.locator("#breadcrumb .at-database-search-toggle").boundingBox();
      const queryBox = await overviewQuery.boundingBox();
      const createBox = await overviewCreate.boundingBox();
      if (
        !searchBox ||
        !queryBox ||
        !createBox ||
        queryBox.x < searchBox.x + searchBox.width - 1 ||
        createBox.x < queryBox.x + queryBox.width - 1 ||
        Math.max(searchBox.y, queryBox.y, createBox.y) -
          Math.min(searchBox.y, queryBox.y, createBox.y) >
          2
      ) {
        errors.push(`${colorScheme}: database breadcrumb actions are not ordered after search`);
      }
      await overviewCreate.click();
      await page.waitForSelector(".at-create-menu-list", { timeout: 5000 });
      const createEntries = await page.locator(".at-create-menu-list .at-action-link").evaluateAll(
        (els) => els.map((el) => ({ label: (el.textContent || "").trim(), href: el.getAttribute("href") || "" })),
      );
      const expectedActions = [
        ["New table", "create="],
        ["New view", "view="],
        ["New procedure", "procedure="],
        ["New function", "function="],
        ["New event", "event="],
      ];
      for (const [label, param] of expectedActions) {
        const entry = createEntries.find((item) => item.label === label);
        if (!entry || !entry.href.includes(param)) {
          errors.push(`${colorScheme}: breadcrumb plus menu is missing ${label}: ${JSON.stringify(createEntries)}`);
        }
      }
      if (createEntries.some((item) => item.label === "Database schema")) {
        errors.push(`${colorScheme}: Database schema is still inside the breadcrumb plus menu`);
      }
      const createMenuTransforms = await page
        .locator(".at-create-menu-list .at-action-link")
        .evaluateAll((els) => els.map((el) => getComputedStyle(el).textTransform));
      if (createMenuTransforms.some((value) => value !== "none")) {
        errors.push(`${colorScheme}: breadcrumb plus menu labels are still uppercase`);
      }
      await page.keyboard.press("Escape");
      await page.waitForTimeout(80);
      if ((await page.locator(".at-create-menu-list").count()) !== 0) {
        errors.push(`${colorScheme}: breadcrumb plus menu did not close with Escape`);
      }
    }
    if ((await page.locator(".at-database-search-toggle").count()) !== 1) {
      errors.push(`${colorScheme}: database breadcrumb search toggle is missing`);
    } else if (await page.locator(".at-database-search-form").isVisible()) {
      errors.push(`${colorScheme}: database search should start collapsed`);
    } else {
      await page.locator(".at-database-search-toggle").click();
      await page.waitForTimeout(80);
      if (!(await page.locator(".at-database-search-form").isVisible())) {
        errors.push(`${colorScheme}: database breadcrumb search did not open`);
      }
      if ((await page.locator(".at-database-search-form input[name='query']").count()) !== 1) {
        errors.push(`${colorScheme}: database breadcrumb search input is missing`);
      }
      if ((await page.locator(".at-database-search-form select[name='op']").count()) !== 1) {
        errors.push(`${colorScheme}: database breadcrumb search operator is missing`);
      }
      if (!(await page.locator("#breadcrumb .at-breadcrumb-actions").isVisible())) {
        errors.push(`${colorScheme}: database breadcrumb actions disappeared when search opened`);
      }
    }
    const databaseHeader = await page
      .locator(".at-database-workspace .at-database-list-header")
      .evaluate((header) => ({
        text: (header.textContent || "").replace(/\s+/g, " ").trim(),
        columns: [...header.querySelectorAll(".at-database-col")].map((el) =>
          (el.textContent || "").trim().toLowerCase(),
        ),
      }));
    if (
      JSON.stringify(databaseHeader.columns) !== JSON.stringify(["table name", "row count", "actions"]) ||
      /select all|\d+ selected/i.test(databaseHeader.text)
    ) {
      errors.push(`${colorScheme}: database table header columns are wrong: ${JSON.stringify(databaseHeader)}`);
    }
    const overviewRows = page.locator(".at-database-bulk-list > li");
    const overviewRowCount = await overviewRows.count();
    if (
      overviewRowCount <= 25 &&
      ((await page.locator(".at-database-workspace .at-list-pagination").count()) !== 1 ||
        (await page.locator(".at-database-workspace .at-list-pagination").isVisible()) ||
        (await page.locator(".at-database-bulk-list > li:visible").count()) !== overviewRowCount)
    ) {
      errors.push(`${colorScheme}: single-page table list should hide pagination and show every row`);
    }
    const databaseCheckboxes = page.locator(".at-database-bulk-list input.at-database-select");
    const databaseCheckboxCount = await databaseCheckboxes.count();
    if (
      databaseCheckboxCount < 1 ||
      databaseCheckboxCount !== (await page.locator(".at-database-list a.at-database-link").count())
    ) {
      errors.push(`${colorScheme}: database bulk table checkboxes are missing`);
    } else {
      const bulkContainer = page.locator(".at-database-bulk");
      if (await bulkContainer.isVisible()) {
        errors.push(`${colorScheme}: database bulk actions should start hidden`);
      }
      const bulkButtons = page.locator(".at-database-bulk input[type='submit']");
      const initialDisabled = await bulkButtons.evaluateAll((els) => els.map((el) => el.disabled));
      if (!initialDisabled.length || initialDisabled.some((disabled) => !disabled)) {
        errors.push(`${colorScheme}: database bulk actions should start disabled`);
      }
      await page.locator(".at-database-select-all input").check();
      await page.waitForTimeout(80);
      if (!(await bulkContainer.isVisible())) {
        errors.push(`${colorScheme}: database bulk actions did not appear after selection`);
      }
      await page.waitForTimeout(80);
      const enabledDisabled = await bulkButtons.evaluateAll((els) => els.map((el) => el.disabled));
      if (enabledDisabled.length !== initialDisabled.length || enabledDisabled.some((disabled) => disabled)) {
        errors.push(`${colorScheme}: selecting all database tables did not enable bulk actions`);
      }
      const bulkLegends = (await page.locator(".at-database-bulk legend").allInnerTexts()).map(
        (text) => text.replace(/\s+/g, " ").trim().toLowerCase(),
      );
      if (
        !bulkLegends.some((text) => text === `selected (${databaseCheckboxCount})`) ||
        !bulkLegends.some((text) => text === `move to another database (${databaseCheckboxCount})`)
      ) {
        errors.push(`${colorScheme}: database bulk legend count is wrong: ${JSON.stringify(bulkLegends)}`);
      }
      await page.locator(".at-database-select-all input").uncheck();
      await page.waitForTimeout(80);
      const disabledAgain = await bulkButtons.evaluateAll((els) => els.map((el) => el.disabled));
      if (disabledAgain.some((disabled) => !disabled)) {
        errors.push(`${colorScheme}: database bulk actions stayed enabled after clearing selection`);
      }
      if (await bulkContainer.isVisible()) {
        errors.push(`${colorScheme}: database bulk actions stayed visible after clearing selection`);
      }
    }
    const databaseRowsChrome = await page
      .locator(".at-database-bulk-list > li")
      .first()
      .evaluate((row) => {
        const style = getComputedStyle(row);
        const selectCell = row.querySelector(".at-database-select-wrap");
        const selectStyle = selectCell ? getComputedStyle(selectCell) : null;
        return {
          radius: style.borderTopLeftRadius,
          borderBottom: parseFloat(style.borderBottomWidth) || 0,
          selectBorderRight: selectStyle ? parseFloat(selectStyle.borderRightWidth) || 0 : 0,
        };
      });
    if (
      databaseRowsChrome.radius !== "0px" ||
      databaseRowsChrome.borderBottom <= 0 ||
      databaseRowsChrome.selectBorderRight <= 0
    ) {
      errors.push(`${colorScheme}: database table rows do not use clean checkbox table separators: ${JSON.stringify(databaseRowsChrome)}`);
    }
    try {
      await page.waitForFunction(
        () => {
          const rows = [...document.querySelectorAll(".at-database-workspace .at-database-rows")];
          return (
            rows.length > 0 &&
            rows.every((el) => /^\d+ rows?$/.test((el.textContent || "").trim()))
          );
        },
        null,
        { timeout: 10000 },
      );
    } catch {
      errors.push(`${colorScheme}: database view did not show plain table row counts`);
    }
    if ((await page.locator(".at-database-head").count()) !== 0) {
      errors.push(`${colorScheme}: database view still renders the database header block`);
    }
    try {
      const search = page.locator(".at-database-search-form");
      if (!(await search.isVisible())) {
        await page.locator(".at-database-search-toggle").click();
        await page.waitForTimeout(80);
      }
      await search.locator('input[name="query"]').fill("pending");
      await Promise.all([
        page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 15000 }),
        search.locator('input[type="submit"]').click(),
      ]);
      await page.waitForSelector(".at-database-workspace", { timeout: 30000 });
      await page.waitForSelector(".at-database-search-results a", { timeout: 15000 });
      const resultHref = await page.locator(".at-database-search-results a").first().getAttribute("href");
      if (!/[?&]select=orders/.test(resultHref || "") || !/where/.test(resultHref || "")) {
        errors.push(`${colorScheme}: database table search did not return a filtered table link: ${resultHref}`);
      }
      if (!(await page.locator("#breadcrumb").evaluate((el) => el.classList.contains("at-search-open")))) {
        errors.push(`${colorScheme}: database search did not stay open on results`);
      }
    } catch (error) {
      errors.push(`${colorScheme}: database table search failed: ${error.message}`);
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
    if ((await page.locator(".at-database-head").count()) !== 0) {
      errors.push(`${colorScheme}: database list still renders the database header block`);
    }
    const dbNames = await page
      .locator(".at-databases-workspace a.at-database-open")
      .allInnerTexts()
      .then((items) => items.map((name) => name.trim().toLowerCase()));
    if (!dbNames.includes("information_schema")) {
      errors.push(`${colorScheme}: database list is missing information_schema`);
    }
    if ((await page.locator('.at-sidebar-database-list a[href*="db=information_schema"]').count()) !== 1) {
      errors.push(`${colorScheme}: sidebar database list is missing information_schema`);
    }
    if ((await page.locator(".at-sidebar-databases a.at-database-open").count()) < 1) {
      errors.push(`${colorScheme}: sidebar does not list databases when none is selected`);
    }
    if (
      (await page.locator(".at-sidebar-query-add, .at-sidebar-table-add").count()) !== 0 ||
      (await page.locator("#breadcrumb .at-breadcrumb-actions").count()) !== 0
    ) {
      errors.push(`${colorScheme}: database selector shows database action buttons without a selected database`);
    }
    if ((await page.locator(".at-databases-workspace .at-database-size").count()) !== 0) {
      errors.push(`${colorScheme}: database list still renders database byte sizes`);
    }
    const dbSection = page.locator(".at-sidebar-section.at-sidebar-databases");
    if ((await dbSection.count()) !== 1) {
      errors.push(`${colorScheme}: sidebar Databases section is missing`);
    } else {
      if ((await dbSection.locator("button").count()) !== 0) {
        errors.push(`${colorScheme}: sidebar Databases section is still collapsible`);
      }
      const dbHeading = dbSection.locator(".at-sidebar-section-heading");
      if ((await dbHeading.count()) !== 1) {
        errors.push(`${colorScheme}: sidebar Databases heading is missing`);
      } else {
        const dbItems = await dbSection.locator(".at-sidebar-database-list li").count();
        const dbHeadingText = (await dbHeading.locator(":scope > span").first().innerText())
          .replace(/\s+/g, " ")
          .trim()
          .toLowerCase();
        if (dbHeadingText !== `databases (${dbItems})`) {
          errors.push(`${colorScheme}: sidebar Databases heading is not 'Databases (${dbItems})': ${dbHeadingText}`);
        }
        if ((await dbHeading.locator(".badge").count()) !== 0) {
          errors.push(`${colorScheme}: sidebar Databases heading still renders a separate count badge`);
        }
      }
      if (!(await dbSection.locator(".at-sidebar-database-list").isVisible())) {
        errors.push(`${colorScheme}: sidebar database listings are not visible by default`);
      }
      if ((await dbSection.locator(".at-sidebar-list.at-sidebar-database-list").count()) !== 1) {
        errors.push(`${colorScheme}: sidebar Databases list does not use the shared list component`);
      }
      const dbAdd = dbHeading.locator(".at-sidebar-database-add");
      if ((await dbAdd.count()) !== 1 || !(await dbAdd.isVisible())) {
        errors.push(`${colorScheme}: sidebar Databases heading is missing the Create database plus button`);
      } else {
        if (((await dbAdd.innerText()) || "").trim() !== "+") {
          errors.push(`${colorScheme}: sidebar Create database button is not a plus icon`);
        }
        const dbAddHref = await dbAdd.getAttribute("href");
        if (!/[?&]database=/.test(dbAddHref || "") || /[?&]db=/.test(dbAddHref || "")) {
          errors.push(`${colorScheme}: sidebar Create database button has the wrong target: ${dbAddHref}`);
        }
      }
      const dbRowStyle = await dbSection.locator(".at-sidebar-database-list li").first().evaluate((li) => {
        const liStyle = getComputedStyle(li);
        const linkStyle = getComputedStyle(li.querySelector(".at-database-link"));
        return {
          border: liStyle.borderTopWidth,
          borderColor: liStyle.borderTopColor,
          background: liStyle.backgroundColor,
          radius: liStyle.borderTopLeftRadius,
          padding: liStyle.padding,
          height: Math.round(li.getBoundingClientRect().height * 100) / 100,
          linkPadding: linkStyle.padding,
          linkFontSize: linkStyle.fontSize,
          linkFontWeight: linkStyle.fontWeight,
          linkBackground: linkStyle.backgroundColor,
        };
      });
      if (dataSidebarRowStyle && JSON.stringify(dbRowStyle) !== JSON.stringify(dataSidebarRowStyle)) {
        errors.push(`${colorScheme}: sidebar Databases rows do not match Tables row styling`);
      }
      if (dbRowStyle.linkBackground !== "rgba(0, 0, 0, 0)") {
        errors.push(`${colorScheme}: sidebar row link has an extra background: ${dbRowStyle.linkBackground}`);
      }
    }
    try {
      await page.waitForFunction(
        () => {
          const tables = [...document.querySelectorAll(".at-databases-workspace .at-database-tables")];
          return (
            tables.length > 0 &&
            tables.every((el) => /\d+ tables?/.test(el.textContent || ""))
          );
        },
        null,
        { timeout: 10000 },
      );
    } catch {
      errors.push(`${colorScheme}: database list did not show database table counts`);
    }
    const dbListLinks = page.locator(".at-databases-workspace a.at-database-open");
    const dbSchemaLinks = page.locator(".at-databases-workspace a.at-database-schema-link");
    const selectorRowCount = await page.locator(".at-databases-workspace .at-database-list > li").count();
    if (
      selectorRowCount <= 25 &&
      ((await page.locator(".at-databases-workspace .at-list-pagination").count()) !== 1 ||
        (await page.locator(".at-databases-workspace .at-list-pagination").isVisible()) ||
        (await page.locator(".at-databases-workspace .at-database-list > li:visible").count()) !==
          selectorRowCount)
    ) {
      errors.push(`${colorScheme}: single-page database list should hide pagination and show every row`);
    }
    if ((await dbListLinks.count()) < 1) {
      errors.push(`${colorScheme}: database list has no database links`);
    } else {
      const selectorHeader = await page
        .locator(".at-databases-workspace .at-database-list-header")
        .evaluate((header) => ({
          text: (header.textContent || "").replace(/\s+/g, " ").trim(),
          columns: [...header.querySelectorAll(".at-database-col")].map((el) =>
            (el.textContent || "").trim().toLowerCase(),
          ),
        }));
      if (
        JSON.stringify(selectorHeader.columns) !== JSON.stringify(["database", "tables", "actions"]) ||
        /select all|\d+ selected/i.test(selectorHeader.text)
      ) {
        errors.push(`${colorScheme}: database selector header columns are wrong: ${JSON.stringify(selectorHeader)}`);
      }
      if ((await dbSchemaLinks.count()) !== (await dbListLinks.count())) {
        errors.push(`${colorScheme}: database selector is missing per-database Schema actions`);
      } else {
        const schemaHref = await dbSchemaLinks.first().getAttribute("href");
        if (!/[?&]schema=/.test(schemaHref || "") || !/[?&]db=/.test(schemaHref || "")) {
          errors.push(`${colorScheme}: database Schema action has the wrong target: ${schemaHref}`);
        }
      }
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

  // Verify multi-page table list pagination, page-aware selection, and page sizes.
  try {
    await page.goto(
      `${base}/?server=127.0.0.1&username=adminer_demo&db=information_schema`,
    );
    await page.waitForSelector(".at-database-workspace", { timeout: 30000 });
    const listPager = page.locator(".at-database-workspace .at-list-pagination");
    const listRows = page.locator(".at-database-bulk-list > li");
    const totalTables = await listRows.count();
    if (totalTables <= 25) {
      errors.push(`${colorScheme}: information_schema table list has too few rows to test pagination: ${totalTables}`);
    } else {
      const visibleCount = () => page.locator(".at-database-bulk-list > li:visible").count();
      const checkedCount = () =>
        page.locator(".at-database-bulk-list input.at-database-select:checked").count();
      const selectAll = page.locator(".at-database-select-all input");
      if (!(await listPager.isVisible())) {
        errors.push(`${colorScheme}: multi-page table list pagination is hidden`);
      } else {
        const page1Info = (await listPager.locator(".at-pagination-info").innerText()).replace(/\s+/g, " ").trim();
        if (page1Info !== `Showing 1\u201325 of ${totalTables} tables`) {
          errors.push(`${colorScheme}: table list pagination info is wrong: ${page1Info}`);
        }
        if ((await visibleCount()) !== 25) {
          errors.push(`${colorScheme}: table list first page does not show 25 rows`);
        }
        await selectAll.check();
        await page.waitForTimeout(80);
        if ((await checkedCount()) !== 25) {
          errors.push(`${colorScheme}: table list select-all did not limit selection to the visible page`);
        }
        if (await page.locator(".at-database-bulk").isVisible()) {
          errors.push(`${colorScheme}: empty bulk action bar is visible for a list without bulk actions`);
        }
        await listPager.locator(".at-page-next").click();
        await page.waitForFunction(
          (total) => {
            const info = (document.querySelector(".at-database-workspace .at-pagination-info")?.textContent || "")
              .replace(/\s+/g, " ")
              .trim();
            return info === `Showing 26\u2013${Math.min(50, total)} of ${total} tables`;
          },
          totalTables,
          { timeout: 5000 },
        );
        const page2Visible = await visibleCount();
        if (page2Visible !== Math.min(25, totalTables - 25)) {
          errors.push(`${colorScheme}: table list second page shows the wrong number of rows: ${page2Visible}`);
        }
        if (await selectAll.isChecked()) {
          errors.push(`${colorScheme}: table list select-all stayed checked on an unselected page`);
        }
        await page.locator(".at-database-bulk-list > li:visible input.at-database-select").first().check();
        await page.waitForTimeout(80);
        if ((await checkedCount()) !== 26) {
          errors.push(`${colorScheme}: table list selection did not persist across pages`);
        }
        await listPager.locator(".at-page-prev").click();
        await page.waitForFunction(
          (total) => {
            const info = (document.querySelector(".at-database-workspace .at-pagination-info")?.textContent || "")
              .replace(/\s+/g, " ")
              .trim();
            return info === `Showing 1\u201325 of ${total} tables`;
          },
          totalTables,
          { timeout: 5000 },
        );
        if (!(await selectAll.isChecked())) {
          errors.push(`${colorScheme}: table list select-all did not reflect the selected visible page`);
        }
        await selectAll.uncheck();
        await page.waitForTimeout(80);
        if ((await checkedCount()) !== 1) {
          errors.push(`${colorScheme}: table list select-all cleared selections from other pages`);
        }
        await listPager.locator(".at-page-size select").selectOption("50");
        await page.waitForTimeout(80);
        const size50 = Math.min(50, totalTables);
        const size50Info = (await listPager.locator(".at-pagination-info").innerText()).replace(/\s+/g, " ").trim();
        if (
          (await visibleCount()) !== size50 ||
          size50Info !== `Showing 1\u2013${size50} of ${totalTables} tables` ||
          (await listPager.isVisible()) !== (totalTables > 50)
        ) {
          errors.push(`${colorScheme}: table list 50-per-page pagination is wrong: ${size50Info}`);
        }
        await listPager.locator(".at-page-size select").evaluate((select) => {
          select.value = "100";
          select.dispatchEvent(new Event("change", { bubbles: true }));
        });
        await page.waitForTimeout(80);
        if ((await listPager.isVisible()) !== (totalTables > 100)) {
          errors.push(`${colorScheme}: table list pagination should hide when all rows fit on one page`);
        }
        if ((await page.locator(".at-database-bulk-list > li:visible").count()) !== Math.min(100, totalTables)) {
          errors.push(`${colorScheme}: table list 100-per-page mode did not show the expected rows`);
        }
      }
    }
  } catch (error) {
    errors.push(`${colorScheme}: table list pagination test failed: ${error.message}`);
  }

  // Verify multi-page database list pagination using an extended selector response.
  try {
    const selectorPattern = /\/\?server=127\.0\.0\.1&username=adminer_demo$/;
    const selectorFixture = async (route) => {
      const response = await route.fetch();
      const html = await response.text();
      const lines = html.split("\n");
      const rowIndex = lines.findIndex(
        (line) => line.includes("name='db[]'") && line.includes("value='adminer_demo'"),
      );
      const closeIndex = lines.findIndex((line) => line.trim() === "</table>");
      if (rowIndex < 0 || closeIndex < 0 || closeIndex < rowIndex) {
        await route.fulfill({ response, body: html });
        return;
      }
      const template = lines[rowIndex];
      const extraRows = [];
      for (let index = 1; index <= 28; index++) {
        const name = `fixture_db_${String(index).padStart(2, "0")}`;
        extraRows.push(
          template
            .replaceAll("adminer_demo", name)
            .replaceAll("db-0", `fixture-db-${index}`),
        );
      }
      lines.splice(closeIndex, 0, ...extraRows);
      await route.fulfill({ response, body: lines.join("\n") });
    };
    await page.route(selectorPattern, selectorFixture);
    try {
      await page.goto(`${base}/${databasesPath}`);
      await page.waitForSelector(".at-databases-workspace", { timeout: 30000 });
      const selectorPager = page.locator(".at-databases-workspace .at-list-pagination");
      const selectorRows = page.locator(".at-databases-workspace .at-database-list > li");
      const totalDatabases = await selectorRows.count();
      if (totalDatabases < 29) {
        errors.push(`${colorScheme}: fixture database selector did not render enough rows: ${totalDatabases}`);
      } else if (!(await selectorPager.isVisible())) {
        errors.push(`${colorScheme}: multi-page database list pagination is hidden`);
      } else {
        const page1Info = (await selectorPager.locator(".at-pagination-info").innerText()).replace(/\s+/g, " ").trim();
        if (
          page1Info !== `Showing 1\u201325 of ${totalDatabases} databases` ||
          (await page.locator(".at-databases-workspace .at-database-list > li:visible").count()) !== 25
        ) {
          errors.push(`${colorScheme}: database list pagination first page is wrong: ${page1Info}`);
        }
        await selectorPager.locator(".at-page-next").click();
        await page.waitForFunction(
          (total) => {
            const info = (document.querySelector(".at-databases-workspace .at-pagination-info")?.textContent || "")
              .replace(/\s+/g, " ")
              .trim();
            return info === `Showing 26\u2013${total} of ${total} databases`;
          },
          totalDatabases,
          { timeout: 5000 },
        );
        if (
          (await page.locator(".at-databases-workspace .at-database-list > li:visible").count()) !==
          totalDatabases - 25
        ) {
          errors.push(`${colorScheme}: database list second page shows the wrong number of rows`);
        }
        await selectorPager.locator(".at-page-size select").selectOption("50");
        await page.waitForTimeout(80);
        if (totalDatabases <= 50) {
          if (
            await selectorPager.isVisible() ||
            (await page.locator(".at-databases-workspace .at-database-list > li:visible").count()) !==
              totalDatabases
          ) {
            errors.push(`${colorScheme}: database list pagination did not hide when rows fit on one page`);
          }
        }
      }
    } finally {
      await page.unroute(selectorPattern, selectorFixture);
    }
  } catch (error) {
    errors.push(`${colorScheme}: database list pagination test failed: ${error.message}`);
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
    if ((await page.locator("#breadcrumb .at-breadcrumb-actions").count()) !== 0) {
      errors.push(`${colorScheme}: edit form page shows database breadcrumb actions`);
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
    const editFormBox = await page.locator(".at-edit-form").boundingBox();
    const contentBox = await page.locator("#content").boundingBox();
    if (
      !editFormBox ||
      !contentBox ||
      Math.abs(editFormBox.width - contentBox.width) > 1
    ) {
      errors.push(`${colorScheme}: edit form does not span the full content width`);
    }
    const editActionsJustify = await page
      .locator('.at-edit-form > p:has(> input[type="submit"])')
      .evaluate((el) => getComputedStyle(el).justifyContent);
    if (editActionsJustify !== "center") {
      errors.push(`${colorScheme}: edit form action buttons are not centered`);
    }
    await page.screenshot({
      path: join(outDir, `adminer-edit-form-${colorScheme}.png`),
      type: "png",
    });
  } catch (error) {
    errors.push(`${colorScheme}: edit form theme test failed: ${error.message}`);
  }

  // Verify full edit forms update the URL and restore the previous table URL,
  // including when the History API is restricted.
  try {
    await page.goto(`${base}/${dataPath}`);
    await page.waitForSelector(".at-data-workspace", { timeout: 30000 });
    const editCell = page.locator("#table tbody tr:first-child td.at-data-cell").nth(1);
    await editCell.click({ modifiers: ["Shift"] });
    await page.waitForSelector(".at-edit-form", { timeout: 30000 });
    await page.waitForFunction(() => /[?&]edit=orders/.test(location.search), null, {
      timeout: 5000,
    });
    if (!/[?&]edit=orders/.test(page.url())) {
      errors.push(`${colorScheme}: opening an edit form did not update the URL: ${page.url()}`);
    }
    const tableCrumb = page.locator("#breadcrumb a").filter({ hasText: /^orders$/ }).last();
    await tableCrumb.click();
    await page.waitForSelector(".at-data-workspace", { timeout: 30000 });
    await page.waitForFunction(() => /[?&]select=orders/.test(location.search), null, {
      timeout: 5000,
    });
    if (!/[?&]select=orders/.test(page.url())) {
      errors.push(`${colorScheme}: returning to the table did not restore its URL: ${page.url()}`);
    }

    const fallback = await newContext(colorScheme);
    await fallback.context.addInitScript(() => {
      history.pushState = () => {
        throw new DOMException("History API blocked", "SecurityError");
      };
    });
    await login(fallback.page);
    await fallback.page.goto(`${base}/${dataPath}`);
    await fallback.page.waitForSelector(".at-data-workspace", { timeout: 30000 });
    const fallbackCell = fallback.page
      .locator("#table tbody tr:first-child td.at-data-cell")
      .nth(1);
    await fallbackCell.click({ modifiers: ["Shift"] });
    await fallback.page.waitForSelector(".at-edit-form", { timeout: 30000 });
    await fallback.page.waitForFunction(() => /[?&]edit=orders/.test(location.search), null, {
      timeout: 10000,
    });
    if (!/[?&]edit=orders/.test(fallback.page.url())) {
      errors.push(
        `${colorScheme}: edit form URL stayed stale when pushState was restricted: ${fallback.page.url()}`,
      );
    }
    const fallbackCrumb = fallback.page
      .locator("#breadcrumb a")
      .filter({ hasText: /^orders$/ })
      .last();
    await fallbackCrumb.click();
    await fallback.page.waitForSelector(".at-data-workspace", { timeout: 30000 });
    await fallback.page.waitForFunction(() => /[?&]select=orders/.test(location.search), null, {
      timeout: 10000,
    });
    if (!/[?&]select=orders/.test(fallback.page.url())) {
      errors.push(
        `${colorScheme}: table URL did not restore when pushState was restricted: ${fallback.page.url()}`,
      );
    }
    await fallback.context.close();
  } catch (error) {
    errors.push(`${colorScheme}: navigation URL test failed: ${error.message}`);
  }

  // Verify create/alter table forms use the unified full-width card layout.
  try {
    const createUrl = `${base}/?server=127.0.0.1&username=adminer_demo&db=adminer_demo&create=`;
    await page.goto(createUrl);
    await page.waitForSelector(".at-create-form", { timeout: 30000 });
    if ((await page.locator("#content > h2").count()) !== 0) {
      errors.push(`${colorScheme}: create table form still renders a duplicate page heading`);
    }
    if ((await page.locator("#breadcrumb .at-breadcrumb-actions").count()) !== 0) {
      errors.push(`${colorScheme}: create table page shows database breadcrumb actions`);
    }
    const createFormBox = await page.locator(".at-create-form").boundingBox();
    const createContentBox = await page.locator("#content").boundingBox();
    if (
      !createFormBox ||
      !createContentBox ||
      Math.abs(createFormBox.width - createContentBox.width) > 1
    ) {
      errors.push(`${colorScheme}: create table form does not span the full content width`);
    }
    const createChrome = await page.locator(".at-create-form").evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        border: parseFloat(style.borderTopWidth) || 0,
        radius: parseFloat(style.borderTopLeftRadius) || 0,
        background: style.backgroundColor,
      };
    });
    if (createChrome.border <= 0 || createChrome.radius <= 0) {
      errors.push(`${colorScheme}: create table form is not rendered as a themed card`);
    }
    if (createChrome.background === "rgba(0, 0, 0, 0)") {
      errors.push(`${colorScheme}: create table form card has no background`);
    }
    const fieldsTableStyle = await page.locator(".at-create-form #edit-fields").evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        border: parseFloat(style.borderTopWidth) || 0,
        background: style.backgroundColor,
      };
    });
    if (fieldsTableStyle.border !== 0 || fieldsTableStyle.background !== "rgba(0, 0, 0, 0)") {
      errors.push(`${colorScheme}: create table fields grid still renders as a nested card`);
    }
    const scrollStyle = await page.locator(".at-create-form > .scrollable").evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        border: parseFloat(style.borderTopWidth) || 0,
        background: style.backgroundColor,
      };
    });
    if (scrollStyle.border !== 0 || scrollStyle.background !== "rgba(0, 0, 0, 0)") {
      errors.push(`${colorScheme}: create table grid wrapper still renders as a nested card`);
    }
    const engine = await page.locator('.at-create-form select[name="Engine"]').evaluate((el) => ({
      value: el.value,
      text: (el.selectedOptions[0]?.textContent || "").trim(),
    }));
    if (engine.value !== "InnoDB" || !/InnoDB/i.test(engine.text)) {
      errors.push(`${colorScheme}: create table engine is not defaulted to InnoDB: ${JSON.stringify(engine)}`);
    }
    if (!(await page.locator(".at-create-hint").isVisible())) {
      errors.push(`${colorScheme}: create table guidance hint is missing`);
    } else {
      const hintText = (await page.locator(".at-create-hint").innerText()) || "";
      if (!/A_I/i.test(hintText) || !/auto-increment/i.test(hintText)) {
        errors.push(`${colorScheme}: create table hint does not explain the A_I column`);
      }
    }
    const saveButtons = await page
      .locator('.at-create-form input[type="submit"][value="Save"]')
      .evaluateAll((els) =>
        els.map((el) => Boolean(el.offsetWidth || el.offsetHeight || el.getClientRects().length)),
      );
    if (saveButtons.filter(Boolean).length !== 1) {
      errors.push(`${colorScheme}: create table form should show exactly one Save button`);
    }
    const actionLayout = await page.locator(".at-create-form").evaluate((form) => {
      const children = [...form.children];
      const fieldset = children.find((child) => child.tagName === "FIELDSET");
      const actionRow = children.find(
        (child) =>
          child.matches("p") &&
          child.querySelector('input[type="submit"]') &&
          !child.querySelector('input[name="name"]'),
      );
      if (!fieldset || !actionRow) return null;
      return {
        fieldsetIndex: children.indexOf(fieldset),
        actionIndex: children.indexOf(actionRow),
        justify: getComputedStyle(actionRow).justifyContent,
      };
    });
    if (!actionLayout || actionLayout.actionIndex <= actionLayout.fieldsetIndex) {
      errors.push(`${colorScheme}: create table actions are not below the partition section`);
    }
    if (!actionLayout || actionLayout.justify !== "center") {
      errors.push(`${colorScheme}: create table action buttons are not centered`);
    }
    const createSaveBox = await page
      .locator('.at-create-form > p > input[type="submit"][value="Save"]')
      .last()
      .boundingBox();
    if (
      createSaveBox &&
      createFormBox &&
      Math.abs(
        createSaveBox.x + createSaveBox.width / 2 - (createFormBox.x + createFormBox.width / 2),
      ) > 2
    ) {
      errors.push(`${colorScheme}: create table Save button is not centered in the card`);
    }
    const createGrid = await page
      .locator(".at-create-form > .scrollable")
      .evaluate((el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));
    if (createGrid.scrollWidth > createGrid.clientWidth + 1) {
      errors.push(`${colorScheme}: create table default columns overflow the form card`);
    }
    const fieldHeaders = (await page.locator("#edit-fields thead th").allInnerTexts())
      .map((text) => text.replace(/\s+/g, " ").trim().toLowerCase());
    for (const header of ["column name", "type", "length", "options", "null", "a_i"]) {
      if (!fieldHeaders.some((text) => text === header)) {
        errors.push(`${colorScheme}: create table is missing the '${header}' column heading`);
      }
    }
    const hiddenIconSpans = await page
      .locator("#edit-fields .icon span")
      .evaluateAll((els) => els.filter((el) => getComputedStyle(el).display === "none").length);
    if (hiddenIconSpans > 0) {
      errors.push(`${colorScheme}: create table field action icons are hidden`);
    }
    const partitionSection = await page.locator(".at-create-form > fieldset").evaluate((el) => {
      const style = getComputedStyle(el);
      const link = el.querySelector("legend a");
      const linkStyle = link ? getComputedStyle(link) : null;
      return {
        border: parseFloat(style.borderTopWidth) || 0,
        radius: parseFloat(style.borderTopLeftRadius) || 0,
        background: style.backgroundColor,
        linkVisible: Boolean(link && link.getClientRects().length),
        linkColor: linkStyle?.color || "",
      };
    });
    if (
      partitionSection.border <= 0 ||
      partitionSection.radius <= 0 ||
      partitionSection.background === "rgba(0, 0, 0, 0)" ||
      !partitionSection.linkVisible
    ) {
      errors.push(`${colorScheme}: Partition By does not render as a distinct section: ${JSON.stringify(partitionSection)}`);
    }
    await page.locator(".at-create-form > fieldset legend a").click();
    await page.waitForTimeout(80);
    if (!(await page.locator("#fieldset-partition").isVisible())) {
      errors.push(`${colorScheme}: Partition By section did not expand`);
    }
    await page.locator(".at-create-form > fieldset legend a").click();
    await page.waitForTimeout(80);
    if (await page.locator("#fieldset-partition").isVisible()) {
      errors.push(`${colorScheme}: Partition By section did not collapse`);
    }

    await page.goto(`${base}/?server=127.0.0.1&username=adminer_demo&db=adminer_demo&create=orders`);
    await page.waitForSelector(".at-create-form", { timeout: 30000 });
    if ((await page.locator("#content > h2").count()) !== 0) {
      errors.push(`${colorScheme}: alter table form still renders a duplicate page heading`);
    }
    if ((await page.locator(".at-create-hint").count()) !== 0) {
      errors.push(`${colorScheme}: alter table form should not show the new-table hint`);
    }
    if ((await page.locator(".at-create-form #edit-fields tbody tr").count()) < 1) {
      errors.push(`${colorScheme}: alter table form has no existing column rows`);
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(createUrl);
    await page.waitForSelector(".at-create-form", { timeout: 30000 });
    await page.waitForTimeout(150);
    const mobileCreateMetrics = await page.evaluate(() => ({
      docWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.scrollWidth,
      viewport: window.innerWidth,
    }));
    if (
      mobileCreateMetrics.docWidth > mobileCreateMetrics.viewport + 1 ||
      mobileCreateMetrics.bodyWidth > mobileCreateMetrics.viewport + 1
    ) {
      errors.push(`${colorScheme}: mobile create table page overflows horizontally`);
    }
    const mobileCreateBox = await page.locator(".at-create-form").boundingBox();
    if (
      !mobileCreateBox ||
      mobileCreateBox.x < -1 ||
      mobileCreateBox.x + mobileCreateBox.width > mobileCreateMetrics.viewport + 1
    ) {
      errors.push(`${colorScheme}: mobile create table card overflows the viewport`);
    }
    const mobileGridBox = await page.locator(".at-create-form > .scrollable").boundingBox();
    if (
      !mobileGridBox ||
      mobileGridBox.x < -1 ||
      mobileGridBox.x + mobileGridBox.width > mobileCreateMetrics.viewport + 1
    ) {
      errors.push(`${colorScheme}: mobile create table grid is not contained inside its card`);
    }
    await page.setViewportSize(viewport);
  } catch (error) {
    errors.push(`${colorScheme}: create table theme test failed: ${error.message}`);
  }

  // Verify import pages use the unified card/section layout and avoid a dead
  // sidebar on server-level imports without a selected database.
  try {
    await page.goto(
      `${base}/?server=127.0.0.1&username=adminer_demo&db=adminer_demo&import=`,
    );
    await page.waitForSelector(".at-import-form", { timeout: 30000 });
    if ((await page.locator("#content > h2").count()) !== 0) {
      errors.push(`${colorScheme}: import page still renders a duplicate heading`);
    }
    const importBox = await page.locator(".at-import-form").boundingBox();
    const importContentBox = await page.locator("#content").boundingBox();
    if (!importBox || !importContentBox || Math.abs(importBox.width - importContentBox.width) > 1) {
      errors.push(`${colorScheme}: import form does not span the full content width`);
    }
    const importSections = await page.locator(".at-import-form > fieldset").evaluateAll((els) =>
      els.map((el) => {
        const style = getComputedStyle(el);
        return {
          legend: (el.querySelector("legend")?.textContent || "").trim().toLowerCase(),
          borderTop: parseFloat(style.borderTopWidth) || 0,
          borderBottom: parseFloat(style.borderBottomWidth) || 0,
          radius: parseFloat(style.borderTopLeftRadius) || 0,
          background: style.backgroundColor,
        };
      }),
    );
    if (
      importSections.length !== 1 ||
      importSections[0]?.legend !== "file upload" ||
      importSections.some(
        (section) =>
          section.borderTop !== 0 ||
          section.borderBottom <= 0 ||
          section.radius !== 0 ||
          section.background !== "rgba(0, 0, 0, 0)",
      )
    ) {
      errors.push(`${colorScheme}: import sections are not styled consistently: ${JSON.stringify(importSections)}`);
    }
    if (!(await page.locator('.at-import-form input[type="file"]').isVisible())) {
      errors.push(`${colorScheme}: import file input is missing`);
    }
    if (!(await page.locator('.at-import-form input[value="Execute"]').isVisible())) {
      errors.push(`${colorScheme}: import Execute button is missing`);
    }
    if ((await page.locator('.at-import-form input[name="webfile"]').count()) !== 0) {
      errors.push(`${colorScheme}: import From server action is still rendered`);
    }
    if ((await page.locator('.at-import-form input[type="checkbox"]').count()) !== 2) {
      errors.push(`${colorScheme}: import options are missing`);
    }

    const failingImport = `CREATE DATABASE \`adminer_demo\`;\n`;
    await page.locator('.at-import-form input[type="file"]').setInputFiles({
      name: "ok.sql",
      mimeType: "application/sql",
      buffer: Buffer.from(failingImport),
    });
    await Promise.all([
      page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 15000 }),
      page.locator('.at-import-form input[value="Execute"]').click(),
    ]);
    await page.waitForSelector(".at-import-form", { timeout: 30000 });
    await page.waitForTimeout(150);
    if ((await page.locator("#content > .error").count()) !== 1) {
      errors.push(`${colorScheme}: failed import did not show its error alert`);
    }
    if ((await page.locator("#content > .message").count()) !== 0) {
      errors.push(`${colorScheme}: failed import still shows a green success message`);
    }
    const queryBlock = page.locator(".at-query-block");
    const expandQuery = page.locator(".at-query-expand");
    if ((await queryBlock.count()) !== 1 || (await expandQuery.count()) !== 1) {
      errors.push(`${colorScheme}: failed import query has no expand control`);
    } else {
      if ((await expandQuery.getAttribute("aria-expanded")) !== "false") {
        errors.push(`${colorScheme}: imported query starts expanded`);
      }
      await expandQuery.click();
      await page.waitForTimeout(60);
      if (
        !(await queryBlock.evaluate((el) => el.classList.contains("expanded"))) ||
        (await expandQuery.getAttribute("aria-expanded")) !== "true"
      ) {
        errors.push(`${colorScheme}: imported query did not expand`);
      }
      await expandQuery.click();
      await page.waitForTimeout(60);
      if (await queryBlock.evaluate((el) => el.classList.contains("expanded"))) {
        errors.push(`${colorScheme}: imported query did not collapse`);
      }
    }

    await page.goto(`${base}/?server=127.0.0.1&username=adminer_demo&import=`);
    await page.waitForSelector(".at-import-form", { timeout: 30000 });
    await page.waitForTimeout(120);
    if (
      (await page.locator(".at-sidebar-query-add, .at-sidebar-table-add").count()) !== 0 ||
      (await page.locator("#breadcrumb .at-breadcrumb-actions").count()) !== 0
    ) {
      errors.push(`${colorScheme}: server-level import shows database action buttons without a database`);
    }
    const importSidebarSearch = page.locator("#at-sidebar input[type='search']");
    if (
      (await importSidebarSearch.count()) !== 1 ||
      (await importSidebarSearch.getAttribute("placeholder")) !== "Search databases"
    ) {
      errors.push(`${colorScheme}: server-level import sidebar search is not set to databases`);
    }
    if ((await page.locator(".at-sidebar-database-list a").count()) < 1) {
      errors.push(`${colorScheme}: server-level import sidebar is blank instead of listing databases`);
    }
  } catch (error) {
    errors.push(`${colorScheme}: import page theme test failed: ${error.message}`);
  }

  // Verify SQL command and result pages use the unified card, real command
  // input, no History block, and bottom-centered action row.
  try {
    await page.goto(`${base}/?server=127.0.0.1&username=adminer_demo&db=adminer_demo&sql=`);
    await page.waitForSelector(".at-sql-form", { timeout: 30000 });
    await page.waitForTimeout(150);
    if ((await page.locator("#content > h2").count()) !== 0) {
      errors.push(`${colorScheme}: SQL command still renders a duplicate heading`);
    }
    if ((await page.locator("#breadcrumb .at-breadcrumb-actions").count()) !== 0) {
      errors.push(`${colorScheme}: SQL command page shows database breadcrumb actions`);
    }
    const sqlCard = await formCardMetrics(page, ".at-sql-form");
    if (
      !sqlCard ||
      Math.abs(sqlCard.width - sqlCard.contentWidth) > 1 ||
      sqlCard.border <= 0 ||
      sqlCard.radius <= 0 ||
      sqlCard.background === "rgba(0, 0, 0, 0)"
    ) {
      errors.push(`${colorScheme}: SQL command is not a full-width themed card: ${JSON.stringify(sqlCard)}`);
    }
    const sqlInput = page.locator(".at-sql-form textarea.at-sql-input");
    if ((await sqlInput.count()) !== 1 || !(await sqlInput.isVisible())) {
      errors.push(`${colorScheme}: SQL command has no visible command input`);
    }
    if (!/SQL command/i.test((await sqlInput.getAttribute("placeholder")) || "")) {
      errors.push(`${colorScheme}: SQL command input is missing its placeholder`);
    }
    if (await page.locator(".at-sql-form pre.sqlarea").isVisible()) {
      errors.push(`${colorScheme}: SQL command still shows the old contenteditable editor`);
    }
    if ((await page.locator(".at-sql-form fieldset").count()) !== 0) {
      errors.push(`${colorScheme}: SQL command still renders the History block`);
    }
    const sqlEditor = await sqlInput.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const form = el.closest("form")?.getBoundingClientRect();
      const style = getComputedStyle(el);
      return {
        width: rect.width,
        height: rect.height,
        left: rect.left,
        right: rect.right,
        formLeft: form?.left || 0,
        formRight: form?.right || 0,
        overflowX: style.overflowX,
      };
    });
    if (
      !sqlEditor ||
      sqlEditor.width < sqlCard.width - 44 ||
      sqlEditor.left < sqlCard.left + 10 ||
      sqlEditor.right > sqlCard.right - 10 ||
      sqlEditor.height < 230 ||
      !["auto", "scroll"].includes(sqlEditor.overflowX)
    ) {
      errors.push(`${colorScheme}: SQL editor does not fill the command card: ${JSON.stringify(sqlEditor)}`);
    }
    const sqlActions = await actionRowMetrics(page, ".at-sql-actions");
    if (
      !sqlActions ||
      sqlActions.justify !== "center" ||
      Math.abs(sqlActions.groupMid - sqlActions.formMid) > 2 ||
      !sqlActions.isLast ||
      sqlActions.rowHeight > 48
    ) {
      errors.push(`${colorScheme}: SQL action row is not bottom-centered: ${JSON.stringify(sqlActions)}`);
    }
    const limitBox = await page.locator('.at-sql-actions input[name="limit"]').boundingBox();
    if (!limitBox || limitBox.width > 110) {
      errors.push(`${colorScheme}: SQL Limit rows input is oversized: ${JSON.stringify(limitBox)}`);
    }
    const sqlCheckboxes = await page
      .locator('.at-sql-actions input[type="checkbox"]')
      .evaluateAll((els) =>
        els.map((el) => {
          const rect = el.getBoundingClientRect();
          return { width: rect.width, height: rect.height };
        }),
      );
    if (
      sqlCheckboxes.length !== 2 ||
      sqlCheckboxes.some((box) => box.width > 18 || box.height > 18 || box.width < 13)
    ) {
      errors.push(`${colorScheme}: SQL option checkboxes are not aligned/sized: ${JSON.stringify(sqlCheckboxes)}`);
    }

    await sqlInput.fill("SELECT 1 AS theme_check;");
    await Promise.all([
      page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 15000 }),
      page.locator('.at-sql-form input[value="Execute"]').click(),
    ]);
    await page.waitForSelector(".at-sql-result-form", { timeout: 30000 });
    await page.waitForTimeout(250);
    if ((await page.locator("#content > h2").count()) !== 0) {
      errors.push(`${colorScheme}: SQL result page still renders a duplicate heading`);
    }
    if ((await page.locator("#content > pre.at-result-query").count()) !== 1) {
      errors.push(`${colorScheme}: SQL result query is not rendered as a themed query block`);
    }
    const sqlResultCard = await formCardMetrics(page, ".at-sql-result-form");
    if (
      !sqlResultCard ||
      Math.abs(sqlResultCard.width - sqlResultCard.contentWidth) > 1 ||
      sqlResultCard.border <= 0 ||
      sqlResultCard.radius <= 0
    ) {
      errors.push(`${colorScheme}: SQL result card is not full width: ${JSON.stringify(sqlResultCard)}`);
    }
    const sqlResultFit = await page.locator(".at-sql-result-form").evaluate((form) => {
      const wrap = form.querySelector(":scope > .scrollable");
      const table = wrap?.querySelector("table");
      if (!wrap || !table) return null;
      const wrapStyle = getComputedStyle(wrap);
      const formRect = form.getBoundingClientRect();
      const wrapRect = wrap.getBoundingClientRect();
      return {
        formWidth: formRect.width,
        wrapWidth: wrapRect.width,
        wrapLeft: wrapRect.left,
        wrapRight: wrapRect.right,
        formLeft: formRect.left,
        formRight: formRect.right,
        border: parseFloat(wrapStyle.borderTopWidth) || 0,
        background: wrapStyle.backgroundColor,
        tableWidth: table.getBoundingClientRect().width,
        rows: table.querySelectorAll("tbody tr").length,
      };
    });
    if (
      !sqlResultFit ||
      sqlResultFit.border !== 0 ||
      sqlResultFit.background !== "rgba(0, 0, 0, 0)" ||
      sqlResultFit.wrapLeft < sqlResultFit.formLeft + 10 ||
      sqlResultFit.wrapRight > sqlResultFit.formRight - 10 ||
      sqlResultFit.wrapWidth < sqlResultFit.formWidth - 44 ||
      sqlResultFit.rows < 1
    ) {
      errors.push(`${colorScheme}: SQL result table is not contained in its card: ${JSON.stringify(sqlResultFit)}`);
    }
    const resultFooterText = (await page.locator(".at-result-footer").innerText()) || "";
    if (!resultFooterText.includes("1 row") || resultFooterText.includes(",")) {
      errors.push(`${colorScheme}: SQL result footer is not curated: ${JSON.stringify(resultFooterText)}`);
    }

    await page.goto(`${base}/?server=127.0.0.1&username=adminer_demo&db=adminer_demo&sql=`);
    await page.waitForSelector(".at-sql-form", { timeout: 30000 });
    await page.waitForTimeout(150);
    if ((await page.locator(".at-sql-form fieldset").count()) !== 0) {
      errors.push(`${colorScheme}: SQL command shows History after running a query`);
    }
    const refreshedInput = page.locator(".at-sql-form textarea.at-sql-input");
    if ((await refreshedInput.count()) !== 1 || !(await refreshedInput.isVisible())) {
      errors.push(`${colorScheme}: SQL command input disappeared after execution`);
    }
    const refreshedActions = await actionRowMetrics(page, ".at-sql-actions");
    if (
      !refreshedActions ||
      refreshedActions.justify !== "center" ||
      Math.abs(refreshedActions.groupMid - refreshedActions.formMid) > 2 ||
      !refreshedActions.isLast
    ) {
      errors.push(`${colorScheme}: SQL actions are not bottom-centered after reload: ${JSON.stringify(refreshedActions)}`);
    }
  } catch (error) {
    errors.push(`${colorScheme}: SQL command theme test failed: ${error.message}`);
  }

  // Verify export options, table list, plain row counts and Export action all
  // use the unified card layout.
  try {
    await page.goto(`${base}/?server=127.0.0.1&username=adminer_demo&db=adminer_demo&dump=`);
    await page.waitForSelector(".at-export-form", { timeout: 30000 });
    await page.waitForFunction(
      () => {
        const spans = [...document.querySelectorAll('.at-export-form span[id^="Rows-"]')];
        return spans.length > 0 && spans.every((el) => /^\d+ rows?$/.test((el.textContent || "").trim()));
      },
      null,
      { timeout: 10000 },
    );
    if ((await page.locator("#content > h2").count()) !== 0) {
      errors.push(`${colorScheme}: export page still renders a duplicate heading`);
    }
    const exportCard = await formCardMetrics(page, ".at-export-form");
    if (
      !exportCard ||
      Math.abs(exportCard.width - exportCard.contentWidth) > 1 ||
      exportCard.border <= 0 ||
      exportCard.radius <= 0 ||
      exportCard.background === "rgba(0, 0, 0, 0)"
    ) {
      errors.push(`${colorScheme}: export page is not a full-width themed card: ${JSON.stringify(exportCard)}`);
    }
    const exportLayout = await page.locator(".at-export-form table.layout.at-export-layout").evaluate((el) => {
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      const form = el.closest("form")?.getBoundingClientRect();
      return {
        width: rect.width,
        formWidth: form?.width || 0,
        border: parseFloat(style.borderTopWidth) || 0,
        padding: parseFloat(style.paddingTop) || 0,
        background: style.backgroundColor,
      };
    });
    if (
      exportLayout.border !== 0 ||
      exportLayout.padding !== 0 ||
      exportLayout.background !== "rgba(0, 0, 0, 0)" ||
      exportLayout.width < exportLayout.formWidth - 44
    ) {
      errors.push(`${colorScheme}: export options table still renders as a nested card: ${JSON.stringify(exportLayout)}`);
    }
    const exportRadios = await page
      .locator('.at-export-form table.layout input[type="radio"]')
      .evaluateAll((els) =>
        els.map((el) => {
          const rect = el.getBoundingClientRect();
          return { width: rect.width, height: rect.height };
        }),
      );
    if (
      !exportRadios.length ||
      exportRadios.some(
        (box) => box.width > 18 || box.height > 18 || box.width < 13 || box.height < 13,
      )
    ) {
      errors.push(`${colorScheme}: export radio buttons are oversized: ${JSON.stringify(exportRadios)}`);
    }
    const exportList = await page.locator(".at-export-form .at-export-tables").evaluate((el) => {
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      const form = el.closest("form")?.getBoundingClientRect();
      const action = document.querySelector(".at-export-actions")?.getBoundingClientRect();
      return {
        width: rect.width,
        formWidth: form?.width || 0,
        border: parseFloat(style.borderTopWidth) || 0,
        background: style.backgroundColor,
        rows: el.querySelectorAll("tbody tr").length,
        bottom: rect.bottom,
        actionTop: action?.top || 0,
        rowTexts: [...el.querySelectorAll('span[id^="Rows-"]')].map((span) =>
          (span.textContent || "").trim(),
        ),
      };
    });
    if (
      exportList.border !== 0 ||
      exportList.background !== "rgba(0, 0, 0, 0)" ||
      exportList.width < exportList.formWidth - 44 ||
      exportList.rows < 1 ||
      exportList.actionTop <= exportList.bottom ||
      exportList.rowTexts.some((text) => !/^\d+ rows?$/.test(text) || text.includes("~"))
    ) {
      errors.push(`${colorScheme}: export table list is not unified: ${JSON.stringify(exportList)}`);
    }
    const exportActions = await actionRowMetrics(page, ".at-export-actions");
    if (
      !exportActions ||
      exportActions.justify !== "center" ||
      Math.abs(exportActions.groupMid - exportActions.formMid) > 2 ||
      !exportActions.isLast ||
      exportActions.rowHeight > 48
    ) {
      errors.push(`${colorScheme}: export action row is not bottom-centered: ${JSON.stringify(exportActions)}`);
    }
  } catch (error) {
    errors.push(`${colorScheme}: export theme test failed: ${error.message}`);
  }

  // Verify all remaining Adminer form views share the card, flat table,
  // collapsible section and centered bottom action treatment.
  try {
    const genericViews = [
      { name: "create view", path: `${databasePath}&view=`, editor: true },
      { name: "create procedure", path: `${databasePath}&procedure=`, editor: true, section: true },
      { name: "create function", path: `${databasePath}&function=`, editor: true, section: true },
      { name: "create event", path: `${databasePath}&event=`, editor: true },
      { name: "create trigger", path: `${databasePath}&trigger=orders`, editor: true },
      { name: "create foreign key", path: `${databasePath}&foreign=orders`, section: true },
      { name: "create check", path: `${databasePath}&check=orders`, editor: true },
      { name: "manage indexes", path: `${databasePath}&indexes=orders` },
      { name: "alter database", path: `${databasePath}&database=` },
      { name: "privileges", path: `${databasePath}&privileges=`, privileges: true },
      {
        name: "process list",
        path: "?server=127.0.0.1&username=adminer_demo&processlist=",
        processlist: true,
      },
    ];
    for (const view of genericViews) {
      await page.goto(`${base}/${view.path}`);
      await page.waitForSelector(".at-generic-form", { timeout: 30000 });
      await page.waitForTimeout(150);
      if ((await page.locator("#content > h2").count()) !== 0) {
        errors.push(`${colorScheme}: ${view.name} still renders a duplicate heading`);
      }
      const card = await formCardMetrics(page, ".at-generic-form");
      if (
        !card ||
        Math.abs(card.width - card.contentWidth) > 1 ||
        card.border <= 0 ||
        card.radius <= 0 ||
        card.background === "rgba(0, 0, 0, 0)"
      ) {
        errors.push(`${colorScheme}: ${view.name} is not a full-width themed card: ${JSON.stringify(card)}`);
      }
      const formTables = await page.locator(".at-generic-form").evaluate((form) => {
        const formRect = form.getBoundingClientRect();
        return [...form.querySelectorAll(":scope > .scrollable")].map((wrap) => {
          const style = getComputedStyle(wrap);
          const rect = wrap.getBoundingClientRect();
          const table = wrap.querySelector("table");
          return {
            width: rect.width,
            left: rect.left,
            right: rect.right,
            formWidth: formRect.width,
            formLeft: formRect.left,
            formRight: formRect.right,
            border: parseFloat(style.borderTopWidth) || 0,
            background: style.backgroundColor,
            tableWidth: table?.getBoundingClientRect().width || 0,
            rows: table?.querySelectorAll("tr").length || 0,
          };
        });
      });
      for (const table of formTables) {
        if (
          table.border !== 0 ||
          table.background !== "rgba(0, 0, 0, 0)" ||
          table.left < table.formLeft + 10 ||
          table.right > table.formRight - 10 ||
          table.width < table.formWidth - 44 ||
          table.rows < 1
        ) {
          errors.push(`${colorScheme}: ${view.name} table is not flat/contained: ${JSON.stringify(table)}`);
        }
      }
      if (view.editor) {
        const editor = await page.locator(".at-generic-form .at-code-row pre.sqlarea").evaluate((el) => {
          const rect = el.getBoundingClientRect();
          const form = el.closest("form")?.getBoundingClientRect();
          return {
            width: rect.width,
            height: rect.height,
            left: rect.left,
            right: rect.right,
            formLeft: form?.left || 0,
            formRight: form?.right || 0,
            formWidth: form?.width || 0,
          };
        });
        if (
          editor.width < editor.formWidth - 44 ||
          editor.left < editor.formLeft + 10 ||
          editor.right > editor.formRight - 10 ||
          editor.height < 200
        ) {
          errors.push(`${colorScheme}: ${view.name} SQL editor is misaligned: ${JSON.stringify(editor)}`);
        }
      }
      if (view.processlist) {
        if (await page.locator(".at-generic-actions").isVisible()) {
          errors.push(`${colorScheme}: ${view.name} Kill action row is still visible`);
        }
        if ((await page.locator(".at-generic-form .at-form-note").count()) !== 1) {
          errors.push(`${colorScheme}: ${view.name} summary note is missing`);
        }
      } else {
        const actions = await actionRowMetrics(page, ".at-generic-actions");
        if (
          !actions ||
          actions.justify !== "center" ||
          Math.abs(actions.groupMid - actions.formMid) > 2 ||
          !actions.isLast ||
          actions.rowHeight > 48
        ) {
          errors.push(`${colorScheme}: ${view.name} actions are not bottom-centered: ${JSON.stringify(actions)}`);
        }
      }
      if (view.section) {
        const section = page.locator(".at-generic-form > fieldset.at-form-section").first();
        if ((await section.count()) !== 1) {
          errors.push(`${colorScheme}: ${view.name} Options section is missing`);
        } else {
          const sectionStyle = await section.evaluate((el) => {
            const style = getComputedStyle(el);
            const rect = el.getBoundingClientRect();
            const form = el.closest("form")?.getBoundingClientRect();
            return {
              width: rect.width,
              formWidth: form?.width || 0,
              border: parseFloat(style.borderTopWidth) || 0,
              radius: parseFloat(style.borderTopLeftRadius) || 0,
              background: style.backgroundColor,
            };
          });
          if (
            sectionStyle.border <= 0 ||
            sectionStyle.radius <= 0 ||
            sectionStyle.background === "rgba(0, 0, 0, 0)" ||
            sectionStyle.width < sectionStyle.formWidth - 44
          ) {
            errors.push(`${colorScheme}: ${view.name} Options section is not styled: ${JSON.stringify(sectionStyle)}`);
          }
          const sectionContent = section.locator(":scope > div");
          if (await sectionContent.isVisible()) {
            errors.push(`${colorScheme}: ${view.name} Options starts expanded`);
          }
          await section.locator("legend a").click();
          await page.waitForTimeout(100);
          if (!(await sectionContent.isVisible())) {
            errors.push(`${colorScheme}: ${view.name} Options section did not expand`);
          }
          const openActions = await actionRowMetrics(page, ".at-generic-actions");
          if (
            !openActions ||
            Math.abs(openActions.groupMid - openActions.formMid) > 2 ||
            !openActions.isLast
          ) {
            errors.push(`${colorScheme}: ${view.name} actions moved off bottom center with Options open`);
          }
          await section.locator("legend a").click();
          await page.waitForTimeout(100);
          if (await sectionContent.isVisible()) {
            errors.push(`${colorScheme}: ${view.name} Options section did not collapse`);
          }
        }
      }
      if (view.privileges) {
        if ((await page.locator(".at-privileges-form table tbody tr").count()) < 1) {
          errors.push(`${colorScheme}: privileges page is blank`);
        }
        if (
          (await page.locator("#content p.links a[href*='user=']").count()) !== 1 ||
          !(await page.locator("#content p.links a[href*='user=']").isVisible())
        ) {
          errors.push(`${colorScheme}: privileges Create user action is hidden`);
        }
        if (!(await page.locator(".at-privileges-form input[name='user']").isVisible())) {
          errors.push(`${colorScheme}: privileges add-user row is missing`);
        }
      }
    }
  } catch (error) {
    errors.push(`${colorScheme}: remaining views theme test failed: ${error.message}`);
  }

  // Verify server variable/status tables and the database schema workspace.
  try {
    for (const view of [
      {
        name: "variables",
        path: "?server=127.0.0.1&username=adminer_demo&variables=",
        minRows: 100,
      },
      {
        name: "status",
        path: "?server=127.0.0.1&username=adminer_demo&status=",
        minRows: 100,
      },
    ]) {
      await page.goto(`${base}/${view.path}`);
      await page.waitForSelector(".at-generic-table-wrap", { timeout: 30000 });
      await page.waitForTimeout(150);
      if ((await page.locator("#content > h2").count()) !== 0) {
        errors.push(`${colorScheme}: ${view.name} still renders a duplicate heading`);
      }
      const metrics = await page.locator("#content > .at-generic-table-wrap").evaluate((wrap) => {
        const style = getComputedStyle(wrap);
        const rect = wrap.getBoundingClientRect();
        const table = wrap.querySelector(":scope > table");
        const tableRect = table?.getBoundingClientRect();
        return {
          width: rect.width,
          tableWidth: tableRect?.width || 0,
          border: parseFloat(style.borderTopWidth) || 0,
          radius: parseFloat(style.borderTopLeftRadius) || 0,
          background: style.backgroundColor,
          rows: table?.querySelectorAll("tbody tr").length || 0,
          overflow: wrap.scrollWidth - wrap.clientWidth,
          docWidth: document.documentElement.scrollWidth,
          viewport: window.innerWidth,
        };
      });
      if (
        metrics.border <= 0 ||
        metrics.radius <= 0 ||
        metrics.background === "rgba(0, 0, 0, 0)" ||
        metrics.rows < view.minRows ||
        metrics.tableWidth > metrics.width + 1 ||
        metrics.tableWidth < metrics.width - 10 ||
        metrics.overflow > 1 ||
        metrics.docWidth > metrics.viewport + 1
      ) {
        errors.push(`${colorScheme}: ${view.name} table is not contained/styled: ${JSON.stringify(metrics)}`);
      }
    }

    await page.goto(`${base}/${databasePath}&schema=`);
    await page.waitForSelector(".at-schema-workspace", { timeout: 30000 });
    await page.waitForTimeout(200);
    if ((await page.locator("#content > h2").count()) !== 0) {
      errors.push(`${colorScheme}: schema page still renders a duplicate heading`);
    }
    const schemaMetrics = await page.evaluate(() => {
      const wrap = document.querySelector(".at-schema-workspace");
      const style = getComputedStyle(wrap);
      const rect = wrap.getBoundingClientRect();
      const content = document.querySelector("#content")?.getBoundingClientRect();
      const schema = wrap.querySelector("#schema");
      const links = wrap.querySelector(":scope > p.links");
      const boxes = [...wrap.querySelectorAll("#schema .table")].map((el) => el.getBoundingClientRect());
      const linksRect = links?.getBoundingClientRect();
      return {
        width: rect.width,
        contentWidth: content?.width || 0,
        border: parseFloat(style.borderTopWidth) || 0,
        radius: parseFloat(style.borderTopLeftRadius) || 0,
        background: style.backgroundColor,
        hasSchema: Boolean(schema),
        hasLinks: Boolean(links && links.parentElement === wrap),
        boxCount: boxes.length,
        boxesBottom: boxes.length ? Math.max(...boxes.map((box) => box.bottom)) : 0,
        linksTop: linksRect?.top || 0,
        linksJustify: links ? getComputedStyle(links).justifyContent : "",
      };
    });
    if (
      schemaMetrics.border <= 0 ||
      schemaMetrics.radius <= 0 ||
      schemaMetrics.background === "rgba(0, 0, 0, 0)" ||
      Math.abs(schemaMetrics.width - schemaMetrics.contentWidth) > 1 ||
      !schemaMetrics.hasSchema ||
      !schemaMetrics.hasLinks ||
      schemaMetrics.boxCount < 1 ||
      schemaMetrics.boxesBottom > schemaMetrics.linksTop + 1 ||
      schemaMetrics.linksJustify !== "center"
    ) {
      errors.push(`${colorScheme}: schema workspace is not styled/positioned: ${JSON.stringify(schemaMetrics)}`);
    }
  } catch (error) {
    errors.push(`${colorScheme}: server table and schema theme test failed: ${error.message}`);
  }

  // Verify the new full-width forms fit the mobile viewport without overflow.
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const view of [
      { name: "SQL command", path: `${databasePath}&sql=`, wait: ".at-sql-form" },
      { name: "export", path: `${databasePath}&dump=`, wait: ".at-export-form" },
      { name: "procedure", path: `${databasePath}&procedure=`, wait: ".at-generic-form" },
      { name: "privileges", path: `${databasePath}&privileges=`, wait: ".at-privileges-form" },
      { name: "schema", path: `${databasePath}&schema=`, wait: ".at-schema-workspace" },
    ]) {
      await page.goto(`${base}/${view.path}`);
      await page.waitForSelector(view.wait, { timeout: 30000 });
      await page.waitForTimeout(120);
      const metrics = await page.evaluate((selector) => {
        const el = document.querySelector(selector);
        const rect = el?.getBoundingClientRect();
        return {
          docWidth: document.documentElement.scrollWidth,
          bodyWidth: document.body.scrollWidth,
          viewport: window.innerWidth,
          left: rect?.left || 0,
          right: rect?.right || 0,
        };
      }, view.wait);
      if (
        metrics.docWidth > metrics.viewport + 1 ||
        metrics.bodyWidth > metrics.viewport + 1 ||
        metrics.left < -1 ||
        metrics.right > metrics.viewport + 1
      ) {
        errors.push(`${colorScheme}: ${view.name} does not fit the mobile viewport: ${JSON.stringify(metrics)}`);
      }
    }
    await page.setViewportSize(viewport);
  } catch (error) {
    errors.push(`${colorScheme}: new views mobile test failed: ${error.message}`);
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
