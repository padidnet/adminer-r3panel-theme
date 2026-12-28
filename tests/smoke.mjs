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
    const sharedBanner = page.locator("#browser-demo-banner");
    assert.equal(await sharedBanner.count(), 1);
    assert.equal(await sharedBanner.isVisible(), true);
    assert.equal(await sharedBanner.evaluate((el) => getComputedStyle(el).position), "fixed");
    assert.equal(await sharedBanner.locator("button, [role=button]").count(), 0);
    assert.match(await sharedBanner.innerText(), /Adminer r3panel theme demo/);
    assert.equal(await sharedBanner.innerText().then((text) => text.includes("Saved in this browser")), false);
    const sourceLink = sharedBanner.locator("a.bdb-source");
    assert.equal(await sourceLink.count(), 1);
    assert.equal(await sourceLink.innerText(), "Source Code");
    assert.equal(await sourceLink.getAttribute("href"), "https://github.com/padidnet/adminer-r3panel-theme");
    assert.equal(await sourceLink.getAttribute("target"), "_blank");
    assert.equal(await sourceLink.locator("svg").count(), 1);
    // Database table list shows visible action labels; Import/Export live in the fixed sidebar footer.
    const editAction = page.locator(".at-database-bulk-list .at-database-edit").first();
    assert.equal((await editAction.innerText()).trim(), "Edit");
    assert((await editAction.boundingBox()).width >= 60);
    assert.equal(await page.locator(".at-sidebar .at-new-button").count(), 0);
    assert.equal(await page.locator(".at-breadcrumb-actions .at-action-import").count(), 0);
    assert.equal(await page.locator(".at-breadcrumb-actions .at-action-export").count(), 0);
    const footerImport = page.locator(".at-sidebar-footer .at-action-import");
    const footerExport = page.locator(".at-sidebar-footer .at-action-export");
    assert.equal(await footerImport.count(), 1);
    assert.equal(await footerExport.count(), 1);
    assert.equal((await footerImport.innerText()).trim(), "Import");
    assert.equal((await footerExport.innerText()).trim(), "Export");
    assert.match(await footerImport.getAttribute("href"), /import=/);
    assert.match(await footerExport.getAttribute("href"), /dump=/);

    // Sidebar fills the available viewport height with a fixed header/footer and independently scrolling list.
    const heightAt = async (height) => {
      await page.setViewportSize({ width: 1280, height });
      await page.waitForTimeout(160);
      return page.evaluate(() => {
        const el = document.querySelector(".at-sidebar");
        const scroller = document.querySelector(".at-sidebar-scroll");
        const tools = document.querySelector(".at-sidebar-tools");
        const footer = document.querySelector(".at-sidebar-footer");
        const rect = el.getBoundingClientRect();
        return {
          height: Math.round(rect.height),
          overflowY: getComputedStyle(el).overflowY,
          scrollOverflowY: getComputedStyle(scroller).overflowY,
          scrollClientHeight: scroller.clientHeight,
          scrollHeight: scroller.scrollHeight,
          footerGap: Math.round(rect.bottom - footer.getBoundingClientRect().bottom),
          toolsTop: Math.round(tools.getBoundingClientRect().top),
          available:
            window.innerHeight -
            100 -
            (document.getElementById("browser-demo-banner")?.getBoundingClientRect().height || 0),
        };
      });
    };
    const tall = await heightAt(900);
    assert(Math.abs(tall.height - tall.available) <= 1, `sidebar should fill available height on tall screens: ${JSON.stringify(tall)}`);
    assert.equal(tall.overflowY, "hidden");
    assert(tall.footerGap >= 0 && tall.footerGap <= 2, `footer should sit at sidebar bottom: ${JSON.stringify(tall)}`);
    const near = await heightAt(500);
    assert(Math.abs(near.height - near.available) <= 1, `sidebar should fill available height on medium screens: ${JSON.stringify(near)}`);
    assert(near.footerGap >= 0 && near.footerGap <= 2, `footer should sit at sidebar bottom on medium screens: ${JSON.stringify(near)}`);
    const short = await heightAt(400);
    assert(Math.abs(short.height - short.available) <= 1, `sidebar should fill available height on short screens: ${JSON.stringify(short)}`);
    assert(short.scrollOverflowY === "auto" && short.scrollHeight > short.scrollClientHeight, `sidebar should scroll its list on short screens: ${JSON.stringify(short)}`);
    assert(short.footerGap >= 0 && short.footerGap <= 2, `footer should remain fixed at sidebar bottom: ${JSON.stringify(short)}`);
    const scrollFixed = await page.evaluate(() => {
      const scroller = document.querySelector(".at-sidebar-scroll");
      const toolsBefore = document.querySelector(".at-sidebar-tools").getBoundingClientRect();
      const footerBefore = document.querySelector(".at-sidebar-footer").getBoundingClientRect();
      scroller.scrollTop = 80;
      const toolsAfter = document.querySelector(".at-sidebar-tools").getBoundingClientRect();
      const footerAfter = document.querySelector(".at-sidebar-footer").getBoundingClientRect();
      return {
        scrollTop: scroller.scrollTop,
        toolDelta: Math.abs(toolsAfter.top - toolsBefore.top),
        footerDelta: Math.abs(footerAfter.bottom - footerBefore.bottom),
      };
    });
    assert(scrollFixed.scrollTop > 0, `sidebar list should scroll independently: ${JSON.stringify(scrollFixed)}`);
    assert(scrollFixed.toolDelta <= 1 && scrollFixed.footerDelta <= 1, `search header and footer should stay fixed while list scrolls: ${JSON.stringify(scrollFixed)}`);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.waitForTimeout(160);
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

  await step("keyboard grid, batch editing and accessible grid markup", async () => {
    await page.goto(`${base}/app/index.php?sqlite=&username=demo&db=demo.sqlite&select=products`, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await page.waitForSelector("#table.at-data-grid", { timeout: 60000 });
    await page.waitForTimeout(300);
    const a11y = await page.evaluate(() => {
      const table = document.querySelector("#table.at-data-grid");
      return {
        label: table?.getAttribute("aria-label"),
        caption: table?.querySelector("caption")?.textContent,
        scopes: table?.querySelectorAll('thead th[scope="col"]').length,
        rowCheckLabels: [...table.querySelectorAll('tbody input[name="check[]"]')].every((el) => Boolean(el.getAttribute("aria-label"))),
        tabStops: table.querySelectorAll('td.at-data-cell[tabindex="0"]').length,
        skip: Boolean(document.querySelector(".at-skip-link")),
      };
    });
    assert.match(a11y.label, /products data table/i);
    assert.equal(a11y.caption, a11y.label);
    assert(a11y.scopes >= 9);
    assert.equal(a11y.rowCheckLabels, true);
    assert.equal(a11y.tabStops, 1);
    assert.equal(a11y.skip, true);
    assert.equal(await page.locator(".at-sidebar .at-new-button").count(), 0);
    assert.equal(await page.locator(".at-breadcrumb-actions .at-action-import").count(), 0);
    assert.equal(await page.locator(".at-breadcrumb-actions .at-action-export").count(), 0);
    assert.equal((await page.locator(".at-sidebar-footer .at-action-import").innerText()).trim(), "Import");
    assert.equal((await page.locator(".at-sidebar-footer .at-action-export").innerText()).trim(), "Export");

    const firstRow = page.locator("#table.at-data-grid tbody tr").first();
    const nameCell = firstRow.locator("td.at-data-cell").nth(2);
    await nameCell.focus();
    assert.equal(await nameCell.evaluate((el) => document.activeElement === el), true);
    await page.keyboard.press("ArrowRight");
    const activeAfterRight = await page.evaluate(() => document.activeElement?.id || "");
    assert.match(activeAfterRight, /category|price/);
    await page.keyboard.press("Home");
    assert.match(await page.evaluate(() => document.activeElement?.id || ""), /\[id\]$/);
    await page.keyboard.press("Control+End");
    const corner = await page.evaluate(() => document.activeElement?.id || "");
    assert(corner.includes("created_at") || corner.includes("metadata") || corner.includes("description"));
    // Space toggles the row checkbox.
    const secondRow = page.locator("#table.at-data-grid tbody tr").nth(1);
    await secondRow.locator("td.at-data-cell").nth(1).focus();
    await page.keyboard.press("Space");
    assert.equal(await secondRow.locator('input[name="check[]"]').isChecked(), true);
    await page.keyboard.press("Space");
    assert.equal(await secondRow.locator('input[name="check[]"]').isChecked(), false);

    // F2 edits, Escape cancels without leaving pending changes.
    const editCell = firstRow.locator("td.at-data-cell").nth(1);
    await editCell.focus();
    await page.keyboard.press("F2");
    await page.waitForSelector(".at-inline-editing input, .at-inline-editing textarea");
    await page.keyboard.press("Escape");
    assert.equal(await editCell.evaluate((el) => el.classList.contains("at-inline-editing")), false);
    assert.equal(await page.locator(".at-batch-bar").isVisible(), false);

    // Edit two cells, discard, then edit again and save together.
    const stockCell = firstRow.locator("td.at-data-cell").nth(5);
    await stockCell.click();
    await page.waitForSelector(".at-inline-editing input, .at-inline-editing textarea");
    await stockCell.locator("input,textarea").fill("99");
    await stockCell.locator(".at-inline-save").click();
    const featuredCell = firstRow.locator("td.at-data-cell").nth(6);
    await featuredCell.click();
    await page.waitForSelector(".at-inline-editing input, .at-inline-editing textarea");
    await featuredCell.locator("input,textarea").fill("0");
    await featuredCell.locator(".at-inline-save").click();
    assert.equal(await page.locator(".at-pending-edit").count(), 2);
    assert.match(await page.locator(".at-batch-count").innerText(), /2 unsaved changes/);
    await page.locator(".at-batch-discard").click();
    assert.equal(await page.locator(".at-pending-edit").count(), 0);
    assert.equal(await page.locator(".at-batch-bar").isVisible(), false);
    assert.equal(await stockCell.innerText(), "42");

    await stockCell.click();
    await page.waitForSelector(".at-inline-editing input, .at-inline-editing textarea");
    await stockCell.locator("input,textarea").fill("99");
    await stockCell.locator(".at-inline-save").click();
    await featuredCell.click();
    await page.waitForSelector(".at-inline-editing input, .at-inline-editing textarea");
    await featuredCell.locator("input,textarea").fill("0");
    await featuredCell.locator(".at-inline-save").click();
    assert.equal(await page.locator(".at-pending-edit").count(), 2);
    await page.locator(".at-batch-save").click();
    await page.waitForFunction(
      () => !document.querySelector(".at-pending-edit") && document.body.innerText.includes("99"),
      null,
      { timeout: 15000 },
    );
    await page.waitForSelector("#table.at-data-grid", { timeout: 30000 });
    assert.match(await page.locator("body").innerText(), /99/);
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
    const mobileSidebar = await mobile.evaluate(() => {
      const sidebar = document.querySelector(".at-sidebar").getBoundingClientRect();
      const footer = document.querySelector(".at-sidebar-footer").getBoundingClientRect();
      const tools = document.querySelector(".at-sidebar-tools").getBoundingClientRect();
      return {
        sidebarTop: sidebar.top,
        sidebarBottom: sidebar.bottom,
        footerTop: footer.top,
        footerBottom: footer.bottom,
        footerGap: Math.round(sidebar.bottom - footer.bottom),
        viewportHeight: window.innerHeight,
        actions: [...document.querySelectorAll(".at-sidebar-footer a")].map((a) => a.textContent.trim()),
      };
    });
    assert.deepEqual(mobileSidebar.actions, ["Import", "Export"]);
    assert(mobileSidebar.footerGap >= 0 && mobileSidebar.footerGap <= 2, `mobile sidebar footer should be fixed at bottom: ${JSON.stringify(mobileSidebar)}`);
    assert(mobileSidebar.footerTop > mobileSidebar.sidebarTop && mobileSidebar.footerBottom <= mobileSidebar.viewportHeight, `mobile sidebar footer should stay visible: ${JSON.stringify(mobileSidebar)}`);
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
    for (const width of [320, 768]) {
      await mobile.setViewportSize({ width, height: 760 });
      await mobile.goto(`${base}/app/index.php?sqlite=&username=demo&db=demo.sqlite&select=orders`, {
        waitUntil: "domcontentloaded",
        timeout: 30000,
      });
      await mobile.waitForSelector("#table.at-data-grid", { timeout: 60000 });
      await mobile.waitForTimeout(200);
      const fits = await mobile.evaluate(() => document.body.scrollWidth <= window.innerWidth + 1);
      assert.equal(fits, true, `body overflow at ${width}px`);
      assert.equal(await mobile.locator(".at-sidebar-toggle").count(), 1);
    }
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

  await step("events stress table: 240 rows and cross-page jump", async () => {
    await page.goto(`${base}/app/index.php?sqlite=&username=demo&db=demo.sqlite&select=events`, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await page.waitForSelector("#table.at-data-grid", { timeout: 60000 });
    await page.waitForTimeout(300);
    assert.match(await page.locator(".at-pagination-info").innerText(), /of 240 rows/);
    assert.equal(await page.locator(".at-data-pagination").isVisible(), true);
    await page.locator(".at-page-jump input").fill("3");
    await page.locator(".at-page-jump button").click();
    await page.waitForFunction(
      () => document.querySelector(".at-pagination-info")?.textContent?.includes("Showing 51–75 of 240 rows"),
      null,
      { timeout: 15000 },
    );
    assert.equal(await page.locator("#table.at-data-grid tbody tr:visible").count(), 25);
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
    assert.equal(await page.locator(".at-batch-bar").isVisible(), true);
    assert.match(await page.locator(".at-batch-count").innerText(), /1 unsaved change/);
    await page.locator(".at-batch-save").click();
    await page.waitForFunction(
      () =>
        !document.querySelector(".at-pending-edit") &&
        document.body.innerText.includes("Amina Rahimi Edited"),
      null,
      { timeout: 15000 },
    );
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
    const userTrigger = page.locator(".user-menu-trigger");
    await userTrigger.focus();
    await page.keyboard.press("ArrowDown");
    await page.waitForSelector(".user-menu-panel");
    await page.waitForFunction(
      () => Boolean(document.activeElement?.closest(".user-menu-panel")),
      null,
      { timeout: 5000 },
    );
    await page.keyboard.press("Escape");
    assert.equal(await page.locator(".user-menu-panel").count(), 0);
    assert.equal(await userTrigger.evaluate((el) => document.activeElement === el), true);
    await userTrigger.click();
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
    // The SQLite edit made above must survive a reload via IndexedDB.
    await page.goto(`${base}/app/index.php?sqlite=&username=demo&db=demo.sqlite&select=customers`, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await page.waitForSelector("#table.at-data-grid", { timeout: 60000 });
    assert.match(await page.locator("body").innerText(), /Amina Rahimi Edited/);
    assert.equal(await page.locator("#browser-demo-banner").isVisible(), true);
  });

  await step("demo config overrides: default page size, persistence and copy column", async () => {
    const page2 = await context.newPage();
    const configErrors = watch(page2, "config-demo");
    await page2.addInitScript(() => {
      window.AdminerThemeConfig = {
        defaultPageSize: 10,
        persistPageSize: true,
        showCopyColumn: false,
      };
    });
    await page2.goto(`${base}/`, { waitUntil: "domcontentloaded", timeout: 120000 });
    await page2.waitForURL(/\/app\/index\.php/, { timeout: 120000 });
    await page2.waitForTimeout(200);
    await page2.goto(`${base}/app/index.php?sqlite=&username=demo&db=demo.sqlite&select=orders`, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await page2.waitForSelector("#table.at-data-grid", { timeout: 60000 });
    await page2.waitForTimeout(250);
    assert.equal(await page2.locator(".at-copy-row").count(), 0);
    assert.equal(await page2.locator(".at-row-actions-head").count(), 0);
    assert.equal(await page2.locator(".at-page-size select").inputValue(), "10");
    assert.equal(await page2.locator("#table.at-data-grid tbody tr:visible").count(), 10);
    await page2.locator(".at-page-size select").selectOption("50");
    await page2.waitForTimeout(150);
    assert.equal(await page2.evaluate(() => localStorage.getItem("adminerThemePageSize")), "50");
    await page2.reload({ waitUntil: "domcontentloaded" });
    await page2.waitForSelector("#table.at-data-grid", { timeout: 60000 });
    assert.equal(await page2.locator(".at-page-size select").inputValue(), "50");
    assert.deepEqual(configErrors, []);
    await page2.close();
  });

  await step("desktop: no console or page errors", async () => {
    assert.deepEqual(errors, []);
  });

  await step("RTL data grid: sticky columns, toolbar and no overflow", async () => {
    const rtlPage = await context.newPage();
    const rtlErrors = watch(rtlPage, "rtl-grid");
    await rtlPage.setViewportSize({ width: 1024, height: 800 });
    await rtlPage.goto(`${base}/app/index.php?sqlite=&username=demo&db=demo.sqlite&select=orders`, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await rtlPage.waitForSelector("#table.at-data-grid", { timeout: 60000 });
    await rtlPage.waitForTimeout(300);
    await rtlPage.evaluate(() => {
      document.documentElement.dir = "rtl";
      document.documentElement.lang = "ar";
      const wrap = document.querySelector(".at-data-grid-wrap");
      if (wrap) wrap.scrollLeft = -260;
    });
    await rtlPage.waitForTimeout(150);
    const rtl = await rtlPage.evaluate(() => {
      const wrap = document.querySelector(".at-data-grid-wrap").getBoundingClientRect();
      const check = document.querySelector("#table.at-data-grid tbody td.at-check-cell").getBoundingClientRect();
      const first = document.querySelector("#table.at-data-grid tbody td.at-sticky-first").getBoundingClientRect();
      const toolbar = document.querySelector(".at-data-toolbar").getBoundingClientRect();
      return {
        bodyFits: document.body.scrollWidth <= window.innerWidth + 1,
        checkRight: check.right,
        firstRight: first.right,
        wrapRight: wrap.right,
        checkWidth: check.width,
        toolbarInside: toolbar.left >= 0 && toolbar.right <= window.innerWidth + 1,
      };
    });
    assert.equal(rtl.bodyFits, true);
    assert(Math.abs(rtl.checkRight - rtl.wrapRight) <= 3, `rtl check cell not sticky right: ${rtl.checkRight} vs ${rtl.wrapRight}`);
    assert(Math.abs(rtl.firstRight - (rtl.wrapRight - rtl.checkWidth)) <= 3);
    assert.equal(rtl.toolbarInside, true);
    assert.deepEqual(rtlErrors, []);
    await rtlPage.close();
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
    const api = await configPage.evaluate(async () => {
      const theme = window.AdminerTheme;
      const events = [];
      const listener = (event) => events.push(event.detail);
      window.addEventListener("adminer-theme:theme-change", listener);
      const initial = theme.getTheme();
      theme.setTheme("dark");
      await new Promise((resolve) => setTimeout(resolve, 40));
      const after = {
        theme: document.documentElement.dataset.theme,
        resolved: theme.getResolvedTheme(),
        events: events.length,
        last: events.at(-1),
        config: theme.getConfig(),
      };
      theme.setTheme("light");
      await new Promise((resolve) => setTimeout(resolve, 40));
      theme.announce("Theme ready");
      await new Promise((resolve) => setTimeout(resolve, 80));
      window.removeEventListener("adminer-theme:theme-change", listener);
      return {
        initial,
        after,
        live: document.querySelector("#at-live-region")?.textContent,
        version: theme.version,
      };
    });
    assert.equal(api.version, "0.1.0");
    assert.equal(api.initial, "light");
    assert.equal(api.after.theme, "dark");
    assert.equal(api.after.resolved, "dark");
    assert.equal(api.after.events, 1);
    assert.equal(api.after.last.theme, "dark");
    assert.equal(api.after.config.defaultPageSize, 50);
    assert.equal(api.after.config.persistPageSize, true);
    assert.equal(api.after.config.showCopyColumn, false);
    assert.equal(api.live, "Theme ready");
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
