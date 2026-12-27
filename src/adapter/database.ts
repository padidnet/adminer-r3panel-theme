import { t } from "../i18n";
import type { ActionLink, DatabaseLink } from "../types";
import {
  directChildren,
  formatRowCount,
  parseByteNumber,
  setupListPagination,
  stripAdminerEvents,
} from "./common";

export function prepareTableList(tables: HTMLUListElement): number {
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

export function extractActionLinks(container: Element | null): ActionLink[] {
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


interface DatabaseTableTarget {
  name: string;
  rowsEl: HTMLElement;
}

interface DatabaseListTarget {
  name: string;
  tablesEl: HTMLElement;
}


export function loadDatabaseTableSizes(targets: DatabaseTableTarget[]): void {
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

export function loadDatabaseListStats(targets: DatabaseListTarget[]): void {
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


export function prepareDatabasePage(content: HTMLElement): ActionLink[] | null {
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
    const editLabel = document.createElement("span");
    editLabel.className = "at-database-action-label";
    editLabel.textContent = t("Edit");
    editLink.appendChild(editLabel);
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

export function prepareDatabaseListPage(content: HTMLElement): DatabaseListModel | null {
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

