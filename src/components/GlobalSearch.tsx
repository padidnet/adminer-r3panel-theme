import { createSignal, onCleanup, onMount } from "solid-js";
import { t } from "../i18n";
import type { ActionLink } from "../types";
import { announce } from "../a11y";

export interface SearchEntry {
  name: string;
  href: string;
  kind: string;
}

export function GlobalSearch(props: {
  element: HTMLElement | null;
  breadcrumb: HTMLElement | null;
  actions: ActionLink[];
}) {
  const [open, setOpen] = createSignal(false);
  let host!: HTMLDivElement;
  let list: HTMLUListElement | null = null;
  let input: HTMLInputElement | null = null;
  let activeIndex = 0;

  const closeSearch = () => {
    if (props.element && host && props.element.parentNode !== host) {
      host.appendChild(props.element);
    }
    props.breadcrumb?.classList.remove("at-action-search-open");
    props.breadcrumb?.querySelector(".at-table-search-toggle")?.setAttribute("aria-expanded", "false");
    setOpen(false);
    if (input) input.value = "";
    if (list) list.hidden = true;
  };

  const searchEntries = (): SearchEntry[] => {
    const entries: SearchEntry[] = [];
    const tables = Array.from(document.querySelectorAll<HTMLLIElement>("#tables li"));
    for (const row of tables) {
      const select = row.querySelector<HTMLAnchorElement>("a.at-table-link, a.select");
      if (!select) continue;
      const structure = row.querySelector<HTMLAnchorElement>(
        "a.at-table-structure, a.structure, a.view",
      );
      const name = (structure?.textContent || select.textContent || "").trim();
      const href = select.getAttribute("href") || "";
      if (name && href) entries.push({ name, href, kind: t("Table") });
    }
    for (const action of props.actions) {
      if (action.label && action.href) entries.push({ name: action.label, href: action.href, kind: t("Action") });
    }
    const dbSelect = document.querySelector<HTMLSelectElement>('select[name="db"]');
    if (dbSelect) {
      const form = document.querySelector<HTMLFormElement>("#jump-form");
      for (const option of Array.from(dbSelect.options)) {
        if (!option.value || option.selected) continue;
        const params = new URLSearchParams();
        if (form) {
          for (const field of Array.from(form.querySelectorAll<HTMLInputElement>("input"))) {
            if (field.name && field.name !== "db" && field.name !== "ns") {
              params.set(field.name, field.value);
            }
          }
        }
        params.set("db", option.value);
        const name = (option.textContent || option.value).trim();
        entries.push({
          name,
          href: `${location.pathname}?${params.toString()}`,
          kind: t("Database"),
        });
      }
    }
    return entries;
  };

  const highlight = (): void => {
    if (!list) return;
    const rows = Array.from(list.children);
    rows.forEach((row, index) => {
      row.setAttribute("aria-selected", index === activeIndex ? "true" : "false");
      row.querySelector("a")?.classList.toggle("current", index === activeIndex);
      if (index === activeIndex) (row as HTMLElement).scrollIntoView({ block: "nearest" });
    });
  };

  const renderList = (): void => {
    if (!list || !input) return;
    const listEl = list;
    const query = input.value.trim().toLowerCase();
    const all = searchEntries();
    const matches = query
      ? all.filter((entry) => entry.name.toLowerCase().includes(query))
      : all;
    activeIndex = matches.length ? 0 : -1;
    listEl.replaceChildren();
    matches.forEach((entry, index) => {
      const row = document.createElement("li");
      row.id = `jump-${index}`;
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", index === activeIndex ? "true" : "false");
      const link = document.createElement("a");
      link.href = entry.href;
      link.textContent = entry.name;
      if (index === activeIndex) link.classList.add("current");
      const kind = document.createElement("small");
      kind.textContent = entry.kind;
      row.append(link, kind);
      listEl.appendChild(row);
    });
    listEl.hidden = matches.length === 0;
    highlight();
    if (query) announce(t("{count} search results", { count: matches.length }));
  };

  const focusInput = () => {
    input?.focus();
    input?.select();
  };

  const openSearch = () => {
    if (!props.element || !props.breadcrumb) return;
    props.breadcrumb.classList.remove("at-search-open");
    props.breadcrumb.classList.add("at-action-search-open");
    if (props.element.parentNode !== props.breadcrumb) props.breadcrumb.appendChild(props.element);
    setOpen(true);
    renderList();
    requestAnimationFrame(focusInput);
    setTimeout(focusInput, 0);
  };

  onMount(() => {
    if (props.element && host) {
      host.appendChild(props.element);
      props.element.classList.add("at-global-jump");
      input = props.element.querySelector<HTMLInputElement>("input");
      if (input) {
        input.onfocus = null;
        input.onblur = null;
        for (const attr of ["data-oninput", "data-onkeydown", "data-onsearch"]) {
          input.removeAttribute(attr);
        }
        input.placeholder = t("Search actions and tables\u2026");
        input.addEventListener("input", renderList);
        input.addEventListener("keydown", (event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            closeSearch();
            return;
          }
          const count = list?.children.length || 0;
          if (!count) return;
          if (event.key === "ArrowDown") {
            event.preventDefault();
            activeIndex = (activeIndex + 1) % count;
            highlight();
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            activeIndex = (activeIndex - 1 + count) % count;
            highlight();
          } else if (event.key === "Enter") {
            event.preventDefault();
            const link = list?.children[activeIndex]?.querySelector<HTMLAnchorElement>("a");
            link?.click();
          }
        });
      }
      list = document.createElement("ul");
      list.id = "jump-list";
      list.setAttribute("role", "listbox");
      list.hidden = true;
      props.element.appendChild(list);
    }
    const onDocClick = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (
        host?.contains(target) ||
        props.breadcrumb?.contains(target) ||
        props.element?.contains(target)
      ) {
        return;
      }
      if (open()) closeSearch();
    };
    const onKey = (event: KeyboardEvent) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === "k"
      ) {
        if (!props.element || !props.breadcrumb) return;
        event.preventDefault();
        event.stopPropagation();
        if (open()) focusInput();
        else openSearch();
      } else if (event.key === "Escape" && open()) {
        closeSearch();
      }
    };
    document.addEventListener("click", onDocClick);
    document.addEventListener("keydown", onKey, true);
    onCleanup(() => {
      document.removeEventListener("click", onDocClick);
      document.removeEventListener("keydown", onKey, true);
      props.breadcrumb?.classList.remove("at-action-search-open");
    });
  });

  if (!props.element || !props.breadcrumb) return null;
  return <div class="at-global-search-host" ref={host} />;
}

