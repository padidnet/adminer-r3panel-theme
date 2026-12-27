import { announce, copyText } from "../a11y";
import { fetchPage } from "../nav";
import { showCopyColumn } from "../config";
import { t } from "../i18n";
import type { DataPageModel, NavigateFn, StructurePageModel, StructureSection } from "../types";
import { directChildren, stripAdminerEvents } from "./common";

export function createActionRowButton(href: string): HTMLAnchorElement {
  const button = document.createElement("a");
  button.className = "btn btn-primary btn-sm at-add-row-button at-breadcrumb-add-row";
  button.href = href;
  button.textContent = t("New Row");
  button.title = t("Insert a new row");
  return button;
}


export function prepareStructurePage(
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


const INLINE_PENDING_STORAGE_KEY = "adminerThemePendingInlineEdits";
const INLINE_VALUE_SELECTOR = 'input[name^="val["], textarea[name^="val["]';
const EDIT_VALUE_HINT = "Click to edit value (Shift+click opens full edit form)";

export function supportsHoverHints(): boolean {
  return (
    typeof window.matchMedia !== "function" ||
    window.matchMedia("(hover: hover) and (pointer: fine)").matches
  );
}

export function syncEditHint(cell: HTMLTableCellElement): void {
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

export function inlinePageKey(): string {
  return `${location.pathname}${location.search}`;
}

export function readPendingInlineState(): PendingInlineState | null {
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


export function setupDataCellNavigation(
  table: HTMLTableElement,
  resultForm: HTMLFormElement,
  navigate: NavigateFn,
): void {
  interface CellSnapshot {
    nodes: Node[];
    className: string;
    dataValue: string | undefined;
    copyValue: string | undefined;
  }
  interface PendingCommit {
    cell: HTMLTableCellElement;
    name: string;
    value: string;
    originalBase: string;
    original: CellSnapshot;
  }

  const startSnapshots = new WeakMap<HTMLTableCellElement, CellSnapshot>();
  const editorBaseValue = new WeakMap<HTMLInputElement | HTMLTextAreaElement, string>();
  const pendingCommits = new Map<string, PendingCommit>();
  const cellKey = (cell: HTMLTableCellElement): string =>
    cell.id || cell.getAttribute("data-at-edit-href") || "";

  const snapshotCell = (cell: HTMLTableCellElement): CellSnapshot => ({
    nodes: Array.from(cell.childNodes),
    className: cell.className,
    dataValue: cell.dataset.value,
    copyValue: cell.dataset.atCopyValue,
  });

  const restoreSnapshot = (cell: HTMLTableCellElement, snapshot: CellSnapshot): void => {
    cell.replaceChildren(...snapshot.nodes);
    cell.className = snapshot.className;
    if (snapshot.dataValue === undefined) delete cell.dataset.value;
    else cell.dataset.value = snapshot.dataValue;
    if (snapshot.copyValue === undefined) delete cell.dataset.atCopyValue;
    else cell.dataset.atCopyValue = snapshot.copyValue;
    syncEditHint(cell);
  };

  const valueInputs = (): Array<HTMLInputElement | HTMLTextAreaElement> =>
    Array.from(
      resultForm.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(INLINE_VALUE_SELECTOR),
    );

  const dataCells = (): HTMLTableCellElement[] =>
    Array.from(table.querySelectorAll<HTMLTableCellElement>("tbody td.at-data-cell"));

  const gridRows = (): HTMLTableCellElement[][] =>
    Array.from(table.querySelectorAll<HTMLTableRowElement>("tbody tr"))
      .filter((row) => !row.hidden && row.offsetParent !== null)
      .map((row) =>
        Array.from(row.querySelectorAll<HTMLTableCellElement>("td.at-data-cell")).filter(
          (cell) => !cell.classList.contains("at-col-hidden"),
        ),
      )
      .filter((cells) => cells.length > 0);

  const setActiveCell = (cell: HTMLTableCellElement | null, focus = false): void => {
    for (const item of dataCells()) item.tabIndex = item === cell ? 0 : -1;
    if (focus && cell) cell.focus();
  };

  // Batch edit bar (shown only while there are pending or open changes).
  const toolbar = resultForm.querySelector<HTMLElement>(".at-data-toolbar");
  const batchBar = document.createElement("div");
  batchBar.className = "at-batch-bar";
  batchBar.hidden = true;
  const batchCount = document.createElement("span");
  batchCount.className = "at-batch-count";
  batchCount.setAttribute("role", "status");
  const batchSave = document.createElement("button");
  batchSave.type = "button";
  batchSave.className = "at-batch-save";
  batchSave.textContent = t("Save changes");
  const batchDiscard = document.createElement("button");
  batchDiscard.type = "button";
  batchDiscard.className = "at-batch-discard";
  batchDiscard.textContent = t("Discard");
  batchBar.append(batchCount, batchDiscard, batchSave);
  if (toolbar) toolbar.appendChild(batchBar);
  else {
    const wrap = table.closest<HTMLElement>(".scrollable");
    (wrap?.parentNode || table.parentNode)?.insertBefore(batchBar, wrap || table);
  }

  const collectEdits = (): Array<{ cell: HTMLTableCellElement; name: string; value: string }> => {
    const edits = new Map<string, { cell: HTMLTableCellElement; name: string; value: string }>();
    for (const [key, entry] of pendingCommits) {
      edits.set(key, { cell: entry.cell, name: entry.name, value: entry.value });
    }
    for (const input of valueInputs()) {
      const cell = input.closest<HTMLTableCellElement>("td.at-data-cell");
      if (!cell || !input.name) continue;
      const key = cellKey(cell);
      const pending = pendingCommits.get(key);
      const base = editorBaseValue.get(input) ?? "";
      const compare = pending ? pending.value : base;
      if (input.value === compare && !input.dataset.atDirty) continue;
      if (pending && input.value === pending.value) continue;
      edits.set(key, { cell, name: input.name, value: input.value });
    }
    return [...edits.values()];
  };

  const updateBatchBar = (): void => {
    const count = collectEdits().length;
    batchBar.hidden = count === 0;
    batchCount.textContent =
      count === 1 ? t("{count} unsaved change", { count }) : t("{count} unsaved changes", { count });
    batchSave.disabled = count === 0;
    batchDiscard.disabled = count === 0;
  };

  const submitEdits = (
    edits: Array<{ cell: HTMLTableCellElement; name: string; value: string }>,
  ): void => {
    if (!edits.length) return;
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
    for (const edit of edits) {
      const field = document.createElement("input");
      field.type = "hidden";
      field.name = edit.name;
      field.value = edit.value;
      form.appendChild(field);
    }
    document.body.appendChild(form);
    form.submit();
  };

  const renderPendingCell = (cell: HTMLTableCellElement, entry: PendingCommit): void => {
    restoreSnapshot(cell, entry.original);
    const copyButton = attachCopyCellButton(cell);
    for (const child of Array.from(cell.childNodes)) {
      if (child !== copyButton) child.remove();
    }
    cell.insertBefore(document.createTextNode(entry.value), copyButton);
    cell.className = `${entry.original.className} at-pending-edit`;
    cell.dataset.value = entry.value;
    cell.dataset.atCopyValue = entry.value;
    cell.classList.remove("at-inline-editing");
    syncEditHint(cell);
    setActiveCell(cell);
  };

  const clearEditorState = (
    cell: HTMLTableCellElement,
    input: HTMLInputElement | HTMLTextAreaElement | null,
  ): void => {
    if (input) editorBaseValue.delete(input);
    startSnapshots.delete(cell);
  };

  const openCell = (cell: HTMLTableCellElement): boolean => {
    const href = cell.getAttribute("data-at-edit-href");
    if (!href) return false;
    navigate(new URL(href, location.href).href, { push: true, scroll: 0 });
    return true;
  };

  const syncNativeSave = (): void => {
    const save = resultForm.querySelector<HTMLInputElement>("#save");
    if (save) save.disabled = valueInputs().length === 0 && pendingCommits.size === 0;
  };

  const decorateInlineCell = (cell: HTMLTableCellElement): void => {
    cell.classList.add("at-inline-editing");
    cell.removeAttribute("title");
    for (const old of Array.from(cell.querySelectorAll(".at-inline-actions"))) old.remove();
    const input = cell.querySelector<HTMLInputElement | HTMLTextAreaElement>("input, textarea");
    if (!input) return;
    const existingPending = pendingCommits.get(cellKey(cell));
    const baseValue = existingPending ? existingPending.value : input.value;
    editorBaseValue.set(input, baseValue);
    input.dataset.atBase = baseValue;
    input.setAttribute("aria-label", t("Edit {column}", { column: cell.dataset.atColumn || t("cell value") }));

    const actions = document.createElement("div");
    actions.className = "at-inline-actions";
    const save = document.createElement("button");
    save.type = "button";
    save.className = "at-inline-save";
    save.textContent = "\u2713";
    save.dataset.actionLabel = t("Save");
    save.setAttribute("aria-label", t("Save cell change"));
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "at-inline-cancel";
    cancel.textContent = "\u2715";
    cancel.dataset.actionLabel = t("Cancel");
    cancel.setAttribute("aria-label", t("Cancel editing this cell"));
    actions.append(save, cancel);
    cell.appendChild(actions);

    const cancelCell = (): void => {
      const snapshot = startSnapshots.get(cell);
      if (!snapshot) return;
      restoreSnapshot(cell, snapshot);
      cell.classList.remove("at-inline-editing");
      clearEditorState(cell, input);
      syncNativeSave();
      updateBatchBar();
      if (cell.tabIndex >= 0) setActiveCell(cell, true);
    };

    const commitCell = (): void => {
      const key = cellKey(cell);
      const existing = pendingCommits.get(key);
      const base = existing ? existing.value : (editorBaseValue.get(input) ?? "");
      const value = input.value;
      const dirty = input.dataset.atDirty === "1";
      if (value === base) {
        if (existing) {
          const snapshot = startSnapshots.get(cell);
          if (snapshot) restoreSnapshot(cell, snapshot);
          cell.classList.remove("at-inline-editing");
          cell.classList.add("at-pending-edit");
          clearEditorState(cell, input);
          updateBatchBar();
          setActiveCell(cell, true);
        } else {
          cancelCell();
        }
        return;
      }
      if (!dirty && !existing) {
        cancelCell();
        return;
      }
      const startSnapshot = startSnapshots.get(cell);
      const original = existing?.original ?? startSnapshot;
      if (!original) return;
      const originalBase = existing?.originalBase ?? base;
      if (value === originalBase) {
        pendingCommits.delete(key);
        restoreSnapshot(cell, original);
        cell.classList.remove("at-inline-editing", "at-pending-edit");
        clearEditorState(cell, input);
        updateBatchBar();
        syncNativeSave();
        setActiveCell(cell, true);
        return;
      }
      const entry: PendingCommit = existing ?? {
        cell,
        name: input.name,
        value,
        originalBase,
        original,
      };
      entry.name = input.name;
      entry.value = value;
      pendingCommits.set(key, entry);
      renderPendingCell(cell, entry);
      clearEditorState(cell, input);
      updateBatchBar();
      syncNativeSave();
      setActiveCell(cell, true);
      announce(t("Cell change pending"));
    };

    for (const button of [save, cancel]) {
      button.addEventListener("mousedown", (event) => event.preventDefault());
    }
    save.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      commitCell();
    });
    cancel.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      cancelCell();
    });
    input.addEventListener("input", () => {
      input.dataset.atDirty = "1";
      updateBatchBar();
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
      commitCell();
    });
  };

  const startInlineEdit = (cell: HTMLTableCellElement): boolean => {
    if (cell.classList.contains("at-inline-editing")) {
      cell.querySelector<HTMLInputElement | HTMLTextAreaElement>("input, textarea")?.focus();
      return true;
    }
    const snapshot = snapshotCell(cell);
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
    startSnapshots.set(cell, snapshot);
    decorateInlineCell(cell);
    updateBatchBar();
    return true;
  };

  batchSave.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    submitEdits(collectEdits());
  });
  batchDiscard.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    for (const cell of dataCells()) {
      const snapshot = startSnapshots.get(cell);
      if (snapshot && !pendingCommits.has(cellKey(cell))) {
        restoreSnapshot(cell, snapshot);
        cell.classList.remove("at-inline-editing");
      }
    }
    for (const entry of pendingCommits.values()) {
      restoreSnapshot(entry.cell, entry.original);
      entry.cell.classList.remove("at-inline-editing", "at-pending-edit");
      startSnapshots.delete(entry.cell);
    }
    pendingCommits.clear();
    for (const input of valueInputs()) editorBaseValue.delete(input);
    updateBatchBar();
    syncNativeSave();
    announce(t("Changes discarded"));
  });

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
    setActiveCell(cell);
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
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    if (target.closest("input, textarea, button, a, select, label")) return;
    const cell = target.closest<HTMLTableCellElement>("td.at-data-cell");
    if (!cell) return;
    setActiveCell(cell);
    const key = event.key;
    const rows = gridRows();
    const rowIndex = rows.findIndex((row) => row.includes(cell));
    const colIndex = rowIndex >= 0 ? rows[rowIndex].indexOf(cell) : -1;
    const moveTo = (nextRow: number, nextCol: number) => {
      if (nextRow < 0 || nextRow >= rows.length) return false;
      const nextCells = rows[nextRow];
      if (!nextCells.length) return false;
      const boundedCol = Math.max(0, Math.min(nextCol, nextCells.length - 1));
      setActiveCell(nextCells[boundedCol], true);
      return true;
    };
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      if (rowIndex < 0) return;
      event.preventDefault();
      moveTo(rowIndex, colIndex + (key === "ArrowRight" ? 1 : -1));
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (rowIndex < 0) return;
      event.preventDefault();
      moveTo(rowIndex + (key === "ArrowDown" ? 1 : -1), colIndex);
    } else if (key === "Home" || key === "End") {
      if (rowIndex < 0) return;
      event.preventDefault();
      if (event.ctrlKey || event.metaKey) {
        const targetRow = key === "Home" ? 0 : rows.length - 1;
        const targetCol = key === "Home" ? 0 : rows[targetRow].length - 1;
        moveTo(targetRow, targetCol);
      } else {
        moveTo(rowIndex, key === "Home" ? 0 : rows[rowIndex].length - 1);
      }
    } else if (key === "Enter" || key === "F2") {
      if (!cell.hasAttribute("data-at-edit-href")) return;
      event.preventDefault();
      if (!startInlineEdit(cell)) openCell(cell);
    } else if (key === " " || key === "Spacebar") {
      const checkbox = cell
        .closest("tr")
        ?.querySelector<HTMLInputElement>('input[name="check[]"]');
      if (!checkbox) return;
      event.preventDefault();
      checkbox.checked = !checkbox.checked;
      checkbox.dispatchEvent(new Event("change", { bubbles: true }));
      announce(checkbox.checked ? t("Row selected") : t("Row unselected"));
    }
  });

  // Roving tabindex: the grid has a single tab stop; arrow keys move between cells.
  for (const cell of dataCells()) cell.tabIndex = -1;
  const initialCell =
    dataCells().find((cell) => cell.hasAttribute("data-at-edit-href")) || dataCells()[0] || null;
  setActiveCell(initialCell);
  updateBatchBar();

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
        input.dataset.atDirty = "1";
        restored++;
      }
      updateBatchBar();
      if (restored && typeof pendingState.scrollY === "number") {
        window.scrollTo(0, pendingState.scrollY);
      }
    };
    requestAnimationFrame(restore);
  }
}


interface DataColumnMeta {
  label: string;
  typeText: string;
}

export function readDataColumnMeta(headerRow: HTMLTableRowElement | null): DataColumnMeta[] {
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

export function formatByteCount(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes >= 10240 ? 0 : 1)} KiB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
}

export function statusTone(value: string): "good" | "warn" | "danger" | "info" | "neutral" {
  const lower = value.toLowerCase();
  if (/^(completed|complete|active|enabled|success|shipped|paid|approved|done|pro|enterprise)$/.test(lower)) return "good";
  if (/^(pending|processing|queued|draft|warning|warn|trial|free)$/.test(lower)) return "warn";
  if (/^(cancelled|canceled|failed|error|disabled|inactive|rejected|blocked)$/.test(lower)) return "danger";
  if (/^(open|new|info|review|scheduled)$/.test(lower)) return "info";
  return "neutral";
}

export function tsvCell(value: string): string {
  return value.replace(/[\t\r\n]+/g, " ").trim();
}

export function cellCopyValue(cell: HTMLTableCellElement): string {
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

export function copyGlyphButton(className: string, label: string): HTMLButtonElement {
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

export function attachCopyCellButton(cell: HTMLTableCellElement): HTMLButtonElement {
  const existing = cell.querySelector<HTMLButtonElement>(".at-copy-cell");
  if (existing) existing.remove();
  const button = copyGlyphButton("at-cell-action at-copy-cell", t("Copy cell value"));
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    void copyText(cellCopyValue(cell)).then((ok) => {
      announce(ok ? t("Copied cell value") : t("Copy failed"));
    });
  });
  cell.appendChild(button);
  return button;
}

export function enhanceDataCell(cell: HTMLTableCellElement, meta?: DataColumnMeta): void {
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
        truncatedLink.classList.add("at-text-toggle", "at-value-action");
        truncatedLink.textContent = t("More");
        truncatedLink.title = t("Show full value");
        truncatedLink.setAttribute("aria-label", t("Show full value"));
        truncatedLink.setAttribute("aria-expanded", "false");
        let loadingFull = false;
        truncatedLink.addEventListener("click", () => {
          if (loadingFull) return;
          loadingFull = true;
          announce(t("Loading full value\u2026"));
          let attempts = 0;
          const timer = window.setInterval(() => {
            attempts++;
            if (truncatedLink.isConnected && attempts < 100) return;
            window.clearInterval(timer);
            if (!truncatedLink.isConnected) {
              attachCopyCellButton(cell);
              cell.classList.remove("at-value-truncated", "at-value-long");
              if (cell.dataset.atCopyValue !== undefined) delete cell.dataset.atCopyValue;
              announce(t("Full value loaded"));
            }
          }, 100);
        });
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
  attachCopyCellButton(cell);
}

export function rowDataCells(row: HTMLTableRowElement): HTMLTableCellElement[] {
  return Array.from(row.children).filter(
    (cell): cell is HTMLTableCellElement =>
      cell instanceof HTMLTableCellElement && cell.id.startsWith("val["),
  );
}

export function rowToTsv(row: HTMLTableRowElement): string {
  return rowDataCells(row).map((cell) => tsvCell(cellCopyValue(cell))).join("\t");
}

export function installDataGridControls(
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
    details.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && details.open) {
        event.preventDefault();
        details.open = false;
        summary.focus();
      }
    });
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
        const rtl = getComputedStyle(table).direction === "rtl";
        const startX = event.clientX;
        const startWidth = widths?.[index] ?? headerCell.getBoundingClientRect().width;
        table.classList.add("at-resizing");
        const onMove = (moveEvent: PointerEvent) => {
          const delta = rtl ? startX - moveEvent.clientX : moveEvent.clientX - startX;
          setColumnWidth(index, startWidth + delta);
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
        const rtl = getComputedStyle(table).direction === "rtl";
        const currentWidth = widths?.[index] ?? headerCell.getBoundingClientRect().width;
        const direction = event.key === "ArrowRight" ? (rtl ? -1 : 1) : (rtl ? 1 : -1);
        setColumnWidth(index, currentWidth + direction * 12);
      });
      headerCell.appendChild(resizer);
    }
  }
}

export function prepareDataFilterForm(form: HTMLFormElement): HTMLInputElement | null {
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

export function prepareDataPage(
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
  const decorateDataRow = (row: HTMLTableRowElement, rowNumber = rows.length + 1): void => {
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
    const rowCheckbox = row.querySelector<HTMLInputElement>('input[name="check[]"]');
    if (rowCheckbox && !rowCheckbox.getAttribute("aria-label")) {
      rowCheckbox.setAttribute("aria-label", t("Select row {number}", { number: rowNumber }));
    }
    const edit = row.querySelector<HTMLAnchorElement>("a.edit");
    const href = edit?.getAttribute("href") || "";
    let firstData = true;
    const cells = Array.from(row.children);
    for (const [childIndex, cell] of cells.entries()) {
      if (!(cell instanceof HTMLTableCellElement)) continue;
      if (!cell.id.startsWith("val[")) continue;
      cell.classList.add("at-data-cell");
      const columnLabel = headerMeta[childIndex]?.label || "";
      if (columnLabel) cell.dataset.atColumn = columnLabel;
      if (hiddenColumns.has(childIndex)) cell.classList.add("at-col-hidden");
      if (firstData) {
        cell.classList.add("at-sticky-first");
        firstData = false;
      }
      cell.tabIndex = -1;
      if (href) {
        cell.setAttribute("data-at-edit-href", href);
        syncEditHint(cell);
      } else {
        cell.removeAttribute("title");
        cell.removeAttribute("data-at-edit-href");
      }
      enhanceDataCell(cell, headerMeta[childIndex]);
    }
    if (showCopyColumn()) {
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
    }
  };
  rows.forEach((row, index) => decorateDataRow(row, index + 1));
  const tableName = new URLSearchParams(location.search).get("select") || "";
  const tableLabel = tableName ? t("{name} data table", { name: tableName }) : t("Data table");
  table.setAttribute("aria-label", tableLabel);
  if (!table.querySelector("caption")) {
    const caption = document.createElement("caption");
    caption.className = "at-sr-only";
    caption.textContent = tableLabel;
    table.prepend(caption);
  }
  if (headerRow && rows[0]) {
    const headerCells = Array.from(headerRow.children);
    const dataCells = Array.from(rows[0].children);
    headerCells.forEach((headerCell, index) => {
      if (!(headerCell instanceof HTMLElement)) return;
      if (headerCell.tagName === "TH") headerCell.setAttribute("scope", "col");
      const dataCell = dataCells[index];
      if (dataCell instanceof HTMLElement) {
        for (const cls of ["number", "date", "datetime"]) {
          if (dataCell.classList.contains(cls)) headerCell.classList.add(cls);
        }
      }
    });
    if (showCopyColumn()) {
      const actionHead = document.createElement("th");
      actionHead.className = "at-row-actions-head";
      actionHead.scope = "col";
      actionHead.setAttribute("aria-label", t("Row actions"));
      headerRow.appendChild(actionHead);
    }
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
          decorateDataRow(row, rows.length + 1);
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

export function prepareDataErrorPage(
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

export function prepareTablePage(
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

