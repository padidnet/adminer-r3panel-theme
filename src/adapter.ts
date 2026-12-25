import type {
  ActionLink,
  AdminerModel,
  DataPageModel,
  NavigateFn,
  StructurePageModel,
  StructureSection,
} from "./types";

function directChildren<T extends Element>(parent: Element, selector: string): T[] {
  return Array.from(parent.children).filter((child) => child.matches(selector)) as T[];
}

function prepareTableList(tables: HTMLUListElement): number {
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
      select.title = `Browse ${name}`;
      select.className = `at-table-link${active ? " active" : ""}`;
      select.setAttribute("aria-label", `Browse table ${name}`);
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
      structure.title = `Edit table ${name}`;
      structure.setAttribute("aria-label", `Edit table ${name}`);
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
      label = "New table";
    } else if (href.includes("sql=")) {
      kind = "query";
      label = "New query";
    } else if (href.includes("import=")) {
      kind = "import";
      label = "Import";
    } else if (href.includes("dump=") || href.includes("export=")) {
      kind = "export";
      label = "Export";
    }
    return { href, label, kind };
  });
}

function addActionRowButton(breadcrumb: HTMLElement | null, href: string): void {
  if (!breadcrumb) return;
  const button = document.createElement("a");
  button.className = "btn btn-primary btn-sm at-add-row-button at-breadcrumb-add-row";
  button.href = href;
  button.textContent = "Add row";
  button.title = "Insert a new row";
  breadcrumb.appendChild(button);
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
    indexes: "Indexes",
    foreign: "Foreign keys",
    checks: "Checks",
    triggers: "Triggers",
  };
  const empties: Record<string, string> = {
    indexes: "No secondary indexes defined.",
    foreign: "No foreign keys defined.",
    checks: "No checks defined.",
    triggers: "No triggers defined.",
  };
  const sectionLabels: Record<string, string> = {
    indexes: "Manage indexes",
    foreign: "Add foreign key",
    checks: "Add check",
    triggers: "Add trigger",
  };
  const sections: StructureSection[] = [
    { key: "columns", label: "Columns", count: columnCount, panel: columnsPanel },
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
      empty.textContent = empties[item.key] || "No entries.";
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

function setupDataCellNavigation(table: HTMLTableElement, navigate: NavigateFn): void {
  const openCell = (cell: HTMLTableCellElement): boolean => {
    const href = cell.getAttribute("data-at-edit-href");
    if (!href) return false;
    navigate(new URL(href, location.href).href, { push: true, scroll: 0 });
    return true;
  };
  const startInlineEdit = (cell: HTMLTableCellElement): boolean => {
    // Adminer's native inline editor is activated by Ctrl/Cmd-click on a value
    // cell. Dispatch that interaction so the theme reuses Adminer's own
    // val[...] input creation and #save handling.
    cell.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        ctrlKey: true,
        metaKey: true,
      }),
    );
    return Boolean(cell.querySelector("input, textarea"));
  };
  table.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const cell = target?.closest<HTMLTableCellElement>("td.at-data-cell");
    if (!cell || !target) return;
    if (target.closest("a, button, input, select, textarea, label")) return;
    if (window.getSelection && String(window.getSelection()).length) return;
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
    const cell = target?.closest<HTMLTableCellElement>("td.at-data-cell");
    if (!cell) return;
    event.preventDefault();
    if (!startInlineEdit(cell)) openCell(cell);
  });
}

function prepareDataPage(
  filterForm: HTMLFormElement,
  resultForm: HTMLFormElement,
  queryLine: HTMLElement | null,
  navigate: NavigateFn,
): DataPageModel | null {
  const workspace = document.createElement("div");
  workspace.className = "at-data-workspace";
  resultForm.parentNode?.insertBefore(workspace, resultForm);
  filterForm.remove();
  queryLine?.remove();
  resultForm.classList.add("at-result-form");
  workspace.appendChild(resultForm);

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
      } else {
        fieldset.remove();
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
          action.title = `${name.charAt(0).toUpperCase()}${name.slice(1)} selected rows`;
        }
      }
      if (saveInput) {
        // Adminer's inline editor targets #save. Give it its own clearly
        // labelled fieldset, separate from the Selected rows bulk actions.
        saveInput.classList.add("at-inline-save");
        saveInput.value = "Save changes";
        const inlineFieldset = document.createElement("fieldset");
        inlineFieldset.className = "at-inline-edit-fieldset";
        const inlineLegend = document.createElement("legend");
        inlineLegend.textContent = "Inline edit";
        const inlineActions = document.createElement("div");
        saveInput.remove();
        inlineActions.appendChild(saveInput);
        const cancel = document.createElement("button");
        cancel.type = "button";
        cancel.className = "btn btn-sm btn-ghost at-inline-cancel";
        cancel.textContent = "Cancel";
        cancel.title = "Discard inline changes and reload";
        cancel.addEventListener("click", () => location.reload());
        inlineActions.appendChild(cancel);
        inlineFieldset.appendChild(inlineLegend);
        inlineFieldset.appendChild(inlineActions);
        const footerRow = footer.querySelector(":scope > div");
        if (footerRow && keptFieldset?.parentNode === footerRow) {
          footerRow.insertBefore(inlineFieldset, keptFieldset);
        } else if (footerRow) {
          footerRow.appendChild(inlineFieldset);
        } else {
          resultForm.insertBefore(inlineFieldset, footer);
        }
      }
    } else {
      footer.remove();
      footer = null;
    }
  }

  const table = resultForm.querySelector<HTMLTableElement>("#table");
  if (!table || !table.querySelector('tbody td[id^="val["]')) {
    const message = resultForm.querySelector<HTMLElement>(".message");
    if (message) {
      message.classList.add("at-data-empty");
      if (/^No rows\.?$/i.test((message.textContent || "").trim())) {
        message.textContent = "No rows in this table.";
      }
    }
    return null;
  }

  table.classList.add("at-data-grid");
  const wrap = table.closest<HTMLElement>(".scrollable");
  wrap?.classList.add("at-data-grid-wrap");
  const rows = Array.from(table.querySelectorAll<HTMLTableRowElement>("tbody tr"));
  rows.forEach((row, rowIndex) => {
    const firstCell = row.querySelector<HTMLTableCellElement>("td:first-child");
    if (firstCell) firstCell.dataset.atRow = String(rowIndex + 1);
    const edit = row.querySelector<HTMLAnchorElement>("a.edit");
    const href = edit?.getAttribute("href") || "";
    for (const cell of Array.from(row.children)) {
      if (!(cell instanceof HTMLTableCellElement)) continue;
      if (!cell.id.startsWith("val[")) continue;
      cell.classList.add("at-data-cell");
      cell.title = "Click to edit value (Shift+click opens full edit form)";
      if (href) {
        cell.setAttribute("data-at-edit-href", href);
        cell.tabIndex = 0;
      }
    }
  });
  setupDataCellNavigation(table, navigate);

  const paginationHost = document.createElement("div");
  paginationHost.className = "at-pagination-host";
  if (footer && footer.parentNode === resultForm) {
    resultForm.insertBefore(paginationHost, footer);
  } else {
    resultForm.appendChild(paginationHost);
  }
  return { resultForm, rows, paginationHost };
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
  if (addRowHref) addActionRowButton(breadcrumb, addRowHref);

  const heading = directChildren<HTMLElement>(content, "h2")[0] || null;
  heading?.remove();
  actionBar.remove();

  const structurePage = prepareStructurePage(content);
  if (structurePage) {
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
    const dataPage = prepareDataPage(filterForm, resultForm, queryLine, navigate);
    return { kind: "data", dataPage, structurePage: null };
  }
  return { kind: "generic", dataPage: null, structurePage: null };
}

function prepareCreateTable(content: HTMLElement): void {
  const params = new URLSearchParams(location.search);
  if (params.get("create") !== "" || params.has("table")) return;
  const form = content.querySelector<HTMLFormElement>("form#form") || document.getElementById("form");
  if (!(form instanceof HTMLFormElement) || form.dataset.atCreateReady === "1") return;
  if (!form.querySelector('input[name^="fields["][name$="][field]"]')) return;
  form.dataset.atCreateReady = "1";
  const engine = form.querySelector<HTMLSelectElement>('select[name="Engine"]');
  if (engine) {
    for (const option of Array.from(engine.options)) {
      if (option.value === "InnoDB") {
        option.textContent = "InnoDB (MySQL default)";
        if (!engine.value) engine.value = "InnoDB";
        break;
      }
    }
  }
  const hint = document.createElement("p");
  hint.className = "at-create-hint";
  hint.textContent =
    "InnoDB is selected by default (MySQL-compatible storage engine). Add at least one column before saving.";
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
        error.textContent = "Add at least one column name before saving the table.";
        error.hidden = false;
        inputs[0]?.focus();
      }
    },
    true,
  );
}

export function prepareModel(navigate: NavigateFn): AdminerModel | null {
  const content = document.getElementById("content");
  const foot = document.getElementById("foot");
  const menu = document.getElementById("menu");
  if (!(content instanceof HTMLElement) || !foot || !menu) return null;

  const forms = Array.from(foot.querySelectorAll<HTMLFormElement>("form"));
  const dbForm =
    forms.find((form) => form.querySelector('select[name="db"]')) || null;
  const langForm =
    forms.find((form) => form.querySelector('select[name="lang"]')) || null;
  const logoutForm =
    foot.querySelector(".logout")?.closest("form") ||
    forms.find((form) => form.querySelector("#logout")) ||
    null;
  const username =
    (foot.querySelector(".logout span")?.textContent || "").trim() || "";
  const donationHref =
    foot.querySelector<HTMLAnchorElement>("#donation")?.getAttribute("href") || "";
  const tables = foot.querySelector<HTMLUListElement>("#tables");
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

  const breadcrumb = content.querySelector<HTMLElement>("#breadcrumb");
  const tablePage = loginPage ? null : prepareTablePage(content, breadcrumb, navigate);
  if (!tablePage || tablePage.kind === "generic") prepareCreateTable(content);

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
    donationHref,
    dbSelect: dbForm?.querySelector<HTMLSelectElement>('select[name="db"]') || null,
    dbForm,
    langSelect: langForm?.querySelector<HTMLSelectElement>('select[name="lang"]') || null,
    langForm,
    logoutForm,
    tables,
    tableCount,
    logins: logins && logins.querySelector("a") ? logins : null,
    actions,
    breadcrumb,
    content,
    dataPage: tablePage?.dataPage || null,
    structurePage: tablePage?.structurePage || null,
  };
}
