import { t } from "../i18n";
import { initialPageSize, rememberPageSize } from "../config";

export function directChildren<T extends Element>(parent: Element, selector: string): T[] {
  return Array.from(parent.children).filter((child) => child.matches(selector)) as T[];
}

export function ensureBreadcrumbTrail(breadcrumb: HTMLElement): HTMLElement {
  const existing = Array.from(breadcrumb.children).find(
    (child): child is HTMLElement =>
      child instanceof HTMLElement && child.classList.contains("at-breadcrumb-trail"),
  );
  if (existing) return existing;
  const trail = document.createElement("span");
  trail.className = "at-breadcrumb-trail";
  while (breadcrumb.firstChild) trail.appendChild(breadcrumb.firstChild);
  breadcrumb.appendChild(trail);
  return trail;
}


export function parseByteNumber(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value !== "string") return 0;
  const digits = value.replace(/[^0-9]/g, "");
  return digits ? Number(digits) : 0;
}


export function formatRowCount(value: unknown): string {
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


export function listPageItems(pages: number, current: number): Array<number | "ellipsis"> {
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

export function setupListPagination(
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

  let pageSize = initialPageSize();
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
  const sizeChoices = [...new Set([10, 25, 50, 100, pageSize])].sort((a, b) => a - b);
  for (const value of sizeChoices) {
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
    pageSize = Number(sizeSelect.value) || initialPageSize();
    rememberPageSize(pageSize);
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


export function stripAdminerEvents(el: Element): void {
  for (const attr of Array.from(el.attributes)) {
    if (attr.name.startsWith("data-on")) el.removeAttribute(attr.name);
  }
}


