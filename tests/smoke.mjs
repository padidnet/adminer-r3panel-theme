import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { startTestServer } from "./server.mjs";

const root = new URL("..", import.meta.url).pathname;
const executablePath = process.env.CHROMIUM_PATH || (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);
const browser = await chromium.launch({ executablePath });
const server = await startTestServer({ root });
const base = server.url;
const failures = [];

function watch(page, label) {
  const errors = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`${label} console: ${message.text().slice(0, 400)}`);
  });
  page.on("pageerror", (error) => errors.push(`${label} pageerror: ${error.message.slice(0, 400)}`));
  return errors;
}
async function step(name, fn) {
  try {
    await fn();
    console.log(`ok - ${name}`);
  } catch (error) {
    failures.push({ name, error });
    console.error(`not ok - ${name}\n${error?.stack || error}`);
  }
}
const clipboard = (page) => page.evaluate(() => navigator.clipboard.readText());

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: "light" });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const page = await context.newPage();
  const errors = watch(page, "desktop");

  await step("desktop: initial load, live region and no console errors", async () => {
    await page.goto(`${base}/`, { waitUntil: "domcontentloaded", timeout: 120000 });
    await page.waitForURL(/\/app\/index\.php/, { timeout: 120000 });
    await page.waitForSelector("#at-adminer-root", { timeout: 30000 });
    await page.waitForTimeout(400);
    assert.equal(await page.locator("#at-live-region").count(), 1);
    assert.equal(await page.locator("#at-live-region").getAttribute("aria-live"), "polite");
    assert.deepEqual(errors, []);
  });

  await step("data page: value rendering, linkification, JSON/long-text/clipboard", async () => {
    await page.goto(`${base}/app/index.php?sqlite=&username=demo&db=demo.sqlite&select=customers`, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await page.waitForSelector("#table.at-data-grid", { timeout: 60000 });
    await page.waitForTimeout(300);
    const counts = await page.evaluate(() => ({
      rows: document.querySelectorAll("#table.at-data-grid tbody tr").length,
      nulls: document.querySelectorAll(".at-value-null").length,
      empty: document.querySelectorAll(".at-value-empty").length,
      bools: document.querySelectorAll(".at-bool-pill").length,
      status: document.querySelectorAll(".at-status-badge").length,
      blobs: document.querySelectorAll(".at-value-blob").length,
      jsons: document.querySelectorAll(".at-value-json").length,
      longs: document.querySelectorAll(".at-value-long").length,
      copyCells: document.querySelectorAll(".at-copy-cell").length,
      rowCopy: document.querySelectorAll(".at-copy-row").length,
      externalLinks: document.querySelectorAll('td.at-data-cell a[href^="mailto:"], td.at-data-cell a[href^="http"], td.at-data-cell a[href^="//"]').length,
      toolbar: document.querySelectorAll(".at-data-toolbar").length,
      resizers: document.querySelectorAll(".at-col-resizer").length,
    }));
    assert.equal(counts.rows, 10);
    assert(counts.nulls >= 6 && counts.empty >= 2 && counts.bools >= 8 && counts.status >= 8);
    assert(counts.blobs >= 3 && counts.jsons >= 6 && counts.longs >= 2);
    assert.equal(counts.copyCells, counts.rows * 11);
    assert.equal(counts.rowCopy, counts.rows);
    assert.equal(counts.externalLinks, 0);
    assert.equal(counts.toolbar, 1);
    assert(counts.resizers >= 10);
    const blobText = await page.locator(".at-value-blob").first().innerText();
    assert.match(blobText, /\d+(\.\d+)? (B|KiB)/);

    const jsonCell = page.locator(".at-value-json").first();
    await jsonCell.locator(".at-json-toggle").click();
    assert.equal(await jsonCell.evaluate((el) => el.classList.contains("at-json-expanded")), true);
    assert.equal(await jsonCell.locator(".at-json-pretty").isVisible(), true);
    assert.match(await jsonCell.locator(".at-json-pretty").innerText(), /\n\s+/);
    await jsonCell.locator(".at-json-toggle").click();
    assert.equal(await jsonCell.evaluate((el) => el.classList.contains("at-json-expanded")), false);

    const longCell = page.locator(".at-value-long:not(.at-value-truncated)").first();
    await longCell.locator(".at-text-toggle").click();
    assert.equal(await longCell.evaluate((el) => el.classList.contains("at-text-expanded")), true);

    const truncated = page.locator(".at-value-truncated").first();
    await truncated.locator(".at-text-toggle").click();
    await page.waitForFunction(() => !document.querySelector(".at-value-truncated"), null, { timeout: 15000 });
    assert.match(await page.locator("body").innerText(), /email only during August/);

    const firstRow = page.locator("#table.at-data-grid tbody tr").first();
    const nameCell = firstRow.locator("td.at-data-cell").nth(1);
    assert.equal(await nameCell.evaluate((el) => el.textContent.trim()), "Amina Rahimi");
    await nameCell.hover();
    await nameCell.locator(".at-copy-cell").click();
    await page.waitForTimeout(120);
    assert.equal(await clipboard(page), "Amina Rahimi");
    assert.match(await page.locator("#at-live-region").innerText(), /Copied/i);

    await firstRow.locator(".at-copy-row").click();
    await page.waitForTimeout(120);
    const rowText = await clipboard(page);
    assert.match(rowText, /^1\tAmina Rahimi\tamina\.rahimi@example\.com\t/);

    await firstRow.locator('input[name="check[]"]').check();
    await page.locator("#table.at-data-grid tbody tr").nth(1).locator('input[name="check[]"]').check();
    assert.equal(await page.locator(".at-copy-selected").isDisabled(), false);
    await page.locator(".at-copy-selected").click();
    await page.waitForTimeout(120);
    const lines = (await clipboard(page)).split("\n");
    assert.equal(lines.length, 3);
    assert.match(lines[0], /^id\tname\temail\t/);
    assert.match(lines[1], /^1\tAmina Rahimi\t/);
    assert.match(lines[2], /^2\tLuca Bianchi\t/);
  });

  await step("data grid: column visibility, resize and sticky cells", async () => {
    await page.locator(".at-columns-menu summary").click();
    const emailCheck = page.locator(".at-columns-panel label").filter({ hasText: "Email" }).locator("input");
    await emailCheck.uncheck();
    assert.equal(
      await page.locator("#table.at-data-grid thead th").filter({ hasText: "Email" }).evaluate((el) => el.classList.contains("at-col-hidden")),
      true,
    );
    assert.equal(
      await page.locator('#table.at-data-grid tbody td[id*="[email]"]').first().evaluate((el) => el.classList.contains("at-col-hidden")),
      true,
    );
    await emailCheck.check();
    assert.equal(
      await page.locator('#table.at-data-grid tbody td[id*="[email]"]').first().evaluate((el) => el.classList.contains("at-col-hidden")),
      false,
    );
    await page.locator(".at-columns-menu summary").click();

    const nameHeader = page.locator("#table.at-data-grid thead th").filter({ hasText: "Name" }).first();
    const before = await nameHeader.evaluate((el) => el.getBoundingClientRect().width);
    await nameHeader.locator(".at-col-resizer").focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    const after = await nameHeader.evaluate((el) => el.getBoundingClientRect().width);
    assert(after > before + 10, `resize expected > ${before + 10}, got ${after}`);
    assert.equal(await page.locator("#table.at-data-grid").evaluate((el) => el.style.tableLayout), "fixed");
    assert.deepEqual(
      await page.evaluate(() => ({
        head: getComputedStyle(document.querySelector("#table.at-data-grid thead th")).position,
        first: getComputedStyle(document.querySelector("#table.at-data-grid tbody td.at-sticky-first")).position,
        check: getComputedStyle(document.querySelector("#table.at-data-grid tbody td.at-check-cell")).position,
      })),
      { head: "sticky", first: "sticky", check: "sticky" },
    );
  });

  await step("mobile: no overflow, sticky scroll, tap-to-edit vs selection, controls fit", async () => {
    const mobileContext = await browser.newContext({
      viewport: { width: 375, height: 812 },
      colorScheme: "light",
      hasTouch: true,
      isMobile: true,
    });
    const mobile = await mobileContext.newPage();
    const mobileErrors = watch(mobile, "mobile");
    await mobile.goto(`${base}/`, { waitUntil: "domcontentloaded", timeout: 120000 });
    await mobile.waitForURL(/\/app\/index\.php/, { timeout: 120000 });
    await mobile.waitForTimeout(300);
    await mobile.goto(`${base}/app/index.php?sqlite=&username=demo&db=demo.sqlite&select=customers`, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await mobile.waitForSelector("#table.at-data-grid", { timeout: 60000 });
    await mobile.waitForTimeout(350);
    const layout = await mobile.evaluate(() => ({
      bodyScroll: document.body.scrollWidth,
      innerWidth: window.innerWidth,
      toggle: Boolean(document.querySelector(".at-sidebar-toggle")),
      toolbar: (() => {
        const el = document.querySelector(".at-data-toolbar");
        return el ? el.scrollWidth <= el.clientWidth + 1 : false;
      })(),
      scrollWrap: (() => {
        const el = document.querySelector(".at-data-grid-wrap");
        return el ? el.scrollWidth > el.clientWidth : false;
      })(),
    }));
    assert(layout.bodyScroll <= layout.innerWidth + 1, `mobile body overflows: ${layout.bodyScroll} > ${layout.innerWidth}`);
    assert.equal(layout.toggle, true);
    assert.equal(layout.toolbar, true);
    assert.equal(layout.scrollWrap, true);
    await mobile.evaluate(() => {
      const wrap = document.querySelector(".at-data-grid-wrap");
      if (wrap) wrap.scrollLeft = 240;
    });
    await mobile.waitForTimeout(100);
    const sticky = await mobile.evaluate(() => {
      const wrap = document.querySelector(".at-data-grid-wrap").getBoundingClientRect();
      const check = document.querySelector("#table.at-data-grid tbody td.at-check-cell").getBoundingClientRect();
      const first = document.querySelector("#table.at-data-grid tbody td.at-sticky-first").getBoundingClientRect();
      return { expected: wrap.left + check.width, actual: first.left };
    });
    assert(Math.abs(sticky.actual - sticky.expected) <= 3, `sticky first column shifted: ${sticky.actual} vs ${sticky.expected}`);
    await mobile.locator(".at-sidebar-toggle").tap();
    await mobile.waitForTimeout(250);
    assert.equal(await mobile.evaluate(() => document.body.classList.contains("at-sidebar-open")), true);
    await mobile.locator(".at-sidebar-backdrop").tap({ position: { x: 350, y: 700 } });
    await mobile.waitForTimeout(200);

    const nameCell = mobile.locator("#table.at-data-grid tbody tr").first().locator("td.at-data-cell").nth(1);
    await nameCell.tap();
    await mobile.waitForSelector(".at-inline-editing input, .at-inline-editing textarea", { timeout: 5000 });
    await mobile.keyboard.press("Escape");
    const emailCell = mobile.locator("#table.at-data-grid tbody tr").first().locator("td.at-data-cell").nth(2);
    await emailCell.evaluate((el) => {
      el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: 100, clientY: 100, pointerType: "touch", pointerId: 1 }));
      el.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: 160, clientY: 100, pointerType: "touch", pointerId: 1 }));
      el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: 160, clientY: 100 }));
    });
    await mobile.waitForTimeout(150);
    assert.equal(await emailCell.evaluate((el) => el.classList.contains("at-inline-editing")), false);

    await mobile.goto(`${base}/app/index.php?sqlite=&username=demo&db=demo.sqlite&select=orders`, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await mobile.waitForSelector("#table.at-data-grid", { timeout: 60000 });
    await mobile.waitForTimeout(250);
    assert.equal(await mobile.locator(".at-data-pagination").isVisible(), true);
    const paginationFits = await mobile.evaluate(() => {
      const controls = document.querySelector(".at-pagination-controls");
      return controls ? controls.scrollWidth <= controls.clientWidth + 1 : false;
    });
    assert.equal(paginationFits, true);
    assert.equal(await mobile.evaluate(() => document.body.scrollWidth <= window.innerWidth + 1), true);
    assert.deepEqual(mobileErrors, []);
    await mobileContext.close();
  });

  await step("orders: FK link navigation, status badges, pagination and jump", async () => {
    await page.goto(`${base}/app/index.php?sqlite=&username=demo&db=demo.sqlite&select=orders`, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await page.waitForSelector("#table.at-data-grid", { timeout: 60000 });
    await page.waitForTimeout(300);
    assert((await page.locator(".at-status-badge").count()) >= 25);
    const fkLink = page
      .locator('#table.at-data-grid tbody tr:visible td.at-data-cell a[href*="select=customers"]')
      .first();
    assert.equal(await fkLink.count(), 1);
    await fkLink.click();
    await page.waitForFunction(() => location.search.includes("select=customers"), null, { timeout: 10000 });
    await page.waitForSelector("#table.at-data-grid", { timeout: 30000 });
    await page.waitForTimeout(150);
    assert.match(await page.locator("#at-live-region").innerText(), /Page loaded/i);

    await page.goto(`${base}/app/index.php?sqlite=&username=demo&db=demo.sqlite&select=orders`, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await page.waitForSelector("#table.at-data-grid", { timeout: 60000 });
    await page.waitForTimeout(250);
    assert.equal(await page.locator(".at-data-pagination").isVisible(), true);
    assert.equal(await page.locator("#table.at-data-grid tbody tr:visible").count(), 25);
    await page.locator(".at-page-size select").selectOption("10");
    await page.waitForTimeout(150);
    assert.equal(await page.locator("#table.at-data-grid tbody tr:visible").count(), 10);
    await page.locator(".at-page-jump input").fill("2");
    await page.locator(".at-page-jump button").click();
    await page.waitForTimeout(300);
    assert.match(await page.locator(".at-pagination-info").innerText(), /Showing 11–20 of 36 rows/);
    assert.equal(await page.locator("#table.at-data-grid tbody tr:visible").count(), 10);
  });

  await step("filter, inline edit save, export and SQL/theme switching", async () => {
    await page.goto(`${base}/app/index.php?sqlite=&username=demo&db=demo.sqlite&select=customers`, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await page.waitForSelector("#table.at-data-grid", { timeout: 60000 });
    await page.waitForTimeout(250);
    await page.locator(".at-table-search-toggle").first().click();
    const filter = page.locator('.at-data-filter-form input[name="where[0][val]"]').first();
    await filter.fill("Amina");
    await filter.press("Enter");
    await page.waitForFunction(() => location.search.includes("where"), null, { timeout: 10000 });
    await page.waitForSelector("#table.at-data-grid", { timeout: 30000 });
    await page.waitForTimeout(200);
    assert.equal(await page.locator("#table.at-data-grid tbody tr:visible").count(), 1);
    assert.match(await page.locator("body").innerText(), /Amina Rahimi/);

    const nameCell = page
      .locator("#table.at-data-grid tbody tr:visible")
      .first()
      .locator("td.at-data-cell")
      .nth(1);
    await nameCell.click();
    await page.waitForSelector(".at-inline-editing input, .at-inline-editing textarea", { timeout: 5000 });
    const editor = nameCell.locator("input, textarea");
    assert.equal(await editor.inputValue(), "Amina Rahimi");
    await editor.fill("Amina Rahimi Edited");
    await nameCell.locator(".at-inline-save").click();
    await page.waitForFunction(() => document.body.innerText.includes("Amina Rahimi Edited"), null, { timeout: 15000 });
    await page.waitForSelector("#table.at-data-grid", { timeout: 30000 });

    await page.goto(`${base}/app/index.php?sqlite=&username=demo&db=demo.sqlite&dump=customers`, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await page.waitForSelector(".at-export-form", { timeout: 60000 });
    assert((await page.locator(".at-export-form select, .at-export-form input").count()) > 2);

    await page.goto(`${base}/app/index.php?sqlite=&username=demo&db=demo.sqlite&sql=`, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await page.waitForSelector(".at-sql-form", { timeout: 60000 });
    await page.waitForTimeout(250);
    assert((await page.locator(".jush").count()) >= 1);
    const lightSyntax = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue("--syntax-text").trim(),
    );
    assert.notEqual(lightSyntax, "");
    await page.locator(".user-menu-trigger").click();
    const langButton = page.locator(".at-lang-picker .at-dropdown-button");
    await langButton.click();
    assert.equal(await langButton.getAttribute("aria-expanded"), "true");
    const optionCount = await page.locator('.at-lang-picker [role="option"]').count();
    assert(optionCount > 1);
    const initialActive = await langButton.getAttribute("aria-activedescendant");
    assert(initialActive);
    assert.equal(await page.locator(`#${initialActive}`).count(), 1);
    await langButton.press("ArrowDown");
    assert.notEqual(await langButton.getAttribute("aria-activedescendant"), initialActive);
    await langButton.press("End");
    const lastActive = await langButton.getAttribute("aria-activedescendant");
    assert(lastActive.endsWith(`-option-${optionCount - 1}`));
    await langButton.press("Home");
    assert((await langButton.getAttribute("aria-activedescendant")).endsWith("-option-0"));
    await langButton.press("Escape");
    assert.equal(await langButton.getAttribute("aria-expanded"), "false");
    assert.equal(await langButton.evaluate((el) => document.activeElement === el), true);
    await page.locator(".at-theme-option").filter({ hasText: "Dark" }).click();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "dark");
    const darkSyntax = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue("--syntax-text").trim(),
    );
    assert.notEqual(darkSyntax, lightSyntax);
    assert.equal(await page.evaluate(() => localStorage.getItem("adminerThemeMode")), "dark");
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector(".at-sql-form", { timeout: 60000 });
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "dark");
    assert.equal(
      await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--syntax-text").trim()),
      darkSyntax,
    );
    await page.locator(".user-menu-trigger").click();
    await page.locator(".at-theme-option").filter({ hasText: "Light" }).click();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "light");
    assert.equal(
      await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--syntax-text").trim()),
      lightSyntax,
    );
  });

  await step("desktop: no console or page errors", async () => {
    assert.deepEqual(errors, []);
  });
  await context.close();

  await step("login fixture: password toggle, caps lock, labels/errors, config options", async () => {
    const loginContext = await browser.newContext({ viewport: { width: 1024, height: 800 } });
    const login = await loginContext.newPage();
    const loginErrors = watch(login, "login");
    await login.goto(`${base}/__fixture/login.html`, { waitUntil: "domcontentloaded" });
    await login.waitForSelector(".at-login-panel");
    const info = await login.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      density: document.documentElement.dataset.density,
      hidden: document.documentElement.dataset.atHiddenSections,
      primary: getComputedStyle(document.documentElement).getPropertyValue("--primary").trim(),
      rowPad: getComputedStyle(document.documentElement).getPropertyValue("--at-row-padding-y").trim(),
      errorRole: document.querySelector(".error")?.getAttribute("role"),
      describedBy: document.querySelector('input[name="auth[username]"]')?.getAttribute("aria-describedby"),
      passwordType: document.querySelector('input[name="auth[password]"]')?.type,
      toggle: document.querySelector(".at-password-toggle")?.textContent,
      capsHidden: document.querySelector(".at-capslock-hint")?.hidden,
    }));
    assert.equal(info.theme, "dark");
    assert.equal(info.density, "compact");
    assert.equal(info.hidden, "server-links kill");
    assert.equal(info.primary, "#2255aa");
    assert.equal(info.rowPad, "12px");
    assert.equal(info.errorRole, "alert");
    assert.match(info.describedBy, /login-error/);
    assert.equal(info.passwordType, "password");
    assert.equal(info.toggle, "Show");
    assert.equal(info.capsHidden, true);
    await login.locator(".at-password-toggle").click();
    assert.equal(await login.locator('input[name="auth[password]"]').getAttribute("type"), "text");
    assert.equal(await login.locator(".at-password-toggle").getAttribute("aria-pressed"), "true");
    assert.equal(await login.locator(".at-password-toggle").textContent(), "Hide");
    await login.locator('input[name="auth[password]"]').focus();
    await login.evaluate(() => {
      const input = document.querySelector('input[name="auth[password]"]');
      const event = new KeyboardEvent("keydown", { key: "A", bubbles: true });
      Object.defineProperty(event, "getModifierState", { value: (key) => key === "CapsLock" });
      input.dispatchEvent(event);
    });
    assert.equal(await login.locator(".at-capslock-hint").evaluate((el) => el.hidden), false);
    assert.deepEqual(loginErrors, []);
    await loginContext.close();
  });

  await step("RTL and long translations fixture", async () => {
    const rtlContext = await browser.newContext({ viewport: { width: 1024, height: 800 } });
    const rtl = await rtlContext.newPage();
    const rtlErrors = watch(rtl, "rtl");
    await rtl.goto(`${base}/__fixture/rtl.html`, { waitUntil: "domcontentloaded" });
    await rtl.waitForSelector(".at-login-panel");
    const info = await rtl.evaluate(() => {
      const panel = document.querySelector(".at-login-panel")?.getBoundingClientRect();
      return {
        lang: document.documentElement.lang,
        dir: document.documentElement.dir,
        brandLabel: document.querySelector(".login-brand")?.getAttribute("aria-label"),
        title: document.querySelector(".login-brand h1")?.textContent,
        toggle: document.querySelector(".at-password-toggle")?.textContent,
        overflow: document.body.scrollWidth <= window.innerWidth + 1,
        panelInside: Boolean(panel && panel.left >= 0 && panel.right <= window.innerWidth + 1),
      };
    });
    assert.equal(info.lang, "ar");
    assert.equal(info.dir, "rtl");
    assert.equal(info.brandLabel, "سمة أداة إدارة قواعد البيانات طويلة الاسم");
    assert.equal(info.title, "لوحة إدارة قواعد البيانات المتقدمة");
    assert.equal(info.toggle, "إظهار كلمة المرور");
    assert.equal(info.overflow, true);
    assert.equal(info.panelInside, true);
    assert.deepEqual(rtlErrors, []);
    await rtlContext.close();
  });

  await step("config fixture: sidebar default, hidden sections, density and reduced motion CSS", async () => {
    const configContext = await browser.newContext({
      viewport: { width: 1024, height: 800 },
      reducedMotion: "reduce",
    });
    const configPage = await configContext.newPage();
    const configErrors = watch(configPage, "config");
    await configPage.goto(`${base}/__fixture/app.html`, { waitUntil: "domcontentloaded" });
    await configPage.waitForSelector("#at-adminer-root");
    await configPage.waitForTimeout(150);
    const info = await configPage.evaluate(() => ({
      sidebarCollapsed: document.body.classList.contains("at-sidebar-collapsed"),
      density: document.documentElement.dataset.density,
      theme: document.documentElement.dataset.theme,
      hidden: document.documentElement.dataset.atHiddenSections,
      primary: getComputedStyle(document.documentElement).getPropertyValue("--primary").trim(),
      reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
      hasReducedMotionRule: [...document.styleSheets].some((sheet) => {
        try {
          return [...sheet.cssRules].some((rule) => rule.media?.mediaText?.includes("prefers-reduced-motion"));
        } catch {
          return false;
        }
      }),
    }));
    assert.equal(info.sidebarCollapsed, true);
    assert.equal(info.density, "spacious");
    assert.equal(info.theme, "light");
    assert.equal(info.hidden, "server-links sql-history kill db-checkboxes drop-database");
    assert.equal(info.primary, "#123456");
    assert.equal(info.reducedMotion, true);
    assert.equal(info.hasReducedMotionRule, true);
    assert.deepEqual(configErrors, []);
    await configContext.close();
  });
} finally {
  await browser.close();
  await server.close();
}

if (failures.length) {
  console.error(`\n${failures.length} smoke test group(s) failed`);
  process.exit(1);
}
console.log("\nAll smoke tests passed");
