import { t } from "./i18n";
import { fetchPage } from "./nav";
import { announce, copyText } from "./a11y";
import { isSectionHidden } from "./config";
import type {
  ActionLink,
  AdminerModel,
  DatabaseLink,
  DataPageModel,
  NavigateFn,
  StructurePageModel,
  StructureSection,
} from "./types";

function directChildren<T extends Element>(parent: Element, selector: string): T[] {
  return Array.from(parent.children).filter((child) => child.matches(selector)) as T[];
}

function prepareTableList(tables: HTMLUListElement): number {
  tables.classList.add("at-sidebar-list");
  const items = Array.from(tables.querySelectorAll("li"));
  let count = 0;
  for (const item of items) {
    const select = item.querySelector<HTMLAnchorElement>("a.select");
    const structure = item.querySelector<HTMLAnchorElement>("a.structure");
    if (!select && !structure) continue;
    count++;
    const active =
      Boolean(select?.classList.contains("active")) ||
      Boolean(structure?.classList.contains("active"));
    if (select && structure) {
      const name = (structure.textContent || "").trim();
      const structureActive = structure.classList.contains("active");
      select.textContent = name;
      select.title = t("Browse {name}", { name });
      select.className = `at-table-link${active ? " active" : ""}`;
      select.setAttribute("aria-label", t("Browse table {name}", { name }));
      const editHref = structure.getAttribute("href") || "";
      try {
        const editUrl = new URL(editHref, location.href);
        editUrl.searchParams.delete("table");
        editUrl.searchParams.set("create", name);
        structure.setAttribute("href", editUrl.pathname + editUrl.search);
      } catch {
        // Keep the original href if URL parsing fails.
      }
      structure.textContent = "";
      const srName = document.createElement("span");
      srName.className = "at-sr-only";
      srName.textContent = name;
      structure.appendChild(srName);
      structure.title = t("Edit table {name}", { name });
      structure.setAttribute("aria-label", t("Edit table {name}", { name }));
      structure.className =
        "at-table-structure at-table-edit" + (structureActive ? " active" : "");
    } else if (select) {
      select.className = `at-table-link${select.classList.contains("active") ? " active" : ""}`;
    } else if (structure) {
      structure.className = `at-table-link${structure.classList.contains("active") ? " active" : ""}`;
    }
  }
  return count;
}

function extractActionLinks(container: Element | null): ActionLink[] {
  if (!container) return [];
  const links = Array.from(container.querySelectorAll<HTMLAnchorElement>("a"));
  return links.map((link) => {
    const href = link.getAttribute("href") || link.href;
    let kind: ActionLink["kind"] = "other";
    let label = (link.textContent || "").trim();
    if (href.includes("create=")) {
      kind = "create";
      label = t("New table");
    } else if (href.includes("sql=")) {
      kind = "query";
      label = t("New query");
    } else if (href.includes("import=")) {
      kind = "import";
      label = t("Import");
    } else if (href.includes("dump=") || href.includes("export=")) {
      kind = "export";
      label = t("Export");
    }
    return { href, label, kind };
  });
}

function createActionRowButton(href: string): HTMLAnchorElement {
  const button = document.createElement("a");
  button.className = "btn btn-primary btn-sm at-add-row-button at-breadcrumb-add-row";
  button.href = href;
  button.textContent = t("New Row");
  button.title = t("Insert a new row");
  return button;
}


function prepareStructurePage(
  content: HTMLElement,
): StructurePageModel | null {
  let columnsPanel: HTMLElement | null = null;
  const sectionPanels: Array<{ key: string; panel: HTMLElement; heading: HTMLElement }> = [];
  for (const child of Array.from(content.children)) {
    if (!(child instanceof HTMLElement) || child.tagName !== "DIV") continue;
    if (child.classList.contains("scrollable") && !columnsPanel) {
      columnsPanel = child;
      continue;
    }
    const heading = child.querySelector<HTMLElement>(":scope > h3");
    if (!heading) continue;
    const key = heading.id === "foreign-keys" ? "foreign" : heading.id;
    if (["indexes", "foreign", "checks", "triggers"].includes(key)) {
      sectionPanels.push({ key, panel: child, heading });
    }
  }
  if (!sectionPanels.length || !columnsPanel) return null;

  columnsPanel.classList.add("at-structure-panel", "at-structure-section-panel");
  const structureTable = columnsPanel.querySelector("table");
  const columnCount = structureTable ? structureTable.querySelectorAll("tbody tr").length : 0;
  structureTable?.classList.add("at-structure-grid");

  const labels: Record<string, string> = {
    indexes: t("Indexes"),
    foreign: t("Foreign keys"),
    checks: t("Checks"),
    triggers: t("Triggers"),
  };
  const empties: Record<string, string> = {
    indexes: t("No secondary indexes defined."),
    foreign: t("No foreign keys defined."),
    checks: t("No checks defined."),
    triggers: t("No triggers defined."),
  };
  const sectionLabels: Record<string, string> = {
    indexes: t("Manage indexes"),
    foreign: t("Add foreign key"),
    checks: t("Add check"),
    triggers: t("Add trigger"),
  };
  const sections: StructureSection[] = [
    { key: "columns", label: t("Columns"), count: columnCount, panel: columnsPanel },
  ];
  for (const item of sectionPanels) {
    const count = item.panel.querySelectorAll("table tr, ul li").length;
    item.panel.classList.add("at-structure-section-panel");
    item.heading.hidden = true;
    for (const link of Array.from(item.panel.querySelectorAll<HTMLAnchorElement>("p.links a"))) {
      link.textContent = sectionLabels[item.key] || link.textContent;
      link.classList.add("at-panel-action");
    }
    if (!item.panel.querySelector("table, ul, ol")) {
      const empty = document.createElement("p");
      empty.className = "at-panel-empty";
      empty.textContent = empties[item.key] || t("No entries.");
      item.panel.insertBefore(empty, item.panel.firstChild);
    }
    sections.push({
      key: item.key,
      label: labels[item.key] || item.key,
      count,
      panel: item.panel,
    });
  }
  const tabsHost = document.createElement("div");
  tabsHost.className = "at-section-tabs-host";
  columnsPanel.parentNode?.insertBefore(tabsHost, columnsPanel);
  return { tabsHost, sections };
}

function parseByteNumber(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value !== "string") return 0;
  const digits = value.replace(/[^0-9]/g, "");
  return digits ? Number(digits) : 0;
}

interface DatabaseTableTarget {
  name: string;
  rowsEl: HTMLElement;
}

interface DatabaseListTarget {
  name: string;
  tablesEl: HTMLElement;
}

function formatRowCount(value: unknown): string {
  if (value === null || value === undefined) return "";
  let text = String(value).trim().replace(/^~\s*/, "");
  if (!text) return "";
  if (/^[0-9.,\s]+$/.test(text)) {
    const digits = text.replace(/[^0-9]/g, "");
    return t(digits === "1" ? "{count} row" : "{count} rows", { count: text });
  }
  if (/\brows?\b/i.test(text)) {
    text = text.replace(/\brows?\b/i, (match) =>
      match.toLowerCase() === "row" ? t("row") : t("rows"),
    );
  }
  return text;
}

function loadDatabaseTableSizes(targets: DatabaseTableTarget[]): void {
  if (!targets.length) return;
  const url = new URL(location.href);
  url.searchParams.set("script", "db");
  void fetch(url.href, {
    credentials: "same-origin",
    headers: { "X-Requested-With": "XMLHttpRequest" },
  })
    .then(async (response) => {
      const type = response.headers.get("content-type") || "";
      if (!response.ok || !type.includes("json")) return null;
      return (await response.json()) as unknown;
    })
    .then((payload) => {
      if (!payload || typeof payload !== "object") return;
      const stats = payload as Record<string, unknown>;
      for (const target of targets) {
        const rowsKey = `Rows-${target.name}`;
        const rowsText = formatRowCount(stats[rowsKey]);
        if (rowsText) {
          target.rowsEl.textContent = rowsText;
          target.rowsEl.title = t("Row count");
        }
      }
    })
    .catch(() => {
      // Row count metadata is optional; leave it hidden if the request fails.
    });
}

function loadDatabaseListStats(targets: DatabaseListTarget[]): void {
  if (!targets.length) return;
  const url = new URL(location.href);
  url.searchParams.set("script", "connect");
  void fetch(url.href, {
    credentials: "same-origin",
    headers: { "X-Requested-With": "XMLHttpRequest" },
  })
    .then(async (response) => {
      const type = response.headers.get("content-type") || "";
      if (!response.ok || !type.includes("json")) return null;
      return (await response.json()) as unknown;
    })
    .then((payload) => {
      if (!payload || typeof payload !== "object") return;
      const stats = payload as Record<string, unknown>;
      for (const target of targets) {
        const tablesKey = `tables-${target.name}`;
        const tablesValue = stats[tablesKey];
        if (tablesValue !== undefined && tablesValue !== null) {
          const count = Number(parseByteNumber(tablesValue));
          if (Number.isFinite(count)) {
            target.tablesEl.textContent = `${count} ${count === 1 ? t("Table") : t("Tables")}`;
          }
        }
      }
    })
    .catch(() => {
      // Optional metadata.
    });
}

function listPageItems(pages: number, current: number): Array<number | "ellipsis"> {
  if (pages <= 7) return Array.from({ length: pages }, (_, index) => index);
  const items: Array<number | "ellipsis"> = [0];
  const start = Math.max(1, current - 1);
  const end = Math.min(pages - 2, current + 1);
  if (start > 1) items.push("ellipsis");
  for (let page = start; page <= end; page++) items.push(page);
  if (end < pages - 2) items.push("ellipsis");
  items.push(pages - 1);
  return items;
}

function setupListPagination(
  list: HTMLElement,
  items: HTMLElement[],
  options: { unit: string; unitLabel: string; insertBefore?: Element | null },
): { setOnChange: (callback: () => void) => void } {
  const host = document.createElement("div");
  host.className = "at-data-pagination at-list-pagination";
  host.hidden = true;
  const anchor = options.insertBefore || list.nextSibling;
  if (anchor?.parentNode) anchor.parentNode.insertBefore(host, anchor);
  else list.parentNode?.appendChild(host);
  if (!items.length) {
    return { setOnChange() {} };
  }

  let pageSize = 25;
  let page = 0;
  let onChange: (() => void) | null = null;

  const info = document.createElement("span");
  info.className = "at-pagination-info";
  const controls = document.createElement("div");
  controls.className = "at-pagination-controls";
  const sizeLabel = document.createElement("label");
  sizeLabel.className = "at-page-size";
  sizeLabel.append(document.createTextNode(options.unitLabel));
  const sizeSelect = document.createElement("select");
  sizeSelect.setAttribute("aria-label", options.unitLabel);
  for (const value of [25, 50, 100]) {
    const choice = document.createElement("option");
    choice.value = String(value);
    choice.textContent = String(value);
    sizeSelect.appendChild(choice);
  }
  sizeSelect.value = String(pageSize);
  sizeLabel.appendChild(sizeSelect);

  const nav = document.createElement("span");
  nav.className = "at-page-nav";
  const prev = document.createElement("button");
  prev.type = "button";
  prev.className = "at-page-button at-page-prev";
  prev.title = t("Previous page");
  prev.setAttribute("aria-label", t("Previous page"));
  const prevGlyph = document.createElement("span");
  prevGlyph.setAttribute("aria-hidden", "true");
  prevGlyph.textContent = "\u2039";
  prev.appendChild(prevGlyph);
  const numbers = document.createElement("span");
  numbers.className = "at-page-numbers";
  const next = document.createElement("button");
  next.type = "button";
  next.className = "at-page-button at-page-next";
  next.title = t("Next page");
  next.setAttribute("aria-label", t("Next page"));
  const nextGlyph = document.createElement("span");
  nextGlyph.setAttribute("aria-hidden", "true");
  nextGlyph.textContent = "\u203a";
  next.appendChild(nextGlyph);
  nav.append(prev, numbers, next);
  controls.append(sizeLabel, nav);
  host.append(info, controls);

  const render = (): void => {
    const total = items.length;
    const pages = Math.max(1, Math.ceil(total / pageSize));
    page = Math.min(Math.max(0, page), pages - 1);
    const show = total > pageSize;
    host.hidden = !show;
    const start = show ? page * pageSize : 0;
    const end = show ? Math.min(total, start + pageSize) : total;
    items.forEach((item, index) => {
      item.hidden = index < start || index >= end;
    });
    if (show) {
      info.textContent = t("Showing {start}\u2013{end} of {total} {unit}", {
        start: start + 1,
        end,
        total,
        unit: options.unit,
      });
      prev.disabled = page === 0;
      next.disabled = page >= pages - 1;
      numbers.replaceChildren();
      for (const entry of listPageItems(pages, page)) {
        if (entry === "ellipsis") {
          const ellipsis = document.createElement("span");
          ellipsis.className = "at-page-ellipsis";
          ellipsis.textContent = "\u2026";
          numbers.appendChild(ellipsis);
          continue;
        }
        const button = document.createElement("button");
        button.type = "button";
        button.className = `at-page-number${entry === page ? " active" : ""}`;
        button.textContent = String(entry + 1);
        button.setAttribute("aria-label", t("Page {number}", { number: entry + 1 }));
        if (entry === page) button.setAttribute("aria-current", "page");
        button.addEventListener("click", () => {
          page = entry;
          render();
        });
        numbers.appendChild(button);
      }
    }
    onChange?.();
  };

  prev.addEventListener("click", () => {
    if (page > 0) {
      page -= 1;
      render();
    }
  });
  next.addEventListener("click", () => {
    page += 1;
    render();
  });
  sizeSelect.addEventListener("change", () => {
    pageSize = Number(sizeSelect.value) || 25;
    page = 0;
    render();
  });
  render();
  return {
    setOnChange(callback: () => void) {
      onChange = callback;
      callback();
    },
  };
}

function prepareDatabasePage(content: HTMLElement): ActionLink[] | null {
  const heading = content.querySelector<HTMLElement>("#tables-views");
  if (!heading) return null;
  const section = heading.parentElement;
  if (!section || !content.contains(section)) return null;
  const form = section.querySelector<HTMLFormElement>(":scope > form");
  const table = form?.querySelector<HTMLTableElement>(".scrollable table, table");
  if (!form || !table) return null;

  const rows = Array.from(table.querySelectorAll<HTMLTableRowElement>("tbody tr"));
  const entries: Array<{
    name: string;
    dataHref: string;
    editHref: string;
    isView: boolean;
    checkbox: HTMLInputElement;
    initialRows: string;
    engine: string;
    collation: string;
  }> = [];
  for (const row of rows) {
    const checkbox = row.querySelector<HTMLInputElement>(
      'input[type="checkbox"][name="tables[]"], input[type="checkbox"][name="views[]"]',
    );
    const link = row.querySelector<HTMLAnchorElement>("th.sticky a[href], th a[href]");
    if (!checkbox || !link) continue;
    const name = (link.textContent || "").trim();
    if (!name) continue;
    let dataHref = link.getAttribute("href") || "";
    let editHref = dataHref;
    try {
      const structureUrl = new URL(editHref, location.href);
      const dataUrl = new URL(structureUrl.href);
      dataUrl.searchParams.delete("table");
      dataUrl.searchParams.set("select", name);
      dataHref = dataUrl.pathname + dataUrl.search;
      editHref = structureUrl.pathname + structureUrl.search;
    } catch {
      // Keep the native hrefs when URL parsing fails.
    }
    const rowsCell = Array.from(row.children).find(
      (cell): cell is HTMLTableCellElement =>
        cell instanceof HTMLTableCellElement && cell.id.startsWith("Rows-"),
    );
    const engineCell = Array.from(row.children).find(
      (cell): cell is HTMLTableCellElement =>
        cell instanceof HTMLTableCellElement && cell.id.startsWith("Engine-"),
    );
    const collationCell = Array.from(row.children).find(
      (cell): cell is HTMLTableCellElement =>
        cell instanceof HTMLTableCellElement && cell.id.startsWith("Collation-"),
    );
    entries.push({
      name,
      dataHref,
      editHref,
      isView: checkbox.name === "views[]" || Boolean(row.querySelector('a[href*="view="]')),
      checkbox,
      initialRows: formatRowCount(rowsCell?.textContent),
      engine: (engineCell?.textContent || "").trim(),
      collation: (collationCell?.textContent || "").trim(),
    });
  }

  const hiddenInputs = Array.from(form.querySelectorAll<HTMLInputElement>('input[type="hidden"]'));
  const searchFieldset = form.querySelector<HTMLFieldSetElement>(":scope > fieldset");
  const searchOp = searchFieldset?.querySelector<HTMLSelectElement>('select[name="op"]') || null;
  const searchQuery =
    searchFieldset?.querySelector<HTMLInputElement>('input[name="query"]') || null;
  const searchSubmit =
    searchFieldset?.querySelector<HTMLInputElement>('input[type="submit"][name="search"]') || null;
  const searchResults = form.querySelector<HTMLUListElement>(":scope > ul");
  searchResults?.classList.add("at-database-search-results");

  const breadcrumb = content.querySelector<HTMLElement>("#breadcrumb");
  if (breadcrumb && searchQuery && !breadcrumb.querySelector(".at-database-search-form")) {
    const searchForm = document.createElement("form");
    searchForm.method = "post";
    searchForm.action = location.pathname + location.search;
    searchForm.className = "at-data-filter-form at-database-search-form";
    for (const hidden of hiddenInputs) {
      const clone = hidden.cloneNode(true) as HTMLInputElement;
      stripAdminerEvents(clone);
      searchForm.appendChild(clone);
    }
    if (searchOp) {
      searchOp.classList.add("at-database-search-op");
      searchOp.setAttribute("aria-label", t("Search operator"));
      searchOp.title = t("Search operator");
      stripAdminerEvents(searchOp);
      searchForm.appendChild(searchOp);
    }
    searchQuery.classList.add("at-search-input");
    searchQuery.placeholder = t("Search across table data\u2026");
    searchQuery.setAttribute("aria-label", t("Search table data"));
    stripAdminerEvents(searchQuery);
    searchForm.appendChild(searchQuery);
    if (searchSubmit) {
      searchSubmit.classList.add("at-search-submit");
      searchSubmit.value = t("Search");
      searchSubmit.setAttribute("aria-label", t("Search table data"));
      stripAdminerEvents(searchSubmit);
      searchForm.appendChild(searchSubmit);
    } else {
      const fallback = document.createElement("input");
      fallback.type = "submit";
      fallback.className = "at-search-submit";
      fallback.value = t("Search");
      fallback.setAttribute("aria-label", t("Search table data"));
      searchForm.appendChild(fallback);
    }
    const trail = document.createElement("span");
    trail.className = "at-breadcrumb-trail";
    while (breadcrumb.firstChild) trail.appendChild(breadcrumb.firstChild);
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "at-table-search-toggle at-database-search-toggle";
    toggle.title = t("Search table data");
    toggle.setAttribute("aria-label", t("Search table data"));
    const searchOpen = Boolean(searchResults);
    toggle.setAttribute("aria-expanded", searchOpen ? "true" : "false");
    if (searchOpen) breadcrumb.classList.add("at-search-open");
    toggle.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const open = !breadcrumb.classList.contains("at-search-open");
      breadcrumb.classList.toggle("at-search-open", open);
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) {
        requestAnimationFrame(() => {
          searchQuery.focus();
          searchQuery.select();
        });
      }
    });
    searchQuery.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        breadcrumb.classList.remove("at-search-open");
        toggle.setAttribute("aria-expanded", "false");
      }
    });
    breadcrumb.appendChild(trail);
    breadcrumb.appendChild(searchForm);
    breadcrumb.appendChild(toggle);
  }
  const footer = form.querySelector<HTMLElement>(":scope > .footer");
  const footerFieldsets = footer
    ? Array.from(footer.querySelectorAll<HTMLFieldSetElement>(":scope > div > fieldset"))
    : [];
  for (const fieldset of footerFieldsets) {
    for (const button of Array.from(fieldset.querySelectorAll<HTMLInputElement>('input[type="submit"]'))) {
      button.disabled = true;
    }
  }

  const list = document.createElement("ul");
  list.className = "at-database-list at-database-bulk-list";
  const rowTargets: DatabaseTableTarget[] = [];
  for (const entry of entries) {
    const item = document.createElement("li");
    const selectWrap = document.createElement("label");
    selectWrap.className = "at-database-select-wrap";
    selectWrap.title = t("Select {name}", { name: entry.name });
    entry.checkbox.classList.add("at-database-select");
    entry.checkbox.checked = false;
    entry.checkbox.setAttribute("aria-label", t("Select {name}", { name: entry.name }));
    selectWrap.appendChild(entry.checkbox);
    item.appendChild(selectWrap);
    const dataLink = document.createElement("a");
    dataLink.className = "at-table-link at-database-link";
    dataLink.href = entry.dataHref;
    dataLink.textContent = entry.name;
    const meta = [entry.engine, entry.collation].filter(Boolean).join(" \u00b7 ");
    dataLink.title = meta
      ? `${t("Browse {name}", { name: entry.name })} (${meta})`
      : t("Browse {name}", { name: entry.name });
    dataLink.setAttribute("aria-label", t("Browse {name}", { name: entry.name }));
    if (entry.isView) {
      const kind = document.createElement("span");
      kind.className = "at-database-kind";
      kind.textContent = t("View");
      dataLink.appendChild(kind);
    }
    item.appendChild(dataLink);
    const count = document.createElement("span");
    count.className = "at-database-meta at-database-rows";
    count.setAttribute("aria-label", `${entry.name}: ${t("Row count")}`);
    count.textContent = entry.initialRows;
    count.title = t("Row count");
    item.appendChild(count);
    rowTargets.push({ name: entry.name, rowsEl: count });
    const editLink = document.createElement("a");
    editLink.className = "at-table-structure at-table-edit at-database-edit";
    editLink.href = entry.editHref;
    editLink.title = t("Edit table {name}", { name: entry.name });
    editLink.setAttribute("aria-label", t("Edit table {name}", { name: entry.name }));
    item.appendChild(editLink);
    list.appendChild(item);
  }
  if (!entries.length) {
    const empty = document.createElement("p");
    empty.className = "at-data-empty";
    empty.textContent = t("No tables or views in this database.");
    list.appendChild(empty);
  }

  const toolbar = document.createElement("div");
  toolbar.className = "at-database-list-toolbar at-database-list-header";
  const selectAllLabel = document.createElement("label");
  selectAllLabel.className = "at-database-select-all";
  selectAllLabel.title = t("Select all tables");
  const selectAll = document.createElement("input");
  selectAll.type = "checkbox";
  selectAll.setAttribute("aria-label", t("Select all tables"));
  selectAllLabel.appendChild(selectAll);
  const headerCell = (className: string, label: string): HTMLSpanElement => {
    const span = document.createElement("span");
    span.className = `at-database-col ${className}`;
    span.textContent = label;
    return span;
  };
  toolbar.append(
    selectAllLabel,
    headerCell("at-database-col-name", t("Table name")),
    headerCell("at-database-col-rows", t("Row count")),
    headerCell("at-database-col-actions", t("Actions")),
  );

  const bulk = document.createElement("div");
  bulk.className = "at-database-bulk";
  bulk.hidden = true;
  for (const fieldset of footerFieldsets) bulk.appendChild(fieldset);

  form.classList.add("at-database-bulk-form");
  const children: Node[] = [...hiddenInputs];
  if (searchResults) children.push(searchResults);
  children.push(toolbar, list, bulk);
  form.replaceChildren(...children);

  const boxes = entries.map((entry) => entry.checkbox);
  const bulkButtons = Array.from(
    bulk.querySelectorAll<HTMLInputElement | HTMLButtonElement>(
      'input[type="submit"], button[type="submit"]',
    ),
  );
  const selectedSpans = Array.from(
    form.querySelectorAll<HTMLElement>("#selected, #selected3"),
  );
  const selectedLegendCounts = Array.from(
    form.querySelectorAll<HTMLElement>("fieldset > legend"),
  ).filter((legend) => /selected|move to another database/i.test(legend.textContent || ""));
  const updateSelection = (): void => {
    const count = boxes.filter((box) => box.checked).length;
    for (const span of selectedSpans) span.textContent = `(${count})`;
    for (const legend of selectedLegendCounts) {
      const span = legend.querySelector<HTMLElement>("#selected, #selected3");
      if (span) span.textContent = `(${count})`;
    }
    for (const button of bulkButtons) button.disabled = count === 0;
    bulk.hidden = count === 0 || bulk.childElementCount === 0;
    const visibleBoxes = boxes.filter((box) => {
      const item = box.closest<HTMLLIElement>("li");
      return !item?.hidden;
    });
    const visibleSelected = visibleBoxes.filter((box) => box.checked).length;
    selectAll.checked = visibleBoxes.length > 0 && visibleSelected === visibleBoxes.length;
    selectAll.indeterminate =
      visibleSelected > 0 && visibleSelected < visibleBoxes.length;
  };
  const listPager = setupListPagination(
    list,
    Array.from(list.querySelectorAll<HTMLLIElement>(":scope > li")),
    { unit: t("tables"), unitLabel: t("Tables per page"), insertBefore: bulk },
  );
  listPager.setOnChange(updateSelection);
  selectAll.addEventListener("change", () => {
    for (const box of boxes) {
      const item = box.closest<HTMLLIElement>("li");
      if (item?.hidden) continue;
      box.checked = selectAll.checked;
    }
    updateSelection();
  });
  for (const box of boxes) box.addEventListener("change", updateSelection);
  for (const item of Array.from(list.querySelectorAll<HTMLLIElement>(":scope > li"))) {
    item.addEventListener("click", (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target || target.closest("a, input, button, label")) return;
      const box = item.querySelector<HTMLInputElement>(".at-database-select");
      if (!box) return;
      box.checked = !box.checked;
      box.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }
  updateSelection();

  const databaseActions: ActionLink[] = [];
  const actionDefs: Array<[string, string]> = [
    [t("New table"), "create"],
    [t("New view"), "view"],
    [t("New procedure"), "procedure"],
    [t("New function"), "function"],
    [t("New event"), "event"],
  ];
  const actionParams = [
    "select",
    "table",
    "create",
    "view",
    "procedure",
    "function",
    "event",
    "edit",
    "dump",
    "import",
    "sql",
    "schema",
    "database",
    "indexes",
    "foreign",
    "check",
    "trigger",
  ];
  for (const [label, param] of actionDefs) {
    const url = new URL(location.href);
    for (const key of actionParams) url.searchParams.delete(key);
    url.searchParams.set(param, "");
    databaseActions.push({
      href: url.pathname + url.search,
      label,
      kind: "create",
    });
  }

  const extras: HTMLElement[] = [];
  for (const div of directChildren<HTMLElement>(content, "div")) {
    const extraHeading = div.querySelector<HTMLElement>(":scope > h3");
    if (!extraHeading || !["routines", "events"].includes(extraHeading.id)) continue;
    const hasEntries = Boolean(div.querySelector("table tr, ul li, ol li"));
    if (!hasEntries) {
      div.remove();
      continue;
    }
    div.classList.add("at-database-section");
    div.querySelector<HTMLElement>(":scope > p.links")?.remove();
    extras.push(div);
  }

  const workspace = document.createElement("div");
  workspace.className = "at-data-workspace at-database-workspace";
  workspace.appendChild(form);
  for (const extra of extras) workspace.appendChild(extra);

  for (const h2 of directChildren<HTMLElement>(content, "h2")) h2.remove();
  for (const links of directChildren<HTMLElement>(content, "p.links")) links.remove();
  for (const plugins of Array.from(content.querySelectorAll<HTMLElement>(".plugins"))) {
    plugins.remove();
  }
  section.replaceWith(workspace);
  content.classList.add("at-database-page");
  loadDatabaseTableSizes(rowTargets);
  return databaseActions;
}

interface DatabaseListModel {
  links: DatabaseLink[];
  databaseCreate: ActionLink | null;
}

function prepareDatabaseListPage(content: HTMLElement): DatabaseListModel | null {
  const links = Array.from(
    content.querySelectorAll<HTMLAnchorElement>(
      'table th a[id^="Db-"], table th a[id^="db-"], table th a[href*="db="]',
    ),
  );
  if (!links.length) return null;
  const table = links[0].closest("table");
  if (!table) return null;
  const form = links[0].closest("form");

  const entries: DatabaseLink[] = [];
  for (const link of links) {
    const href = link.getAttribute("href") || "";
    const name = (link.textContent || "").trim();
    if (!href || !name) continue;
    entries.push({ name, href });
  }

  let databaseCreate: ActionLink | null = null;
  for (const linksEl of directChildren<HTMLElement>(content, "p.links")) {
    for (const link of Array.from(linksEl.querySelectorAll<HTMLAnchorElement>("a[href]"))) {
      const href = link.getAttribute("href") || "";
      if (!/[?&]database=/.test(href) || /[?&]db=/.test(href)) continue;
      databaseCreate = {
        href,
        label: (link.textContent || "").trim() || t("Create database"),
        kind: "database",
      };
      break;
    }
    if (databaseCreate) break;
  }

  const workspace = document.createElement("div");
  workspace.className = "at-data-workspace at-database-workspace at-databases-workspace";

  const header = document.createElement("div");
  header.className =
    "at-database-list-toolbar at-database-list-header at-database-selector-header";
  for (const [className, label] of [
    ["at-database-col-name", t("Database")],
    ["at-database-col-rows", t("Tables")],
    ["at-database-col-actions", t("Actions")],
  ] as Array<[string, string]>) {
    const span = document.createElement("span");
    span.className = `at-database-col ${className}`;
    span.textContent = label;
    header.appendChild(span);
  }
  const list = document.createElement("ul");
  list.className = "at-database-list";
  const listTargets: DatabaseListTarget[] = [];
  const actionParams = [
    "select",
    "table",
    "create",
    "view",
    "procedure",
    "function",
    "event",
    "edit",
    "dump",
    "import",
    "sql",
    "schema",
    "database",
    "indexes",
    "foreign",
    "check",
    "trigger",
  ];
  for (const entry of entries) {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.className = "at-table-link at-database-link at-database-open";
    link.href = entry.href;
    link.textContent = entry.name;
    link.title = t("Open {name}", { name: entry.name });
    link.setAttribute("aria-label", t("Open database {name}", { name: entry.name }));
    item.appendChild(link);
    const tables = document.createElement("span");
    tables.className = "at-database-meta at-database-tables";
    tables.setAttribute("aria-label", `${entry.name}: ${t("Tables")}`);
    item.appendChild(tables);
    const schemaLink = document.createElement("a");
    schemaLink.className = "at-database-schema-link";
    const schemaUrl = new URL(entry.href, location.href);
    for (const key of actionParams) schemaUrl.searchParams.delete(key);
    schemaUrl.searchParams.set("schema", "");
    schemaLink.href = schemaUrl.pathname + schemaUrl.search;
    schemaLink.textContent = t("Schema");
    schemaLink.title = t("Database schema for {name}", { name: entry.name });
    schemaLink.setAttribute("aria-label", t("Database schema for {name}", { name: entry.name }));
    item.appendChild(schemaLink);
    listTargets.push({ name: entry.name, tablesEl: tables });
    list.appendChild(item);
  }
  if (entries.length) {
    workspace.appendChild(header);
    workspace.appendChild(list);
    setupListPagination(
      list,
      Array.from(list.querySelectorAll<HTMLLIElement>(":scope > li")),
      { unit: t("databases"), unitLabel: t("Databases per page") },
    );
    loadDatabaseListStats(listTargets);
  } else {
    const empty = document.createElement("p");
    empty.className = "at-data-empty";
    empty.textContent = t("No databases available.");
    workspace.appendChild(empty);
  }

  for (const h2 of directChildren<HTMLElement>(content, "h2")) h2.remove();
  for (const linksEl of directChildren<HTMLElement>(content, "p.links")) linksEl.remove();
  for (const p of directChildren<HTMLElement>(content, "p")) {
    if (!p.classList.contains("message") && !p.classList.contains("error")) p.remove();
  }
  for (const plugins of Array.from(content.querySelectorAll<HTMLElement>(".plugins"))) {
    plugins.remove();
  }
  (form || table).replaceWith(workspace);
  content.classList.add("at-databases-page");
  return { links: entries, databaseCreate };
}

const INLINE_PENDING_STORAGE_KEY = "adminerThemePendingInlineEdits";
const INLINE_VALUE_SELECTOR = 'input[name^="val["], textarea[name^="val["]';
const EDIT_VALUE_HINT = "Click to edit value (Shift+click opens full edit form)";

function supportsHoverHints(): boolean {
  return (
    typeof window.matchMedia !== "function" ||
    window.matchMedia("(hover: hover) and (pointer: fine)").matches
  );
}

function syncEditHint(cell: HTMLTableCellElement): void {
  if (cell.hasAttribute("data-at-edit-href") && supportsHoverHints()) {
    cell.title = t(EDIT_VALUE_HINT);
  } else {
    cell.removeAttribute("title");
  }
}

interface PendingInlineEdit {
  cellId: string;
  name: string;
  value: string;
}

interface PendingInlineState {
  url: string;
  edits: PendingInlineEdit[];
  scrollY?: number;
}

function inlinePageKey(): string {
  return `${location.pathname}${location.search}`;
}

function readPendingInlineState(): PendingInlineState | null {
  try {
    const raw = sessionStorage.getItem(INLINE_PENDING_STORAGE_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(INLINE_PENDING_STORAGE_KEY);
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const state = parsed as Partial<PendingInlineState>;
    if (
      state.url !== inlinePageKey() ||
      !Array.isArray(state.edits) ||
      !state.edits.length
    ) {
      return null;
    }
    return {
      url: state.url,
      edits: state.edits.filter(
        (edit): edit is PendingInlineEdit =>
          Boolean(edit) &&
          typeof edit.cellId === "string" &&
          typeof edit.name === "string" &&
          typeof edit.value === "string",
      ),
      scrollY: typeof state.scrollY === "number" ? state.scrollY : undefined,
    };
  } catch {
    return null;
  }
}

function storePendingInlineState(state: PendingInlineState | null): void {
  try {
    if (state) sessionStorage.setItem(INLINE_PENDING_STORAGE_KEY, JSON.stringify(state));
    else sessionStorage.removeItem(INLINE_PENDING_STORAGE_KEY);
  } catch {
    // Ignore storage failures; the active cell still saves.
  }
}

function setupDataCellNavigation(
  table: HTMLTableElement,
  resultForm: HTMLFormElement,
  navigate: NavigateFn,
): void {
  const originalCellMarkup = new WeakMap<HTMLTableCellElement, string>();

  const valueInputs = (): Array<HTMLInputElement | HTMLTextAreaElement> =>
    Array.from(
      resultForm.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(INLINE_VALUE_SELECTOR),
    );

  const syncNativeSave = (): void => {
    const save = resultForm.querySelector<HTMLInputElement>("#save");
    if (save) save.disabled = valueInputs().length === 0;
  };

  const openCell = (cell: HTMLTableCellElement): boolean => {
    const href = cell.getAttribute("data-at-edit-href");
    if (!href) return false;
    navigate(new URL(href, location.href).href, { push: true, scroll: 0 });
    return true;
  };

  const decorateInlineCell = (cell: HTMLTableCellElement): void => {
    cell.classList.add("at-inline-editing");
    cell.removeAttribute("title");
    for (const old of Array.from(cell.querySelectorAll(".at-inline-actions"))) old.remove();
    const input = cell.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      "input, textarea",
    );
    if (!input) return;

    const actions = document.createElement("div");
    actions.className = "at-inline-actions";
    const save = document.createElement("button");
    save.type = "button";
    save.className = "at-inline-save";
    save.textContent = "\u2713";
    save.dataset.actionLabel = t("Save");
    save.setAttribute("aria-label", t("Save changes"));
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "at-inline-cancel";
    cancel.textContent = "\u2715";
    cancel.dataset.actionLabel = t("Cancel");
    cancel.setAttribute("aria-label", t("Cancel editing this cell"));
    actions.append(save, cancel);
    cell.appendChild(actions);

    const cancelCell = (): void => {
      const markup = originalCellMarkup.get(cell);
      if (markup === undefined) return;
      originalCellMarkup.delete(cell);
      cell.classList.remove("at-inline-editing");
      cell.innerHTML = markup;
      syncEditHint(cell);
      syncNativeSave();
      if (cell.tabIndex >= 0) cell.focus();
    };

    const saveCell = (): void => {
      const value = cell.querySelector<HTMLInputElement | HTMLTextAreaElement>(
        INLINE_VALUE_SELECTOR,
      );
      if (!value) return;
      const pending: PendingInlineEdit[] = [];
      for (const other of valueInputs()) {
        if (cell.contains(other)) continue;
        const otherCell = other.closest<HTMLTableCellElement>("td");
        if (!otherCell?.id) continue;
        pending.push({ cellId: otherCell.id, name: other.name, value: other.value });
      }
      storePendingInlineState(
        pending.length
          ? { url: inlinePageKey(), edits: pending, scrollY: window.scrollY }
          : null,
      );

      // Submit only this cell through Adminer's native result endpoint. Other
      // open cells are restored as pending edits after Adminer's redirect.
      const form = document.createElement("form");
      form.method = "post";
      form.action = location.href;
      form.hidden = true;
      for (const hidden of Array.from(
        resultForm.querySelectorAll<HTMLInputElement>('input[type="hidden"]'),
      )) {
        if (!hidden.name || hidden.name === "PHP_SESSION_UPLOAD_PROGRESS") continue;
        const field = document.createElement("input");
        field.type = "hidden";
        field.name = hidden.name;
        field.value = hidden.value;
        form.appendChild(field);
      }
      const field = document.createElement("input");
      field.type = "hidden";
      field.name = value.name;
      field.value = value.value;
      form.appendChild(field);
      document.body.appendChild(form);
      form.submit();
    };

    for (const button of [save, cancel]) {
      button.addEventListener("mousedown", (event) => event.preventDefault());
    }
    save.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      saveCell();
    });
    cancel.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      cancelCell();
    });
    input.addEventListener("keydown", (event) => {
      const key = event as KeyboardEvent;
      if (key.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        cancelCell();
        return;
      }
      const enter = key.key === "Enter" && !key.shiftKey && !key.altKey;
      if (!enter) return;
      if (input.tagName === "TEXTAREA" && !(key.ctrlKey || key.metaKey)) return;
      event.preventDefault();
      event.stopPropagation();
      saveCell();
    });
  };

  const startInlineEdit = (cell: HTMLTableCellElement): boolean => {
    if (cell.classList.contains("at-inline-editing")) {
      cell.querySelector<HTMLInputElement | HTMLTextAreaElement>("input, textarea")?.focus();
      return true;
    }
    const original = cell.innerHTML;
    // Adminer's native inline editor is activated by Ctrl/Cmd-click on a value
    // cell. Dispatch that interaction so the theme reuses Adminer's own
    // val[...] input creation instead of duplicating its save protocol.
    cell.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        ctrlKey: true,
        metaKey: true,
      }),
    );
    if (!cell.querySelector("input, textarea")) return false;
    originalCellMarkup.set(cell, original);
    decorateInlineCell(cell);
    return true;
  };

  let pointerDown: { x: number; y: number; pointerType: string } | null = null;
  table.addEventListener("pointerdown", (event) => {
    pointerDown = { x: event.clientX, y: event.clientY, pointerType: event.pointerType };
  });
  table.addEventListener("pointercancel", () => {
    pointerDown = null;
  });
  table.addEventListener("click", (event) => {
    const start = pointerDown;
    pointerDown = null;
    const target = event.target instanceof Element ? event.target : null;
    const cell = target?.closest<HTMLTableCellElement>("td.at-data-cell");
    if (!cell || !target || !cell.hasAttribute("data-at-edit-href")) return;
    if (target.closest("a, button, input, select, textarea, label")) return;
    const moved = start ? Math.hypot(event.clientX - start.x, event.clientY - start.y) : 0;
    // A drag/long-press is a text-selection gesture, not a tap-to-edit.
    if (moved > 8) return;
    const selection = window.getSelection?.();
    if (selection && !selection.isCollapsed && String(selection).length) return;
    // Native Ctrl/Cmd-click is handled by Adminer's own tableClick/selectClick.
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.shiftKey) {
      if (openCell(cell)) {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (!startInlineEdit(cell)) openCell(cell);
  });
  table.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest("input, textarea, button, a, select, label")) return;
    const cell = target?.closest<HTMLTableCellElement>("td.at-data-cell");
    if (!cell || !cell.hasAttribute("data-at-edit-href")) return;
    event.preventDefault();
    if (!startInlineEdit(cell)) openCell(cell);
  });

  const pendingState = readPendingInlineState();
  if (pendingState) {
    let attempts = 0;
    const restore = (): void => {
      if (!table.isConnected || !table.querySelector("td.at-data-cell")) {
        attempts++;
        if (attempts < 30) requestAnimationFrame(restore);
        return;
      }
      let restored = 0;
      for (const edit of pendingState.edits) {
        const cell = document.getElementById(edit.cellId);
        if (!(cell instanceof HTMLTableCellElement) || !cell.classList.contains("at-data-cell")) {
          continue;
        }
        if (!startInlineEdit(cell)) continue;
        const input = cell.querySelector<HTMLInputElement | HTMLTextAreaElement>(
          INLINE_VALUE_SELECTOR,
        );
        if (!input || input.name !== edit.name) continue;
        input.value = edit.value;
        restored++;
      }
      if (restored && typeof pendingState.scrollY === "number") {
        window.scrollTo(0, pendingState.scrollY);
      }
    };
    requestAnimationFrame(restore);
  }
}
function stripAdminerEvents(el: Element): void {
  for (const attr of Array.from(el.attributes)) {
    if (attr.name.startsWith("data-on")) el.removeAttribute(attr.name);
  }
}


interface DataColumnMeta {
  label: string;
  typeText: string;
}

function readDataColumnMeta(headerRow: HTMLTableRowElement | null): DataColumnMeta[] {
  if (!headerRow) return [];
  return Array.from(headerRow.children).map((child) => {
    if (!(child instanceof HTMLElement)) return { label: "", typeText: "" };
    const clone = child.cloneNode(true) as HTMLElement;
    for (const hidden of Array.from(clone.querySelectorAll(".column"))) hidden.remove();
    const labelled = clone.querySelector<HTMLElement>("[title]");
    const title = (
      labelled?.getAttribute("title") ||
      clone.getAttribute("title") ||
      ""
    ).toLowerCase();
    const label = (clone.textContent || "").replace(/\s+/g, " ").trim();
    return { label, typeText: `${label} ${title}`.toLowerCase() };
  });
}

function formatByteCount(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes >= 10240 ? 0 : 1)} KiB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
}

function statusTone(value: string): "good" | "warn" | "danger" | "info" | "neutral" {
  const lower = value.toLowerCase();
  if (/^(completed|complete|active|enabled|success|shipped|paid|approved|done|pro|enterprise)$/.test(lower)) return "good";
  if (/^(pending|processing|queued|draft|warning|warn|trial|free)$/.test(lower)) return "warn";
  if (/^(cancelled|canceled|failed|error|disabled|inactive|rejected|blocked)$/.test(lower)) return "danger";
  if (/^(open|new|info|review|scheduled)$/.test(lower)) return "info";
  return "neutral";
}

function tsvCell(value: string): string {
  return value.replace(/[\t\r\n]+/g, " ").trim();
}

function cellCopyValue(cell: HTMLTableCellElement): string {
  if (cell.dataset.atCopyValue !== undefined) return cell.dataset.atCopyValue;
  const clone = cell.cloneNode(true) as HTMLElement;
  for (const extra of Array.from(
    clone.querySelectorAll("button, .at-json-pretty, .at-inline-actions, .at-text-toggle"),
  )) {
    extra.remove();
  }
  if (clone.classList.contains("at-value-empty")) return "";
  if (clone.classList.contains("at-value-null")) return "NULL";
  return (clone.textContent || "").trim();
}

function copyGlyphButton(className: string, label: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.tabIndex = -1;
  button.className = className;
  button.title = label;
  button.setAttribute("aria-label", label);
  button.innerHTML =
    '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<rect x="5" y="5" width="8" height="8" rx="1.5"></rect>' +
    '<path d="M3.5 10.5A1.5 1.5 0 0 1 2 9V3.5A1.5 1.5 0 0 1 3.5 2H9a1.5 1.5 0 0 1 1.5 1.5"></path>' +
    "</svg>";
  return button;
}

function enhanceDataCell(cell: HTMLTableCellElement, meta?: DataColumnMeta): void {
  if (cell.dataset.atEnhanced === "1") return;
  cell.dataset.atEnhanced = "1";

  // Adminer auto-linkifies URL/email-looking values. Keep foreign-key links
  // (relative Adminer URLs) clickable, but neutralize raw mailto/http values.
  for (const anchor of Array.from(cell.querySelectorAll<HTMLAnchorElement>("a[href]"))) {
    const href = anchor.getAttribute("href") || "";
    if (/^(mailto:|https?:\/\/|\/\/)/i.test(href)) {
      const fragment = document.createDocumentFragment();
      while (anchor.firstChild) fragment.appendChild(anchor.firstChild);
      anchor.replaceWith(fragment);
    }
  }

  const rawTrim = (cell.textContent || "").trim();
  const metaText = meta?.typeText || "";
  const label = meta?.label || "";
  const existingValue = cell.dataset.value;
  let copyValue = rawTrim;
  let skipCopyCache = false;

  const nullElement = cell.querySelector<HTMLElement>("i");
  const isNull = Boolean(
    nullElement && (nullElement.textContent || "").trim().toUpperCase() === "NULL",
  );

  if (isNull) {
    cell.classList.add("at-value-null");
    copyValue = "NULL";
    if (cell.dataset.value === undefined) cell.dataset.value = "";
  } else if (
    rawTrim === "" &&
    !cell.querySelector("input, textarea, select, button")
  ) {
    cell.classList.add("at-value-empty");
    const mark = document.createElement("span");
    mark.className = "at-empty-mark";
    mark.textContent = "\u2205";
    mark.title = t("Empty string");
    mark.setAttribute("aria-label", t("Empty string"));
    cell.replaceChildren(mark);
    copyValue = "";
    if (cell.dataset.value === undefined) cell.dataset.value = "";
  } else if (!cell.querySelector("input, textarea, select")) {
    const valueForEdit = existingValue ?? rawTrim;
    const isBool =
      /\bbool(ean)?\b|tinyint\(1\)/.test(metaText) || /^(is|has)_/.test(label.toLowerCase());
    const valueLower = rawTrim.toLowerCase();
    const isBoolValue =
      isBool && /^(0|1|true|false|yes|no)$/.test(valueLower);
    const isStatusColumn = /\benum\b/.test(metaText) || /^(status|state|tier)$/i.test(label);
    const isStatusValue =
      isStatusColumn &&
      rawTrim.length > 0 &&
      rawTrim.length <= 28 &&
      !/\s{2,}|\n/.test(rawTrim) &&
      !cell.querySelector("a");
    const blobMatch = /^(\d+)\s+bytes?$/i.exec(rawTrim);
    let parsedJson: unknown = null;
    let isJson = false;
    if (
      (/\bjson\b/.test(metaText) || Boolean(cell.querySelector("code.jush-json")) || /^[\[{]/.test(rawTrim)) &&
      (rawTrim.startsWith("{") || rawTrim.startsWith("["))
    ) {
      try {
        parsedJson = JSON.parse(rawTrim);
        isJson = true;
      } catch {
        isJson = false;
      }
    }

    if (isBoolValue) {
      cell.classList.add("at-value-bool");
      const truthy = valueLower === "1" || valueLower === "true" || valueLower === "yes";
      const pill = document.createElement("span");
      pill.className = `at-bool-pill ${truthy ? "at-bool-true" : "at-bool-false"}`;
      pill.textContent = truthy ? "true" : "false";
      cell.replaceChildren(pill);
      copyValue = rawTrim;
      if (cell.dataset.value === undefined) cell.dataset.value = valueForEdit;
    } else if (blobMatch) {
      const bytes = Number(blobMatch[1]);
      cell.classList.add("at-value-blob");
      const pill = document.createElement("span");
      pill.className = "at-blob-pill";
      pill.textContent = formatByteCount(bytes);
      pill.title = t("{count} bytes", { count: bytes });
      const downloadLink = cell.querySelector<HTMLAnchorElement>('a[href*="download="]');
      if (downloadLink) {
        downloadLink.replaceChildren(pill);
        cell.replaceChildren(downloadLink);
      } else {
        cell.replaceChildren(pill);
      }
      copyValue = rawTrim;
      if (cell.dataset.value === undefined) cell.dataset.value = valueForEdit;
    } else if (isStatusValue) {
      cell.classList.add("at-value-status");
      const badge = document.createElement("span");
      badge.className = "at-status-badge";
      badge.dataset.tone = statusTone(rawTrim);
      badge.textContent = rawTrim;
      cell.replaceChildren(badge);
      copyValue = rawTrim;
      if (cell.dataset.value === undefined) cell.dataset.value = valueForEdit;
    } else if (isJson && parsedJson !== null) {
      cell.classList.add("at-value-json");
      const source = document.createElement("span");
      source.className = "at-json-source";
      while (cell.firstChild) source.appendChild(cell.firstChild);
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "at-value-action at-json-toggle";
      toggle.textContent = "{ }";
      toggle.title = t("Expand JSON");
      toggle.setAttribute("aria-label", t("Expand JSON"));
      toggle.setAttribute("aria-expanded", "false");
      const pretty = document.createElement("pre");
      pretty.className = "at-json-pretty";
      pretty.textContent = JSON.stringify(parsedJson, null, 2);
      toggle.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const expanded = cell.classList.toggle("at-json-expanded");
        toggle.setAttribute("aria-expanded", expanded ? "true" : "false");
        const labelText = expanded ? t("Collapse JSON") : t("Expand JSON");
        toggle.title = labelText;
        toggle.setAttribute("aria-label", labelText);
      });
      cell.replaceChildren(source, toggle, pretty);
      copyValue = rawTrim;
      if (cell.dataset.value === undefined) cell.dataset.value = valueForEdit;
    } else {
      const truncatedLink = cell.querySelector<HTMLAnchorElement>(
        'a[data-onclick*="selectLoadText"], a[href*="text_length="]',
      );
      const lineCount = rawTrim.split("\n").length;
      const looksLikeUrlOrEmail =
        /^https?:\/\//i.test(rawTrim) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawTrim);
      if (truncatedLink) {
        cell.classList.add("at-value-long", "at-value-truncated");
        const expand = document.createElement("button");
        expand.type = "button";
        expand.className = "at-value-action at-text-toggle";
        expand.textContent = t("More");
        expand.title = t("Show full value");
        expand.setAttribute("aria-label", t("Show full value"));
        expand.setAttribute("aria-expanded", "false");
        expand.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          expand.disabled = true;
          expand.textContent = t("Loading\u2026");
          const url = new URL(location.href);
          url.searchParams.set("text_length", "");
          void fetch(url.href, { credentials: "same-origin" })
            .then((response) => (response.ok ? response.text() : Promise.reject(new Error("HTTP " + response.status))))
            .then((html) => {
              const doc = new DOMParser().parseFromString(html, "text/html");
              const fresh = cell.id ? doc.getElementById(cell.id) : null;
              const fullText = fresh ? (fresh.textContent || "").trim() : "";
              if (!fullText) throw new Error("full value unavailable");
              const copyChild = cell.querySelector(".at-copy-cell");
              cell.replaceChildren(document.createTextNode(fullText));
              if (copyChild) cell.appendChild(copyChild);
              cell.classList.remove("at-value-truncated", "at-value-long");
              cell.removeAttribute("data-at-copy-value");
              cell.dataset.atCopyValue = fullText;
              announce(t("Full value loaded"));
            })
            .catch(() => {
              expand.disabled = false;
              expand.textContent = t("More");
              announce(t("Could not load full value"));
            });
        });
        truncatedLink.replaceWith(expand);
        skipCopyCache = true;
      } else if (
        !looksLikeUrlOrEmail &&
        !cell.querySelector("a, button") &&
        (rawTrim.length > 64 || lineCount > 2)
      ) {
        cell.classList.add("at-value-long");
        const textWrap = document.createElement("span");
        textWrap.className = "at-cell-text";
        while (cell.firstChild) textWrap.appendChild(cell.firstChild);
        const toggle = document.createElement("button");
        toggle.type = "button";
        toggle.className = "at-value-action at-text-toggle";
        toggle.textContent = t("More");
        toggle.title = t("Show full value");
        toggle.setAttribute("aria-label", t("Show full value"));
        toggle.setAttribute("aria-expanded", "false");
        toggle.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          const expanded = cell.classList.toggle("at-text-expanded");
          toggle.setAttribute("aria-expanded", expanded ? "true" : "false");
          toggle.textContent = expanded ? t("Less") : t("More");
          const labelText = expanded ? t("Show less") : t("Show full value");
          toggle.title = labelText;
          toggle.setAttribute("aria-label", labelText);
        });
        cell.replaceChildren(textWrap, toggle);
        copyValue = rawTrim;
          skipCopyCache = true;
        if (cell.dataset.value === undefined) cell.dataset.value = valueForEdit;
      }
    }
  }

  if (!skipCopyCache) cell.dataset.atCopyValue = copyValue;

  const copyButton = copyGlyphButton("at-cell-action at-copy-cell", t("Copy cell value"));
  copyButton.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    void copyText(cellCopyValue(cell)).then((ok) => {
      announce(ok ? t("Copied cell value") : t("Copy failed"));
    });
  });
  cell.appendChild(copyButton);
}

function rowDataCells(row: HTMLTableRowElement): HTMLTableCellElement[] {
  return Array.from(row.children).filter(
    (cell): cell is HTMLTableCellElement =>
      cell instanceof HTMLTableCellElement && cell.id.startsWith("val["),
  );
}

function rowToTsv(row: HTMLTableRowElement): string {
  return rowDataCells(row).map((cell) => tsvCell(cellCopyValue(cell))).join("\t");
}

function installDataGridControls(
  table: HTMLTableElement,
  headerRow: HTMLTableRowElement | null,
  rows: HTMLTableRowElement[],
  headerMeta: DataColumnMeta[],
  resultForm: HTMLFormElement,
  hiddenColumns: Set<number>,
): void {
  const firstRow = rows[0];
  if (!headerRow || !firstRow) return;
  const firstRowCells = Array.from(firstRow.children);
  const dataIndexes: number[] = [];
  firstRowCells.forEach((cell, index) => {
    if (cell instanceof HTMLTableCellElement && cell.id.startsWith("val[")) dataIndexes.push(index);
  });
  const headers = Array.from(headerRow.children);
  const colElements: HTMLTableColElement[] = [];
  const dataColumns = dataIndexes.map((childIndex, order) => ({
    childIndex,
    label: headerMeta[childIndex]?.label || headers[childIndex]?.textContent?.trim() || t("Column {number}", { number: order + 1 }),
  }));

  const wrap = table.closest<HTMLElement>(".scrollable");
  const toolbar = document.createElement("div");
  toolbar.className = "at-data-toolbar";
  const hasRowSelection = Boolean(resultForm.querySelector('input[name="check[]"]'));
  let copySelected: HTMLButtonElement | null = null;

  if (hasRowSelection) {
    copySelected = document.createElement("button");
    copySelected.type = "button";
    copySelected.className = "at-copy-selected";
    copySelected.textContent = t("Copy selected as TSV");
    copySelected.title = t("Copy selected rows as tab-separated values");
    copySelected.disabled = true;
    const syncSelected = () => {
      if (copySelected) {
        copySelected.disabled = !resultForm.querySelector('input[name="check[]"]:checked');
      }
    };
    copySelected.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const selectedRows = Array.from(
        resultForm.querySelectorAll<HTMLInputElement>('input[name="check[]"]:checked'),
      )
        .map((input) => input.closest<HTMLTableRowElement>("tr"))
        .filter((row): row is HTMLTableRowElement => Boolean(row));
      if (!selectedRows.length) return;
      const headerLabels = dataColumns.map((column) => tsvCell(column.label));
      const lines = [headerLabels.join("\t"), ...selectedRows.map((row) => rowToTsv(row))];
      void copyText(lines.join("\n")).then((ok) => {
        announce(ok ? t("Copied selected rows as TSV") : t("Copy failed"));
      });
    });
    resultForm.addEventListener("change", syncSelected);
    toolbar.appendChild(copySelected);
  }

  if (dataColumns.length) {
    const details = document.createElement("details");
    details.className = "at-columns-menu";
    const summary = document.createElement("summary");
    summary.textContent = t("Columns");
    summary.title = t("Show or hide columns");
    const panel = document.createElement("div");
    panel.className = "at-columns-panel";
    for (const column of dataColumns) {
      const label = document.createElement("label");
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = true;
      checkbox.value = String(column.childIndex);
      checkbox.setAttribute("aria-label", t("Show column {name}", { name: column.label }));
      checkbox.addEventListener("change", () => {
        const hide = !checkbox.checked;
        if (hide) hiddenColumns.add(column.childIndex);
        else hiddenColumns.delete(column.childIndex);
        headerRow.children[column.childIndex]?.classList.toggle("at-col-hidden", hide);
        colElements[column.childIndex]?.classList.toggle("at-col-hidden", hide);
        for (const row of rows) {
          row.children[column.childIndex]?.classList.toggle("at-col-hidden", hide);
        }
      });
      const text = document.createElement("span");
      text.textContent = column.label;
      label.append(checkbox, text);
      panel.appendChild(label);
    }
    details.append(summary, panel);
    toolbar.appendChild(details);
  }

  const spacer = document.createElement("span");
  spacer.className = "at-toolbar-spacer";
  toolbar.appendChild(spacer);
  if (wrap?.parentNode) wrap.parentNode.insertBefore(toolbar, wrap);
  else table.parentNode?.insertBefore(toolbar, table);

  // Column resize handles. Sizing starts from measured widths so nothing jumps.
  const headerCells = Array.from(headerRow.children).filter(
    (cell): cell is HTMLTableCellElement => cell instanceof HTMLTableCellElement,
  );
  if (headerCells.length) {
    const colgroup = document.createElement("colgroup");
    const cols = headerCells.map(() => {
      const col = document.createElement("col");
      colgroup.appendChild(col);
      colElements.push(col);
      return col;
    });
    table.insertBefore(colgroup, table.firstChild);
    let widths: number[] | null = null;
    let tableWidth = 0;
    const ensureWidths = () => {
      if (widths) return;
      widths = headerCells.map((cell) => Math.max(48, Math.round(cell.getBoundingClientRect().width)));
      tableWidth = widths.reduce((sum, value) => sum + value, 0);
      table.style.tableLayout = "fixed";
      table.style.width = `${tableWidth}px`;
      cols.forEach((col, index) => {
        col.style.width = `${widths![index]}px`;
      });
    };
    const setColumnWidth = (index: number, nextWidth: number) => {
      ensureWidths();
      if (!widths) return;
      const width = Math.max(56, Math.round(nextWidth));
      const delta = width - widths[index];
      widths[index] = width;
      cols[index].style.width = `${width}px`;
      tableWidth += delta;
      table.style.width = `${Math.max(tableWidth, 160)}px`;
    };
    for (const [index, headerCell] of headerCells.entries()) {
      if (headerCell.classList.contains("check") || headerCell.classList.contains("at-row-actions-head")) continue;
      const resizer = document.createElement("span");
      resizer.className = "at-col-resizer";
      resizer.tabIndex = 0;
      resizer.setAttribute("role", "separator");
      resizer.setAttribute("aria-orientation", "vertical");
      resizer.setAttribute("aria-label", t("Resize column {name}", { name: headerMeta[index]?.label || String(index + 1) }));
      resizer.addEventListener("pointerdown", (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        ensureWidths();
        const startX = event.clientX;
        const startWidth = widths?.[index] ?? headerCell.getBoundingClientRect().width;
        table.classList.add("at-resizing");
        const onMove = (moveEvent: PointerEvent) => {
          setColumnWidth(index, startWidth + (moveEvent.clientX - startX));
        };
        const onUp = () => {
          table.classList.remove("at-resizing");
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerup", onUp);
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
      });
      resizer.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        event.stopPropagation();
        ensureWidths();
        const currentWidth = widths?.[index] ?? headerCell.getBoundingClientRect().width;
        setColumnWidth(index, currentWidth + (event.key === "ArrowRight" ? 12 : -12));
      });
      headerCell.appendChild(resizer);
    }
  }
}

function prepareDataFilterForm(form: HTMLFormElement): HTMLInputElement | null {
  form.classList.add("at-data-filter-form");

  const hiddenInputs = Array.from(
    form.querySelectorAll<HTMLInputElement>('input[type="hidden"]'),
  );
  const valueInput = form.querySelector<HTMLInputElement>('input[name="where[0][val]"]');
  const columnSelect = form.querySelector<HTMLSelectElement>('select[name="where[0][col]"]');
  const operatorSelect = form.querySelector<HTMLSelectElement>('select[name="where[0][op]"]');
  const submitInput = form.querySelector<HTMLInputElement>('input[type="submit"]');
  const fieldsets = Array.from(form.querySelectorAll<HTMLFieldSetElement>(":scope > fieldset"));

  const plainLegend = (fieldset: HTMLFieldSetElement, label: string): void => {
    const legend = fieldset.querySelector<HTMLElement>(":scope > legend");
    if (!legend) return;
    legend.textContent = label;
  };

  const advancedFields: HTMLFieldSetElement[] = [];
  let columnsFieldset: HTMLFieldSetElement | null = null;
  let sortFieldset: HTMLFieldSetElement | null = null;
  let lengthFieldset: HTMLFieldSetElement | null = null;
  let limitFieldset: HTMLFieldSetElement | null = null;

  for (const fieldset of fieldsets) {
    const body = fieldset.querySelector<HTMLElement>(":scope > div");
    if (!body) continue;
    if (body.id === "fieldset-select") {
      fieldset.classList.add("at-filter-select");
      plainLegend(fieldset, t("Columns"));
      body.classList.remove("hidden");
      for (const row of Array.from(body.children)) {
        if (!(row instanceof HTMLElement)) continue;
        row.classList.add("at-filter-select-row");
        for (const node of Array.from(row.childNodes)) {
          if (node.nodeType === Node.TEXT_NODE && /^[()\s]*$/.test(node.nodeValue || "")) {
            node.remove();
          }
        }
      }
      columnsFieldset = fieldset;
    } else if (body.id === "fieldset-sort") {
      fieldset.classList.add("at-filter-sort");
      plainLegend(fieldset, t("Sort"));
      body.classList.remove("hidden");
      sortFieldset = fieldset;
    } else if (fieldset.querySelector('input[name="text_length"]')) {
      fieldset.classList.add("at-filter-length");
      lengthFieldset = fieldset;
    } else if (fieldset.querySelector('input[name="limit"]')) {
      fieldset.classList.add("at-filter-limit");
      limitFieldset = fieldset;
    }
  }
  if (limitFieldset) advancedFields.push(limitFieldset);
  if (lengthFieldset) advancedFields.push(lengthFieldset);
  if (columnsFieldset) advancedFields.push(columnsFieldset);
  if (sortFieldset) advancedFields.push(sortFieldset);

  if (valueInput) {
    stripAdminerEvents(valueInput);
    valueInput.classList.add("at-search-input");
    valueInput.placeholder = t("Search\u2026");
    valueInput.setAttribute("aria-label", t("Search table"));
  }
  if (submitInput) {
    stripAdminerEvents(submitInput);
    submitInput.classList.add("at-search-submit");
    submitInput.value = t("Search");
    submitInput.setAttribute("aria-label", t("Search table"));
  }
  if (columnSelect) {
    stripAdminerEvents(columnSelect);
    const emptyColumn = columnSelect.querySelector<HTMLOptionElement>('option[value=""]');
    if (emptyColumn) emptyColumn.textContent = t("All columns");
  }
  if (operatorSelect) {
    stripAdminerEvents(operatorSelect);
    if (!valueInput?.value.trim() && (!columnSelect || columnSelect.value === "")) {
      const like = Array.from(operatorSelect.options).find((option) => option.value === "LIKE %%");
      if (like) operatorSelect.value = "LIKE %%";
    }
  }

  const morePanel = document.createElement("div");
  morePanel.className = "at-filter-more";
  morePanel.hidden = true;

  if (columnSelect || operatorSelect) {
    const pair = document.createElement("div");
    pair.className = "at-filter-pair";
    const addField = (labelText: string, control: HTMLElement): void => {
      const label = document.createElement("label");
      label.className = "at-filter-field";
      const caption = document.createElement("span");
      caption.textContent = labelText;
      label.append(caption, control);
      pair.appendChild(label);
    };
    if (columnSelect) addField(t("Column"), columnSelect);
    if (operatorSelect) addField(t("Operator"), operatorSelect);
    morePanel.appendChild(pair);
  }
  for (const fieldset of advancedFields) morePanel.appendChild(fieldset);

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "at-filter-more-toggle";
  toggle.textContent = t("Advanced");
  toggle.setAttribute("aria-expanded", "false");
  toggle.setAttribute("aria-label", t("Advanced table filters"));
  toggle.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    const open = morePanel.hidden;
    morePanel.hidden = !open;
    toggle.setAttribute("aria-expanded", open ? "true" : "false");
    toggle.classList.toggle("active", open);
    form.classList.toggle("at-filters-open", open);
  });

  const hiddenWrap = document.createElement("div");
  hiddenWrap.hidden = true;
  for (const input of hiddenInputs) hiddenWrap.appendChild(input);
  form.replaceChildren(hiddenWrap);
  if (valueInput) form.appendChild(valueInput);
  if (submitInput) {
    form.appendChild(submitInput);
  } else {
    const fallback = document.createElement("input");
    fallback.type = "submit";
    fallback.className = "at-search-submit";
    fallback.value = t("Search");
    form.appendChild(fallback);
  }
  form.appendChild(toggle);
  form.appendChild(morePanel);
  return valueInput;
}

function prepareDataPage(
  filterForm: HTMLFormElement,
  resultForm: HTMLFormElement,
  queryLine: HTMLElement | null,
  navigate: NavigateFn,
  addRowButton: HTMLAnchorElement | null,
  breadcrumb: HTMLElement | null,
): DataPageModel | null {
  const workspace = document.createElement("div");
  workspace.className = "at-data-workspace";
  resultForm.parentNode?.insertBefore(workspace, resultForm);
  const searchValue = prepareDataFilterForm(filterForm);
  if (addRowButton) addRowButton.classList.add("at-data-add-row");
  let searchToggle: HTMLButtonElement | null = null;

  if (breadcrumb) {
    const trail = document.createElement("span");
    trail.className = "at-breadcrumb-trail";
    while (breadcrumb.firstChild) trail.appendChild(breadcrumb.firstChild);
    breadcrumb.appendChild(trail);

    breadcrumb.appendChild(filterForm);
    breadcrumb.classList.add("at-data-breadcrumb");

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "at-table-search-toggle";
    toggle.title = t("Search table");
    toggle.setAttribute("aria-label", t("Search table"));
    toggle.setAttribute("aria-expanded", "false");
    toggle.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const open = !breadcrumb.classList.contains("at-search-open");
      breadcrumb.classList.toggle("at-search-open", open);
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) {
        requestAnimationFrame(() => {
          searchValue?.focus();
          searchValue?.select();
        });
      }
    });

    searchValue?.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        breadcrumb.classList.remove("at-search-open");
        toggle.setAttribute("aria-expanded", "false");
      }
    });
    breadcrumb.appendChild(toggle);
    if (addRowButton) breadcrumb.appendChild(addRowButton);
    searchToggle = toggle;
  } else {
    if (addRowButton) filterForm.appendChild(addRowButton);
    resultForm.parentNode?.insertBefore(filterForm, workspace);
  }
  queryLine?.remove();
  resultForm.classList.add("at-result-form");
  workspace.appendChild(resultForm);

  const loadMoreLink = resultForm.querySelector<HTMLAnchorElement>("a.loadmore");
  const loadMoreHref = loadMoreLink?.getAttribute("href") || "";
  for (const link of Array.from(resultForm.querySelectorAll<HTMLAnchorElement>("a.loadmore"))) {
    const paragraph = link.closest("p");
    if (paragraph) paragraph.remove();
    else link.remove();
  }

  for (const paragraph of Array.from(resultForm.querySelectorAll("p"))) {
    if (!paragraph.querySelector('a[href="#import"]')) continue;
    // Adminer puts the result form's hidden CSRF token inside/near the Import
    // paragraph; keep all hidden inputs when removing the inline Import UI.
    for (const hidden of Array.from(paragraph.querySelectorAll<HTMLInputElement>('input[type="hidden"]'))) {
      resultForm.appendChild(hidden);
    }
    paragraph.remove();
  }

  let footer = resultForm.querySelector<HTMLElement>(".footer");
  let parsedTotalRows: number | null = null;
  let exportFieldset: HTMLFieldSetElement | null = null;
  if (footer) {
    const wholeResult = footer.querySelector<HTMLInputElement>('input[name="all"]')?.closest("label");
    const totalMatch = (wholeResult?.textContent || "").match(/([0-9][0-9,]*)\s+rows?/i);
    if (totalMatch) {
      const parsed = Number(totalMatch[1].replace(/,/g, ""));
      if (Number.isFinite(parsed)) parsedTotalRows = parsed;
    }
  }
  if (footer) {
    const allInput = footer.querySelector<HTMLInputElement>('input[name="all"]');
    const saveInput = footer.querySelector<HTMLInputElement>("#save");
    let kept = 0;
    let keptFieldset: HTMLFieldSetElement | null = null;
    for (const fieldset of Array.from(footer.querySelectorAll("fieldset"))) {
      if (
        fieldset.querySelector(
          'input[name="edit"], input[name="clone"], input[name="delete"]',
        )
      ) {
        kept++;
        keptFieldset = fieldset;
      } else if (fieldset.querySelector('input[name="export"]')) {
        exportFieldset = fieldset;
      } else {
        fieldset.remove();
      }
    }
    if (exportFieldset) {
      exportFieldset.classList.add("at-data-export");
      const legend = exportFieldset.querySelector("legend");
      const exportCount = legend?.querySelector<HTMLElement>("#selected2") || null;
      if (legend) {
        legend.classList.add("at-data-export-legend");
        const title = document.createElement("span");
        title.className = "at-data-export-title";
        title.textContent = t("Export");
        legend.replaceChildren(title);
        if (exportCount) {
          legend.append(document.createTextNode(" "));
          legend.appendChild(exportCount);
        }
      }
      const exportControls = exportFieldset.querySelector<HTMLElement>(":scope > div");
      if (exportControls) {
        exportControls.classList.add("at-data-export-controls");
        exportControls.classList.remove("hidden");
        exportControls.hidden = false;
        for (const input of Array.from(exportControls.querySelectorAll<HTMLInputElement>('input[type="submit"][name="export"]'))) {
          input.title = t("Export selected rows");
        }
      }
    }
    if (kept) {
      footer.classList.add("at-result-footer");
      if (allInput) {
        // Adminer's row-check handler clicks input[name=all] to recalculate
        // Selected (N) and enable/disable the bulk actions.
        allInput.hidden = true;
        allInput.classList.add("at-native-hidden");
        resultForm.appendChild(allInput);
      }
      if (keptFieldset) {
        const legend = keptFieldset.querySelector("legend");
        if (legend?.firstChild?.nodeType === Node.TEXT_NODE) {
          legend.firstChild.nodeValue = (legend.firstChild.nodeValue || "").replace(
            "Selected",
            "Selected rows",
          );
        }
        for (const action of Array.from(
          keptFieldset.querySelectorAll<HTMLInputElement>(
            'input[type="submit"][name="edit"], input[type="submit"][name="clone"], input[type="submit"][name="delete"]',
          ),
        )) {
          const name = action.name || "row";
          const label =
            name === "edit"
              ? t("Edit")
              : name === "clone"
                ? t("Clone")
                : name === "delete"
                  ? t("Delete")
                  : name;
          action.title = `${label} — ${t("Selected rows")}`;
        }
        const selectedCount = keptFieldset.querySelector<HTMLElement>("#selected");
        if (selectedCount) {
          const footerEl = footer;
          const exportSelectedCount =
            exportFieldset?.querySelector<HTMLElement>("#selected2") || null;
          const syncSelectedVisibility = (): void => {
            const label = (selectedCount.textContent || "").trim();
            const hasSelection = Boolean(label) && label !== "(0)" && label !== "0";
            keptFieldset.hidden = !hasSelection;
            footerEl.hidden = !hasSelection;
            if (
              exportSelectedCount &&
              (exportSelectedCount.textContent || "").trim() !== label
            ) {
              exportSelectedCount.textContent = label;
            }
          };
          syncSelectedVisibility();
          const observer = new MutationObserver(syncSelectedVisibility);
          observer.observe(selectedCount, { childList: true, characterData: true, subtree: true });
        }
      }
      if (saveInput) {
        // Keep Adminer's native #save inside the result form (hidden) so its
        // inline editor can still enable it; the visible per-cell actions
        // submit through the same endpoint via temporary forms.
        saveInput.classList.add("at-native-hidden");
        saveInput.value = t("Save changes");
        saveInput.hidden = true;
        saveInput.tabIndex = -1;
        resultForm.appendChild(saveInput);
      }
    } else {
      footer.remove();
      footer = null;
      for (const checkbox of Array.from(
        resultForm.querySelectorAll<HTMLInputElement>('input[name="check[]"], input#all-page'),
      )) {
        checkbox.remove();
      }
    }
  }

  const table = resultForm.querySelector<HTMLTableElement>("#table");
  if (!table || !table.querySelector('tbody td[id^="val["]')) {
    const message = resultForm.querySelector<HTMLElement>(".message");
    if (message) {
      message.classList.add("at-data-empty");
      if (/^No rows\.?$/i.test((message.textContent || "").trim())) {
        message.textContent = t("No rows in this table.");
      }
    }
    return null;
  }

  table.classList.add("at-data-grid");
  const hasRowSelection = Boolean(resultForm.querySelector('input[name="check[]"]'));
  table.dataset.atHasCheck = hasRowSelection ? "1" : "0";
  if (!hasRowSelection) table.classList.add("at-no-check");
  const wrap = table.closest<HTMLElement>(".scrollable");
  wrap?.classList.add("at-data-grid-wrap");
  const headerRow = table.querySelector<HTMLTableRowElement>("thead tr");
  const headerMeta = readDataColumnMeta(headerRow);
  const hiddenColumns = new Set<number>();
  const rows = Array.from(table.querySelectorAll<HTMLTableRowElement>("tbody tr"));
  const decorateDataRow = (row: HTMLTableRowElement): void => {
    if (row.dataset.atDecorated === "1") return;
    row.dataset.atDecorated = "1";
    if (!hasRowSelection) {
      for (const input of Array.from(
        row.querySelectorAll<HTMLInputElement>('input[name="check[]"], input#all-page'),
      )) {
        input.remove();
      }
    }
    const checkboxCell = row.querySelector<HTMLTableCellElement>("td:first-child");
    if (checkboxCell) checkboxCell.classList.add("at-check-cell");
    const edit = row.querySelector<HTMLAnchorElement>("a.edit");
    const href = edit?.getAttribute("href") || "";
    let firstData = true;
    const cells = Array.from(row.children);
    for (const [childIndex, cell] of cells.entries()) {
      if (!(cell instanceof HTMLTableCellElement)) continue;
      if (!cell.id.startsWith("val[")) continue;
      cell.classList.add("at-data-cell");
      if (hiddenColumns.has(childIndex)) cell.classList.add("at-col-hidden");
      if (firstData) {
        cell.classList.add("at-sticky-first");
        firstData = false;
      }
      if (href) {
        cell.setAttribute("data-at-edit-href", href);
        cell.tabIndex = 0;
        syncEditHint(cell);
      } else {
        cell.removeAttribute("title");
        cell.removeAttribute("data-at-edit-href");
        cell.removeAttribute("tabindex");
      }
      enhanceDataCell(cell, headerMeta[childIndex]);
    }
    const actionCell = document.createElement("td");
    actionCell.className = "at-row-actions";
    const copyRow = copyGlyphButton("at-copy-row", t("Copy row as TSV"));
    copyRow.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      void copyText(rowToTsv(row)).then((ok) => {
        announce(ok ? t("Copied row as TSV") : t("Copy failed"));
      });
    });
    actionCell.appendChild(copyRow);
    row.appendChild(actionCell);
  };
  rows.forEach((row) => decorateDataRow(row));
  if (headerRow && rows[0]) {
    const headerCells = Array.from(headerRow.children);
    const dataCells = Array.from(rows[0].children);
    headerCells.forEach((headerCell, index) => {
      if (!(headerCell instanceof HTMLElement)) return;
      const dataCell = dataCells[index];
      if (dataCell instanceof HTMLElement) {
        for (const cls of ["number", "date", "datetime"]) {
          if (dataCell.classList.contains(cls)) headerCell.classList.add(cls);
        }
      }
    });
    const actionHead = document.createElement("th");
    actionHead.className = "at-row-actions-head";
    actionHead.scope = "col";
    actionHead.setAttribute("aria-label", t("Row actions"));
    headerRow.appendChild(actionHead);
    const firstDataIndex = dataCells.findIndex(
      (cell) => cell instanceof HTMLTableCellElement && cell.id.startsWith("val["),
    );
    const firstHeader = firstDataIndex >= 0 ? headerRow.children[firstDataIndex] : null;
    if (firstHeader instanceof HTMLElement) firstHeader.classList.add("at-sticky-first");
  }
  installDataGridControls(table, headerRow, rows, headerMeta, resultForm, hiddenColumns);
  setupDataCellNavigation(table, resultForm, navigate);

  const totalRows = Math.max(parsedTotalRows ?? rows.length, rows.length);
  let nextPageUrl: string | null = null;
  if (loadMoreHref) {
    try {
      const loadUrl = new URL(loadMoreHref, location.href);
      if (!loadUrl.searchParams.has("page")) loadUrl.searchParams.set("page", "1");
      nextPageUrl = loadUrl.href;
    } catch {
      nextPageUrl = null;
    }
  }
  let ensurePromise: Promise<number> | null = null;
  const ensureRows = (needed: number): Promise<number> => {
    const target = Math.min(needed, totalRows);
    if (rows.length >= target || !nextPageUrl) return Promise.resolve(rows.length);
    if (ensurePromise) return ensurePromise.then(() => ensureRows(needed));
    const run = async (): Promise<number> => {
      while (rows.length < Math.min(needed, totalRows) && nextPageUrl) {
        const currentUrl = nextPageUrl;
        const url = new URL(currentUrl, location.href);
        const page = Number(url.searchParams.get("page") || "1");
        const following = new URL(url.href);
        following.searchParams.set("page", String(page + 1));
        const fetched = await fetchPage(currentUrl);
        if (!fetched.ok || !fetched.html) {
          nextPageUrl = null;
          break;
        }
        const doc = new DOMParser().parseFromString(fetched.html, "text/html");
        const fetchedRows = Array.from(doc.querySelectorAll<HTMLTableRowElement>("#table tbody tr"));
        if (!fetchedRows.length) {
          nextPageUrl = null;
          break;
        }
        const tbody = table.tBodies[0];
        for (const sourceRow of fetchedRows) {
          const row = document.importNode(sourceRow, true);
          row.hidden = true;
          tbody?.appendChild(row);
          decorateDataRow(row);
          rows.push(row);
        }
        nextPageUrl = rows.length >= totalRows ? null : following.href;
      }
      return rows.length;
    };
    ensurePromise = run().finally(() => {
      ensurePromise = null;
    });
    return ensurePromise;
  };

  const paginationHost = document.createElement("div");
  paginationHost.className = "at-pagination-host";
  if (footer && footer.parentNode === resultForm) {
    resultForm.insertBefore(paginationHost, footer);
  } else {
    resultForm.appendChild(paginationHost);
  }
  void searchToggle;
  return { resultForm, rows, totalRows, ensureRows, paginationHost };
}

function prepareDataErrorPage(
  filterForm: HTMLFormElement,
  queryLine: HTMLElement | null,
  content: HTMLElement,
): void {
  const workspace = document.createElement("div");
  workspace.className = "at-data-error-workspace";
  filterForm.replaceWith(workspace);
  queryLine?.remove();
  for (const child of Array.from(content.children)) {
    if (!(child instanceof HTMLElement) || child === workspace) continue;
    if (child.classList.contains("error") || child.classList.contains("message")) {
      workspace.appendChild(child);
    }
  }
}

function prepareTablePage(
  content: HTMLElement,
  breadcrumb: HTMLElement | null,
  navigate: NavigateFn,
): { kind: "data" | "structure" | "generic"; dataPage: DataPageModel | null; structurePage: StructurePageModel | null } | null {
  const actionBar = directChildren<HTMLElement>(content, "p.links")[0] || null;
  if (!actionBar) return null;
  const links = Array.from(actionBar.querySelectorAll<HTMLAnchorElement>(":scope > a"));
  if (!links.length) return null;
  let selectLink: HTMLAnchorElement | null = null;
  let structureLink: HTMLAnchorElement | null = null;
  let addRowLink: HTMLAnchorElement | null = null;
  for (const link of links) {
    const href = link.getAttribute("href") || "";
    if (!selectLink && /[?&]select=/.test(href)) selectLink = link;
    else if (!structureLink && /[?&]table=/.test(href)) structureLink = link;
    else if (!addRowLink && /[?&]edit=/.test(href)) addRowLink = link;
  }
  if (!selectLink && !structureLink) return null;

  const addRowHref = addRowLink?.getAttribute("href") || "";
  const addRowButton = addRowHref ? createActionRowButton(addRowHref) : null;

  const heading = directChildren<HTMLElement>(content, "h2")[0] || null;
  heading?.remove();
  actionBar.remove();

  const structurePage = prepareStructurePage(content);
  if (structurePage) {
    if (addRowButton) breadcrumb?.appendChild(addRowButton);
    return { kind: "structure", dataPage: null, structurePage };
  }

  let filterForm: HTMLFormElement | null = null;
  let resultForm: HTMLFormElement | null = null;
  let queryLine: HTMLElement | null = null;
  for (const child of Array.from(content.children)) {
    if (!(child instanceof HTMLElement)) continue;
    if (child.tagName === "FORM" && child.id === "form") {
      filterForm = child as HTMLFormElement;
    } else if (child.tagName === "P" && child.querySelector(":scope > code.sql")) {
      queryLine = child;
    } else if (
      child.tagName === "FORM" &&
      (child.getAttribute("method") || "").toLowerCase() === "post" &&
      (child.querySelector("#table") || child.querySelector(".footer") || child.querySelector(".message"))
    ) {
      resultForm = child as HTMLFormElement;
    }
  }
  if (filterForm && resultForm) {
    const dataPage = prepareDataPage(
      filterForm,
      resultForm,
      queryLine,
      navigate,
      addRowButton,
      breadcrumb,
    );
    return { kind: "data", dataPage, structurePage: null };
  }
  if (filterForm) {
    for (const action of Array.from(breadcrumb?.querySelectorAll(".at-breadcrumb-add-row") || [])) {
      action.remove();
    }
    prepareDataErrorPage(filterForm, queryLine, content);
    return { kind: "data", dataPage: null, structurePage: null };
  }
  return { kind: "generic", dataPage: null, structurePage: null };
}

function prepareEditFormPage(content: HTMLElement): boolean {
  const form = content.querySelector<HTMLFormElement>('form#form[method="post"]');
  if (!form || !form.querySelector("table.layout") || !form.querySelector('input[name="save"]')) {
    return false;
  }
  if (form.querySelector('input[name^="fields["][name$="][field]"]')) return false;
  form.classList.add("at-edit-form");
  for (const h2 of directChildren<HTMLElement>(content, "h2")) h2.remove();
  for (const select of Array.from(form.querySelectorAll<HTMLSelectElement>("table.layout select"))) {
    for (const option of Array.from(select.options)) {
      if (option.value === "" && !(option.textContent || "").trim()) {
        option.textContent = t("Value");
        break;
      }
    }
  }
  return true;
}

function prepareCreateTable(content: HTMLElement): void {
  const params = new URLSearchParams(location.search);
  if (params.has("table") || !params.has("create")) return;
  const isNewTable = params.get("create") === "";
  const form = content.querySelector<HTMLFormElement>("form#form") || document.getElementById("form");
  if (!(form instanceof HTMLFormElement) || form.dataset.atCreateReady === "1") return;
  if (!form.querySelector('input[name^="fields["][name$="][field]"]')) return;
  form.dataset.atCreateReady = "1";
  form.classList.add("at-create-form");
  for (const h2 of directChildren<HTMLElement>(content, "h2")) h2.remove();
  const submitRow = Array.from(form.children).find(
    (child): child is HTMLParagraphElement =>
      child instanceof HTMLParagraphElement &&
      Boolean(child.querySelector('input[type="submit"]')) &&
      !child.querySelector('input[name="name"]'),
  );
  if (submitRow) form.appendChild(submitRow);
  const engine = form.querySelector<HTMLSelectElement>('select[name="Engine"]');
  if (engine) {
    const innodb = Array.from(engine.options).find((option) => {
      const value = (option.value || "").trim().toLowerCase();
      const text = (option.textContent || "").trim().toLowerCase();
      return value === "innodb" || text === "innodb" || text.startsWith("innodb ");
    });
    if (innodb) {
      innodb.value = "InnoDB";
      innodb.textContent = t("InnoDB (MySQL default)");
    }
    const selected = Array.from(engine.options).some((option) => option.value === engine.value);
    if (innodb && (!engine.value || !selected)) engine.value = "InnoDB";
  }
  if (!isNewTable) return;
  const hint = document.createElement("p");
  hint.className = "at-create-hint";
  hint.textContent = t(
    "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.",
  );
  form.insertBefore(hint, form.firstChild);
  const error = document.createElement("p");
  error.id = "at-create-column-error";
  error.className = "at-create-error";
  error.setAttribute("role", "alert");
  error.hidden = true;
  form.insertBefore(error, hint.nextSibling);
  form.addEventListener(
    "submit",
    (event) => {
      if (engine && !engine.value) engine.value = "InnoDB";
      const inputs = Array.from(
        form.querySelectorAll<HTMLInputElement>('input[name^="fields["][name$="][field]"]'),
      );
      const hasColumn = inputs.some((input) => input.value.trim() !== "");
      if (!hasColumn) {
        event.preventDefault();
        event.stopImmediatePropagation();
        error.textContent = t("Add at least one column name before saving the table.");
        error.hidden = false;
        inputs[0]?.focus();
      }
    },
    true,
  );
}

function prepareImportPage(content: HTMLElement): void {
  const params = new URLSearchParams(location.search);
  if (!params.has("import")) return;
  const form =
    content.querySelector<HTMLFormElement>('form[enctype="multipart/form-data"]') ||
    content
      .querySelector<HTMLInputElement>('input[name="sql_file[]"]')
      ?.closest<HTMLFormElement>("form") ||
    null;
  if (!(form instanceof HTMLFormElement)) return;
  form.classList.add("at-import-form");
  for (const h2 of directChildren<HTMLElement>(content, "h2")) h2.remove();

  // The upstream server-side import file is not available in panel usage and
  // only adds a confusing dead control.
  for (const fieldset of Array.from(form.querySelectorAll<HTMLFieldSetElement>(":scope > fieldset"))) {
    if (fieldset.querySelector('input[name="webfile"]')) fieldset.remove();
  }

  // Keep the primary action on a consistent bottom-centered row.
  const execute = form.querySelector<HTMLInputElement>(
    'input[type="submit"][value="Execute"]',
  );
  if (execute && !form.querySelector(":scope > .at-import-actions input[value='Execute']")) {
    const actions = document.createElement("p");
    actions.className = "at-form-actions at-import-actions";
    actions.appendChild(execute);
    form.appendChild(actions);
  }

  // Adminer prints a green "N queries executed OK" summary even when the
  // import failed and produced an error alert. Keep only the error in that
  // case so the result has a single clear signal.
  const children = Array.from(content.children).filter(
    (child): child is HTMLElement => child instanceof HTMLElement,
  );
  if (children.some((child) => child.classList.contains("error"))) {
    for (const message of children) {
      if (message.classList.contains("message")) message.remove();
    }
  }

  // Long imported statements are clipped to a single line by default; give
  // each one an explicit expand/collapse control.
  for (const pre of children) {
    if (pre.tagName !== "PRE" || !pre.id.startsWith("sql-") || pre.dataset.atQueryReady === "1") {
      continue;
    }
    pre.dataset.atQueryReady = "1";
    const wrapper = document.createElement("div");
    wrapper.className = "at-query-block";
    pre.parentNode?.insertBefore(wrapper, pre);
    wrapper.appendChild(pre);
    const toolbar = document.createElement("div");
    toolbar.className = "at-query-toolbar";
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "at-query-expand";
    toggle.textContent = t("Expand full query");
    toggle.setAttribute("aria-expanded", "false");
    toggle.addEventListener("click", () => {
      const expanded = wrapper.classList.toggle("expanded");
      toggle.setAttribute("aria-expanded", expanded ? "true" : "false");
      toggle.textContent = expanded ? t("Collapse query") : t("Expand full query");
    });
    toolbar.appendChild(toggle);
    wrapper.appendChild(toolbar);
  }
}


function prepareLoginForm(content: HTMLElement): void {
  const form =
    content.querySelector<HTMLFormElement>("form#login") ||
    content.querySelector<HTMLFormElement>(
      'form:has(input[name="auth[username]"]), form:has(input[name="auth[password]"])',
    ) ||
    content.querySelector<HTMLFormElement>("form[method='post']");
  if (!form) return;

  const errorEl = content.querySelector<HTMLElement>(".error, .message");
  if (errorEl) {
    errorEl.setAttribute("role", "alert");
    if (!errorEl.id) errorEl.id = "at-login-error";
  } else if (form.querySelector(".error")) {
    const inlineError = form.querySelector<HTMLElement>(".error");
    inlineError?.setAttribute("role", "alert");
  }
  const errorId = errorEl?.id || "";

  const password = form.querySelector<HTMLInputElement>(
    'input[name="auth[password]"], input[type="password"]',
  );
  if (password) {
    const wrapper = document.createElement("div");
    wrapper.className = "at-password-field";
    password.parentNode?.insertBefore(wrapper, password);
    wrapper.appendChild(password);

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "at-password-toggle";
    toggle.textContent = t("Show");
    toggle.title = t("Show password");
    toggle.setAttribute("aria-label", t("Show password"));
    toggle.setAttribute("aria-pressed", "false");
    toggle.addEventListener("click", (event) => {
      event.preventDefault();
      const showing = password.type === "text";
      password.type = showing ? "password" : "text";
      const label = showing ? t("Show password") : t("Hide password");
      toggle.textContent = showing ? t("Show") : t("Hide");
      toggle.title = label;
      toggle.setAttribute("aria-label", label);
      toggle.setAttribute("aria-pressed", showing ? "false" : "true");
      password.focus();
    });
    wrapper.appendChild(toggle);

    const capsHint = document.createElement("div");
    capsHint.className = "at-capslock-hint";
    capsHint.setAttribute("role", "status");
    capsHint.setAttribute("aria-live", "polite");
    capsHint.hidden = true;
    capsHint.textContent = t("Caps Lock is on");
    wrapper.parentNode?.insertBefore(capsHint, wrapper.nextSibling);

    const syncCaps = (event: KeyboardEvent) => {
      const caps = typeof event.getModifierState === "function" && event.getModifierState("CapsLock");
      capsHint.hidden = !caps;
    };
    password.addEventListener("keydown", syncCaps);
    password.addEventListener("keyup", syncCaps);
    password.addEventListener("blur", () => {
      capsHint.hidden = true;
    });
  }

  for (const field of Array.from(
    form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input, select, textarea"),
  )) {
    if (field.type === "hidden" || field.type === "submit") continue;
    if (!field.hasAttribute("aria-label") && !field.hasAttribute("aria-labelledby")) {
      const label = field.closest("label");
      if (label) {
        if (!field.id) field.id = `at-login-field-${Math.random().toString(36).slice(2, 8)}`;
        const span = label.querySelector("span");
        if (span && !span.id) span.id = `${field.id}-label`;
        if (span) field.setAttribute("aria-labelledby", span.id);
      } else if (field.name) {
        field.setAttribute("aria-label", field.name.replace(/^auth\[|\]$/g, ""));
      }
    }
    if (errorId) {
      const described = (field.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean);
      if (!described.includes(errorId)) {
        described.push(errorId);
        field.setAttribute("aria-describedby", described.join(" "));
      }
    }
  }
}

function prepareSqlPage(content: HTMLElement): void {
  const params = new URLSearchParams(location.search);
  if (!params.has("sql") || params.has("import")) return;
  const forms = directChildren<HTMLFormElement>(content, "form");
  const form = forms.find(
    (candidate) =>
      candidate.method === "post" &&
      Boolean(candidate.querySelector(".sqlarea, textarea[name='query']")),
  );
  for (const pre of directChildren<HTMLElement>(content, "pre")) {
    if (pre.id.startsWith("sql-")) pre.classList.add("at-result-query");
  }
  for (const resultForm of forms) {
    if (resultForm === form) continue;
    if (resultForm.querySelector(":scope > p.sql-footer")) {
      resultForm.classList.add("at-sql-result-form");
    }
  }
  if (!form) return;
  form.classList.add("at-sql-form", "at-edit-form");
  for (const fieldset of Array.from(directChildren<HTMLFieldSetElement>(form, "fieldset"))) {
    const legend = (fieldset.querySelector(":scope > legend")?.textContent || "").trim();
    if (/^history$/i.test(legend)) {
      if (isSectionHidden("sql-history")) fieldset.remove();
      else fieldset.classList.add("at-form-section", "at-sql-history");
      continue;
    }
    fieldset.classList.add("at-form-section");
  }
  const editorRow = directChildren<HTMLParagraphElement>(form, "p").find((child) =>
    Boolean(child.querySelector(".sqlarea")),
  );
  editorRow?.classList.add("at-sql-editor");
  const queryInput = form.querySelector<HTMLTextAreaElement>('textarea[name="query"]');
  if (queryInput) {
    queryInput.classList.add("at-sql-input");
    queryInput.placeholder = t("Enter SQL command\u2026");
    queryInput.setAttribute("aria-label", t("SQL command"));
    if (queryInput.dataset.atSqlInput !== "1") {
      queryInput.dataset.atSqlInput = "1";
      queryInput.addEventListener("keydown", (event) => {
        if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
          event.preventDefault();
          if (typeof form.requestSubmit === "function") form.requestSubmit();
          else form.submit();
        }
      });
    }
  }
  const actionRow = directChildren<HTMLParagraphElement>(form, "p").find((child) =>
    Boolean(child.querySelector('input[type="submit"]')),
  );
  if (actionRow) {
    actionRow.classList.add("at-sql-actions", "at-form-actions");
    form.appendChild(actionRow);
  }
}

function prepareExportPage(content: HTMLElement): void {
  const params = new URLSearchParams(location.search);
  if (!params.has("dump") && !params.has("export")) return;
  const form = directChildren<HTMLFormElement>(content, "form").find(
    (candidate) =>
      candidate.method === "post" &&
      Boolean(
        candidate.querySelector(
          'select[name="format"], select[name="data_style"], input[name="format"], input[name="output"]',
        ),
      ),
  );
  if (!form) return;
  form.classList.add("at-export-form", "at-edit-form");
  const layout = form.querySelector<HTMLTableElement>(":scope > table.layout");
  layout?.classList.add("at-export-layout");
  for (const table of Array.from(form.querySelectorAll<HTMLTableElement>(":scope > table"))) {
    if (table === layout) continue;
    table.classList.add("at-export-tables");
  }
  const normalizeRows = (): void => {
    for (const span of Array.from(form.querySelectorAll<HTMLElement>('span[id^="Rows-"]'))) {
      const text = formatRowCount(span.textContent);
      if (text && span.textContent !== text) span.textContent = text;
    }
  };
  normalizeRows();
  if (form.dataset.atRowsObserved !== "1") {
    form.dataset.atRowsObserved = "1";
    // Adminer refreshes these row counts asynchronously via script=db.
    const observer = new MutationObserver(() => normalizeRows());
    observer.observe(form, { childList: true, subtree: true, characterData: true });
  }
  const actionRow = directChildren<HTMLParagraphElement>(form, "p").find((child) =>
    Boolean(child.querySelector('input[type="submit"]')),
  );
  if (actionRow) {
    actionRow.classList.add("at-export-actions", "at-form-actions");
    form.appendChild(actionRow);
  }
}

function prepareGenericForms(content: HTMLElement): void {
  for (const form of directChildren<HTMLFormElement>(content, "form")) {
    const privilegesForm = Boolean(
      form.querySelector('input[name="user"]') && form.querySelector('input[name="host"]'),
    );
    if (form.method !== "post" && !privilegesForm) continue;
    if (
      form.id === "jump-form" ||
      form.classList.contains("at-edit-form") ||
      form.classList.contains("at-create-form") ||
      form.classList.contains("at-import-form") ||
      form.classList.contains("at-sql-form") ||
      form.classList.contains("at-export-form")
    ) {
      continue;
    }
    if (!form.querySelector("input, select, textarea, button")) continue;
    form.classList.add("at-generic-form", "at-edit-form");
    if (privilegesForm) form.classList.add("at-privileges-form");
    if (form.querySelector(":scope > p.sql-footer")) form.classList.add("at-sql-result-form");

    for (const fieldset of directChildren<HTMLFieldSetElement>(form, "fieldset")) {
      fieldset.classList.add("at-form-section");
    }
    const resultFooter = directChildren<HTMLParagraphElement>(form, "p").find((child) =>
      child.classList.contains("sql-footer"),
    );
    if (resultFooter) {
      resultFooter.classList.add("at-result-footer");
      for (const node of Array.from(resultFooter.childNodes)) {
        if (node.nodeType === Node.TEXT_NODE && (node.nodeValue || "").trim() === ",") {
          node.remove();
        }
      }
    }
    for (const paragraph of directChildren<HTMLParagraphElement>(form, "p")) {
      if (paragraph.querySelector(".sqlarea")) paragraph.classList.add("at-code-row");
    }

    // Collect the primary form actions before wrapping any tables. Upstream
    // renders each view's save/submit button at a different nesting depth.
    const controlSelector = privilegesForm
      ? ':scope > input[type="submit"], :scope > button[type="submit"], :scope > p > input[type="submit"], :scope > p > button[type="submit"], :scope > table input[type="submit"]'
      : ':scope > input[type="submit"], :scope > button[type="submit"], :scope > p > input[type="submit"], :scope > p > button[type="submit"]';
    const controls = Array.from(
      form.querySelectorAll<HTMLInputElement | HTMLButtonElement>(controlSelector),
    ).filter(
      (control) =>
        !control.hidden &&
        !control.closest("fieldset") &&
        !control.closest(".scrollable") &&
        (!control.closest("table") || privilegesForm),
    );
    const unique = new Map<string, HTMLInputElement | HTMLButtonElement>();
    for (const control of controls) {
      const name = control.getAttribute("name") || "";
      const value =
        control instanceof HTMLInputElement ? control.value : (control.textContent || "").trim();
      const key = `${control.tagName}:${name}:${value}`;
      const previous = unique.get(key);
      if (previous) previous.remove();
      unique.set(key, control);
    }
    const actionControls = Array.from(unique.values());
    if (actionControls.length) {
      const actions = document.createElement("p");
      actions.className = "at-form-actions at-generic-actions";
      for (const control of actionControls) actions.appendChild(control);
      form.appendChild(actions);
    }

    const foreignTable = Array.from(form.querySelectorAll<HTMLTableElement>("table")).find(
      (table) => Boolean(table.querySelector('select[name^="source["], select[name^="target["]')),
    );
    foreignTable?.classList.add("at-foreign-grid");

    for (const child of Array.from(form.children)) {
      if (child instanceof HTMLDivElement && child.classList.contains("scrollable")) {
        child.classList.add("at-form-table-wrap");
      } else if (child instanceof HTMLTableElement && !child.classList.contains("layout")) {
        child.classList.add("at-form-table");
        const wrapper = document.createElement("div");
        wrapper.className = "scrollable at-form-table-wrap";
        child.parentNode?.insertBefore(wrapper, child);
        wrapper.appendChild(child);
      }
    }

    for (const paragraph of directChildren<HTMLParagraphElement>(form, "p")) {
      if (
        paragraph.classList.contains("at-form-actions") ||
        paragraph.classList.contains("at-code-row") ||
        paragraph.classList.contains("at-result-footer")
      ) {
        continue;
      }
      if (
        paragraph.querySelector(
          "input:not([type='hidden']), select, textarea, button, label, table, pre, .sqlarea",
        )
      ) {
        continue;
      }
      const text = (paragraph.textContent || "").trim();
      const staleNoscript = Boolean(
        paragraph.querySelector(":scope > noscript") && !paragraph.querySelector("a"),
      );
      if (text === "" || staleNoscript) {
        for (const hidden of Array.from(
          paragraph.querySelectorAll<HTMLInputElement>('input[type="hidden"]'),
        )) {
          form.appendChild(hidden);
        }
        paragraph.remove();
        continue;
      }
      paragraph.classList.add("at-form-note");
    }
  }
}

function prepareSchemaPage(content: HTMLElement): void {
  const schema = content.querySelector<HTMLElement>(":scope > #schema");
  if (!schema) return;
  const wrapper = document.createElement("div");
  wrapper.className = "at-schema-workspace";
  schema.parentNode?.insertBefore(wrapper, schema);
  wrapper.appendChild(schema);
  for (const child of Array.from(content.children)) {
    if (child instanceof HTMLElement && child.matches("p.links")) wrapper.appendChild(child);
  }
}

export function prepareModel(navigate: NavigateFn): AdminerModel | null {
  const content = document.getElementById("content");
  const foot = document.getElementById("foot");
  const menu = document.getElementById("menu");
  if (!(content instanceof HTMLElement) || !foot || !menu) return null;

  const forms = Array.from(foot.querySelectorAll<HTMLFormElement>("form"));
  const dbForm =
    forms.find((form) => form.querySelector('select[name="db"]')) || null;
  const dbSelect = dbForm?.querySelector<HTMLSelectElement>('select[name="db"]') || null;
  const langForm =
    forms.find((form) => form.querySelector('select[name="lang"]')) || null;
  const logoutForm =
    foot.querySelector(".logout")?.closest("form") ||
    forms.find((form) => form.querySelector("#logout")) ||
    null;
  const username =
    (foot.querySelector(".logout span")?.textContent || "").trim() || "";
  let adminerVersion = "";
  const versionSpan = foot.querySelector<HTMLElement>(".version");
  if (versionSpan) {
    adminerVersion = Array.from(versionSpan.childNodes)
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.nodeValue || "")
      .join(" ")
      .trim();
    if (!adminerVersion) adminerVersion = (versionSpan.textContent || "").trim();
  }
  const donationHref =
    foot.querySelector<HTMLAnchorElement>("#donation")?.getAttribute("href") || "";
  const tables = foot.querySelector<HTMLUListElement>("#tables");
  const jumpSearch = content.querySelector<HTMLElement>("#jump");
  jumpSearch?.remove();
  const actionsEl = menu.querySelector("p.links");
  const actions = extractActionLinks(actionsEl);
  const logins = document.getElementById("logins");
  const hasNavigation = Boolean(
    dbForm || tables || actions.length || logoutForm || logins?.querySelector("a"),
  );
  const loginForm = content.querySelector(
    'form input[name="auth[username]"], form input[name="auth[password]"]',
  );
  const loginPage = Boolean(loginForm) || !hasNavigation;
  if (loginPage) prepareLoginForm(content);

  const breadcrumb = content.querySelector<HTMLElement>("#breadcrumb");
  const tablePage = loginPage ? null : prepareTablePage(content, breadcrumb, navigate);
  const databaseActions =
    !loginPage && (!tablePage || tablePage.kind === "generic")
      ? prepareDatabasePage(content)
      : null;
  const databasePage = databaseActions !== null;
  const createActions =
    databaseActions ||
    (actions.find((action) => action.kind === "create")
      ? [actions.find((action) => action.kind === "create") as ActionLink]
      : []);
  let breadcrumbActionsHost: HTMLElement | null = null;
  if (
    !loginPage &&
    databasePage &&
    breadcrumb &&
    (actions.some((action) => action.kind === "query") || createActions.length > 0)
  ) {
    breadcrumbActionsHost = document.createElement("div");
    breadcrumbActionsHost.className = "at-breadcrumb-actions";
    breadcrumb.appendChild(breadcrumbActionsHost);
  }
  const databaseList =
    !loginPage && !databasePage && (!tablePage || tablePage.kind === "generic")
      ? prepareDatabaseListPage(content)
      : null;
  let databases = databaseList ? databaseList.links : null;
  const databaseCreate = databaseList ? databaseList.databaseCreate : null;
  const databaseListPage = databaseList !== null;
  if (!loginPage && !databases && !tables && dbSelect) {
    const links: DatabaseLink[] = [];
    for (const option of Array.from(dbSelect.options)) {
      const value = option.value;
      if (!value) continue;
      const name = (option.textContent || value).trim() || value;
      const url = new URL(location.href);
      url.searchParams.set("db", value);
      url.searchParams.delete("import");
      url.searchParams.delete("sql");
      links.push({ name, href: url.pathname + url.search });
    }
    if (links.length) databases = links;
  }
  if (!databasePage && !databaseListPage && (!tablePage || tablePage.kind === "generic")) {
    prepareCreateTable(content);
    prepareEditFormPage(content);
    prepareImportPage(content);
    prepareSqlPage(content);
    prepareExportPage(content);
    prepareGenericForms(content);
  }
  if (!loginPage) {
    for (const h2 of directChildren<HTMLElement>(content, "h2")) h2.remove();
  }
  prepareSchemaPage(content);
  for (const table of directChildren<HTMLTableElement>(content, "table")) {
    const wrapper = document.createElement("div");
    wrapper.className = "scrollable at-generic-table-wrap";
    table.parentNode?.insertBefore(wrapper, table);
    wrapper.appendChild(table);
  }

  const tableCount = tables ? prepareTableList(tables) : 0;

  // Detach the old Adminer chrome; the needed forms/table list live on in the
  // model and are portaled into the Solid shell below. Keep Adminer's #version
  // target hidden so its optional adminer.org version callback cannot throw
  // when updating it asynchronously.
  const hiddenVersion = foot.querySelector("#version");
  if (hiddenVersion instanceof HTMLElement) {
    hiddenVersion.hidden = true;
    for (const attr of ["href", "target", "rel"]) hiddenVersion.removeAttribute(attr);
    document.body.appendChild(hiddenVersion);
  }
  foot.remove();

  return {
    loginPage,
    username,
    adminerVersion,
    donationHref,
    dbSelect,
    dbForm,
    langSelect: langForm?.querySelector<HTMLSelectElement>('select[name="lang"]') || null,
    langForm,
    logoutForm,
    tables,
    tableCount,
    databases,
    databaseCreate,
    createActions,
    jumpSearch,
    logins: logins && logins.querySelector("a") ? logins : null,
    actions,
    breadcrumb,
    breadcrumbActionsHost,
    content,
    dataPage: tablePage?.dataPage || null,
    structurePage: tablePage?.structurePage || null,
  };
}
