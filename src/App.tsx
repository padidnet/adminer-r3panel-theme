import {
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  onMount,
  type JSX,
} from "solid-js";
import { Portal } from "solid-js/web";
import { Avatar } from "./ui/Avatar";
import { BrandMark } from "./ui/Brand";
import { Button } from "./ui/Button";
import { TabBar } from "./ui/Feedback";
import {
  defaultSidebarCollapsed,
  setThemeMode,
  showCreateDatabase,
  showDonationNote,
  showLogout,
  themeBrand,
  themeMode,
  type ThemeMode,
} from "./config";
import { announce } from "./a11y";
import { t } from "./i18n";
import type { ActionLink, AdminerModel, StructureSection } from "./types";

function SidebarIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2" y="2.5" width="12" height="11" rx="2" stroke="currentColor" stroke-width="1.6" />
      <path d="M6 2.5v11" stroke="currentColor" stroke-width="1.6" />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="m4 6 4 4 4-4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="7" cy="7" r="4.2" stroke="currentColor" stroke-width="1.6" />
      <path d="m10.2 10.2 3.3 3.3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
    </svg>
  );
}

function MonitorIcon() {
  return (
    <svg class="at-menu-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="1.8" y="2.5" width="12.4" height="8.8" rx="1.5" stroke="currentColor" stroke-width="1.6" />
      <path d="M5.5 14h5M8 11.3V14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
    </svg>
  );
}

function SunIcon() {
  return (
    <svg class="at-menu-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="2.8" stroke="currentColor" stroke-width="1.6" />
      <path d="M8 1.5v1.4M8 13.1v1.4M1.5 8h1.4M13.1 8h1.4M3.4 3.4l1 1M11.6 11.6l1 1M12.6 3.4l-1 1M4.4 11.6l-1 1" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg class="at-menu-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M13.2 9.9A5.6 5.6 0 0 1 6.1 2.8a5.7 5.7 0 1 0 7.1 7.1z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" />
    </svg>
  );
}

function LogoutIcon() {
  return (
    <svg class="at-menu-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M6 2.5H3.2v11H6M9 5l3 3-3 3M12 8H6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  );
}

function LanguageIcon() {
  return (
    <svg class="at-menu-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.6" />
      <path d="M2 8h12M8 2c2 1.8 3 3.8 3 6s-1 4.2-3 6c-2-1.8-3-3.8-3-6s1-4.2 3-6z" stroke="currentColor" stroke-width="1.6" />
    </svg>
  );
}

interface DropdownOption {
  value: string;
  label: string;
  group?: string;
}

function readOptions(select: HTMLSelectElement, skipEmpty = false): DropdownOption[] {
  const result: DropdownOption[] = [];
  for (const child of Array.from(select.children)) {
    if (child instanceof HTMLOptGroupElement) {
      for (const option of Array.from(child.children)) {
        if (!(option instanceof HTMLOptionElement)) continue;
        if (skipEmpty && option.value === "") continue;
        result.push({ value: option.value, label: (option.textContent || "").trim() || option.value, group: child.label });
      }
    } else if (child instanceof HTMLOptionElement) {
      if (skipEmpty && child.value === "") continue;
      result.push({ value: child.value, label: (child.textContent || "").trim() || child.value });
    }
  }
  return result;
}

let dropdownSeq = 0;

function Dropdown(props: {
  options: DropdownOption[];
  value: string;
  placeholder?: string;
  ariaLabel: string;
  class?: string;
  onChange: (value: string) => void;
}) {
  const uid = `at-dropdown-${++dropdownSeq}`;
  const [open, setOpen] = createSignal(false);
  const [activeIndex, setActiveIndex] = createSignal(-1);
  let wrap!: HTMLDivElement;
  let trigger!: HTMLButtonElement;

  const selectedIndex = () =>
    props.options.findIndex((option) => option.value === props.value);
  const optionId = (index: number) => `${uid}-option-${index}`;

  const openMenu = (preferredIndex?: number) => {
    if (!props.options.length) {
      setOpen(true);
      setActiveIndex(-1);
      return;
    }
    const initial = preferredIndex ?? selectedIndex();
    const next = initial >= 0 && initial < props.options.length ? initial : 0;
    setActiveIndex(next);
    setOpen(true);
  };
  const closeMenu = (focusTrigger = false) => {
    setOpen(false);
    setActiveIndex(-1);
    if (focusTrigger) trigger?.focus();
  };
  const chooseIndex = (index: number) => {
    const option = props.options[index];
    if (!option) return;
    setOpen(false);
    setActiveIndex(-1);
    trigger?.focus();
    if (option.value !== props.value) props.onChange(option.value);
  };
  const moveActive = (delta: number) => {
    const count = props.options.length;
    if (!count) return;
    if (!open()) {
      openMenu(delta < 0 ? count - 1 : 0);
      setActiveIndex(delta < 0 ? count - 1 : 0);
      return;
    }
    const current = activeIndex();
    const next = current < 0 ? (delta < 0 ? count - 1 : 0) : (current + delta + count) % count;
    setActiveIndex(next);
  };

  onMount(() => {
    const onDocClick = (event: MouseEvent) => {
      if (!wrap.contains(event.target as Node)) closeMenu();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && open()) closeMenu();
    };
    document.addEventListener("click", onDocClick);
    document.addEventListener("keydown", onKey);
    onCleanup(() => {
      document.removeEventListener("click", onDocClick);
      document.removeEventListener("keydown", onKey);
    });
  });

  const currentLabel = () => {
    const found = props.options.find((option) => option.value === props.value);
    return found ? found.label : props.placeholder || t("Select");
  };
  let lastGroup = "";
  return (
    <div class={`at-dropdown${props.class ? ` ${props.class}` : ""}${open() ? " open" : ""}`} ref={wrap}>
      <button
        ref={trigger}
        id={`${uid}-trigger`}
        type="button"
        class="input at-dropdown-button"
        aria-haspopup="listbox"
        aria-expanded={open() ? "true" : "false"}
        aria-controls={open() ? `${uid}-list` : undefined}
        aria-activedescendant={open() && activeIndex() >= 0 ? optionId(activeIndex()) : undefined}
        aria-label={props.ariaLabel}
        onClick={(event) => {
          event.stopPropagation();
          if (open()) closeMenu();
          else openMenu();
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            moveActive(1);
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            moveActive(-1);
          } else if (event.key === "Home" && open()) {
            event.preventDefault();
            if (props.options.length) setActiveIndex(0);
          } else if (event.key === "End" && open()) {
            event.preventDefault();
            if (props.options.length) setActiveIndex(props.options.length - 1);
          } else if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            if (open() && activeIndex() >= 0) chooseIndex(activeIndex());
            else openMenu();
          } else if (event.key === "Escape") {
            if (open()) {
              event.preventDefault();
              event.stopPropagation();
              closeMenu(true);
            }
          } else if (event.key === "Tab" && open()) {
            closeMenu();
          }
        }}
      >
        <span class="at-dropdown-value">{currentLabel()}</span>
        <span class="at-dropdown-chevron"><ChevronIcon /></span>
      </button>
      <Show when={open()}>
        <div
          id={`${uid}-list`}
          class="header-menu at-dropdown-menu"
          role="listbox"
          aria-labelledby={`${uid}-trigger`}
          onClick={(event) => event.stopPropagation()}
        >
          <For each={props.options}>
            {(option, index) => {
              const hasGroup = Boolean(option.group);
              const showGroup = hasGroup && option.group !== lastGroup;
              if (hasGroup && showGroup) lastGroup = option.group || "";
              if (!hasGroup) lastGroup = "";
              return (
                <>
                  <Show when={showGroup}>
                    <div class="user-menu-role-label at-dropdown-group">{option.group}</div>
                  </Show>
                  <button
                    id={optionId(index())}
                    type="button"
                    tabIndex={-1}
                    class={`menu-item at-dropdown-option${option.value === props.value ? " selected" : ""}${index() === activeIndex() ? " active" : ""}`}
                    role="option"
                    aria-selected={option.value === props.value ? "true" : "false"}
                    onMouseEnter={() => setActiveIndex(index())}
                    onClick={(event) => {
                      event.stopPropagation();
                      chooseIndex(index());
                    }}
                  >
                    {option.label}
                  </button>
                </>
              );
            }}
          </For>
        </div>
      </Show>
    </div>
  );
}

function NativeSelectPicker(props: {
  select: HTMLSelectElement;
  label: string;
  placeholder?: string;
  skipEmpty?: boolean;
  class?: string;
}) {
  const options = readOptions(props.select, props.skipEmpty);
  const [value, setValue] = createSignal(props.select.value);
  const choose = (next: string) => {
    if (next === value()) return;
    setValue(next);
    props.select.value = next;
    props.select.dispatchEvent(new Event("change", { bubbles: true }));
  };
  return (
    <Dropdown
      options={options}
      value={value()}
      placeholder={props.placeholder}
      ariaLabel={props.label}
      class={props.class}
      onChange={choose}
    />
  );
}

function UserMenu(props: { model: AdminerModel }) {
  const [open, setOpen] = createSignal(false);
  let wrap!: HTMLDivElement;
  onMount(() => {
    const onDocClick = (event: MouseEvent) => {
      if (!wrap.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("click", onDocClick);
    document.addEventListener("keydown", onKey);
    onCleanup(() => {
      document.removeEventListener("click", onDocClick);
      document.removeEventListener("keydown", onKey);
    });
  });
  const username = () => props.model.username || t("Account");
  const themeOptions = (): Array<{ value: ThemeMode; label: string }> => [
    { value: "system", label: t("System") },
    { value: "light", label: t("Light") },
    { value: "dark", label: t("Dark") },
  ];
  const donationNote = () => {
    const template = t(
      "Adminer is free and developed by {author}. A donation helps support its development. {donate}",
    );
    return template.split(/(\{author\}|\{donate\})/g).map((part) => {
      if (part === "{author}") {
        return (
          <a href="https://www.vrana.cz/" target="_blank" rel="noreferrer noopener">
            Jakub Vrana
          </a>
        );
      }
      if (part === "{donate}") {
        return (
          <a href={props.model.donationHref} target="_blank" rel="noreferrer noopener">
            {t("Donate")}
          </a>
        );
      }
      return part;
    });
  };
  const logout = () => {
    const form = props.model.logoutForm;
    if (!form) return;
    const submit = form.querySelector<HTMLInputElement>('input[name="logout"]');
    setOpen(false);
    if (submit && typeof form.requestSubmit === "function") form.requestSubmit(submit);
    else if (submit) submit.click();
    else form.submit();
  };
  return (
    <div class="user-menu at-user-menu" ref={wrap}>
      <button
        type="button"
        class="user-menu-trigger"
        aria-haspopup="menu"
        aria-expanded={open() ? "true" : "false"}
        onClick={(event) => {
          event.stopPropagation();
          setOpen(!open());
        }}
      >
        <Avatar name={username()} />
        <span class="user-menu-copy">
          <span class="user-menu-name">{username()}</span>
          <Show when={props.model.adminerVersion}>
            <span class="user-menu-version">Adminer {props.model.adminerVersion}</span>
          </Show>
        </span>
        <span class="user-menu-chevron"><ChevronIcon /></span>
      </button>
      <Show when={open()}>
        <div class="header-menu user-menu-panel" role="menu" onClick={(event) => event.stopPropagation()}>
          <Show when={props.model.langSelect}>
            {(select) => (
              <div class="at-dropdown-row">
                <span class="user-menu-role-label at-menu-label">
                  <LanguageIcon />
                  {t("Language")}
                </span>
                <NativeSelectPicker select={select()} label={t("Language")} class="at-lang-picker" />
              </div>
            )}
          </Show>
          <div class="at-dropdown-row at-theme-row">
            <span class="user-menu-role-label">{t("Theme")}</span>
            <div class="at-theme-options" role="group" aria-label={t("Theme")}>
              <For each={themeOptions()}>
                {(option) => (
                  <button
                    type="button"
                    class={`at-theme-option${themeMode() === option.value ? " active" : ""}`}
                    aria-pressed={themeMode() === option.value ? "true" : "false"}
                    onClick={(event) => {
                      event.stopPropagation();
                      setThemeMode(option.value);
                    }}
                  >
                    {option.value === "system" ? (
                      <MonitorIcon />
                    ) : option.value === "light" ? (
                      <SunIcon />
                    ) : (
                      <MoonIcon />
                    )}
                    <span>{option.label}</span>
                  </button>
                )}
              </For>
            </div>
          </div>
          <Show when={props.model.donationHref && showDonationNote()}>
            <div class="user-menu-divider" aria-hidden="true" />
            <p class="user-menu-note">
              <For each={donationNote()}>{(part) => part}</For>
            </p>
          </Show>
          <Show when={props.model.logoutForm && showLogout()}>
            <div class="user-menu-divider" aria-hidden="true" />
            <button type="button" class="user-menu-logout" role="menuitem" onClick={logout}>
              <LogoutIcon />
              <span>{t("Log out")}</span>
            </button>
          </Show>
        </div>
      </Show>
    </div>
  );
}

function BreadcrumbActions(props: { model: AdminerModel }) {
  const [createOpen, setCreateOpen] = createSignal(false);
  let createWrap!: HTMLDivElement;
  const queryAction = () =>
    props.model.actions.find((action) => action.kind === "query") || null;
  const createActions = () => props.model.createActions;
  const singleCreateAction = () =>
    createActions().length === 1 ? createActions()[0] : null;

  onMount(() => {
    const onDocClick = (event: MouseEvent) => {
      const target = event.target as Node;
      if (createWrap && !createWrap.contains(target)) setCreateOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setCreateOpen(false);
    };
    document.addEventListener("click", onDocClick);
    document.addEventListener("keydown", onKey);
    onCleanup(() => {
      document.removeEventListener("click", onDocClick);
      document.removeEventListener("keydown", onKey);
    });
  });

  return (
    <div class="at-breadcrumb-database-actions">
      <Show when={queryAction()}>
        {(action) => (
          <a
            class="at-breadcrumb-action at-breadcrumb-query"
            href={action().href}
            title={t("Query")}
            aria-label={t("Query")}
          >
            <span class="at-query-glyph" aria-hidden="true">&gt;_</span>
          </a>
        )}
      </Show>
      <Show when={singleCreateAction()}>
        {(action) => (
          <a
            class="at-breadcrumb-action at-breadcrumb-create-button"
            href={action().href}
            title={action().label || t("New ...")}
            aria-label={action().label || t("New ...")}
          >
            <span class="at-breadcrumb-action-glyph" aria-hidden="true">+</span>
            <span class="at-breadcrumb-action-label">{t("New ...")}</span>
          </a>
        )}
      </Show>
      <Show when={createActions().length > 1}>
        <div class="at-new-menu at-breadcrumb-create-menu" ref={createWrap}>
          <button
            type="button"
            class="at-breadcrumb-action at-breadcrumb-create-button"
            aria-haspopup="menu"
            aria-expanded={createOpen() ? "true" : "false"}
            aria-label={t("New ...")}
            title={t("New ...")}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setCreateOpen(!createOpen());
            }}
          >
            <span class="at-breadcrumb-action-glyph" aria-hidden="true">+</span>
            <span class="at-breadcrumb-action-label">{t("New ...")}</span>
            <span class="at-breadcrumb-action-arrow" aria-hidden="true"><ChevronIcon /></span>
          </button>
          <Show when={createOpen()}>
            <div class="at-new-menu-list at-create-menu-list" role="menu">
              <For each={createActions()}>
                {(action) => (
                  <a
                    class={`at-action-link at-action-${action.kind}`}
                    href={action.href}
                    onClick={() => setCreateOpen(false)}
                  >
                    {action.label}
                  </a>
                )}
              </For>
            </div>
          </Show>
        </div>
      </Show>
    </div>
  );
}

function Sidebar(props: { model: AdminerModel }) {
  const [query, setQuery] = createSignal("");
  const [shown, setShown] = createSignal(props.model.tableCount);
  const [loginsCollapsed, setLoginsCollapsed] = createSignal(false);
  const [actionsOpen, setActionsOpen] = createSignal(false);
  let actionsWrap!: HTMLDivElement;
  let tablesHost!: HTMLDivElement;
  let loginsHost!: HTMLDivElement;
  const createDatabaseAction = () =>
    showCreateDatabase() ? props.model.databaseCreate : null;
  const moreActions = () =>
    props.model.actions.filter(
      (action) => action.kind !== "create" && action.kind !== "query",
    );
  const hasSearchableNav = () =>
    Boolean(props.model.tables || props.model.databases || props.model.logins);

  onMount(() => {
    if (props.model.tables) {
      tablesHost.appendChild(props.model.tables);
      props.model.tables.hidden = props.model.tableCount === 0;
    }
    if (props.model.logins) loginsHost.appendChild(props.model.logins);
    const onDocClick = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!actionsWrap.contains(target)) setActionsOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setActionsOpen(false);
    };
    document.addEventListener("click", onDocClick);
    document.addEventListener("keydown", onKey);
    onCleanup(() => {
      document.removeEventListener("click", onDocClick);
      document.removeEventListener("keydown", onKey);
    });
  });

  const filterTables = (value: string) => {
    setQuery(value);
    if (!props.model.tables) {
      setShown(0);
      return;
    }
    const needle = value.trim().toLowerCase();
    let count = 0;
    for (const item of Array.from(props.model.tables.querySelectorAll("li"))) {
      const match = !needle || (item.textContent || "").toLowerCase().includes(needle);
      item.hidden = !match;
      if (match) count++;
    }
    setShown(count);
    if (needle) announce(t("{count} tables match the search", { count }));
  };
  const emptyText = () => {
    if (props.model.tableCount === 0) return t("No tables in this database.");
    if (shown() === 0) return t("No matching tables.");
    return "";
  };
  const visibleDatabases = () => {
    const list = props.model.databases || [];
    const needle = query().trim().toLowerCase();
    if (!needle) return list;
    return list.filter((db) => db.name.toLowerCase().includes(needle));
  };
  const searchLabel = () => (props.model.databases ? t("Search databases") : t("Search tables"));
  const renderAction = (action: ActionLink) => (
    <a
      class={`at-action-link at-action-${action.kind}`}
      href={action.href}
      onClick={() => {
        setActionsOpen(false);
      }}
    >
      {action.label}
    </a>
  );

  return (
    <aside id="at-sidebar" class="at-sidebar" aria-label={t("Database navigation")}>
      <div class="at-sidebar-tools">
        <div class="at-sidebar-search">
          <Show when={hasSearchableNav()}>
            <span class="at-sidebar-search-icon" aria-hidden="true"><SearchIcon /></span>
            <input
              type="search"
              placeholder={searchLabel()}
              aria-label={searchLabel()}
              value={query()}
              onInput={(event) => filterTables(event.currentTarget.value)}
            />
          </Show>
          <Show when={moreActions().length > 0}>
            <div class="at-new-menu" ref={actionsWrap}>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                class="at-new-button"
                aria-haspopup="menu"
                aria-expanded={actionsOpen() ? "true" : "false"}
                aria-label={t("More actions")}
                title={t("Actions")}
                onClick={(event) => {
                  event.stopPropagation();
                  setActionsOpen(!actionsOpen());
                }}
              >
                <span class="at-new-ellipsis" aria-hidden="true">⋮</span>
              </Button>
              <Show when={actionsOpen()}>
                <div class="at-new-menu-list" role="menu">
                  <For each={moreActions()}>{(action) => renderAction(action)}</For>
                </div>
              </Show>
            </div>
          </Show>
        </div>
      </div>

      <Show when={props.model.databases}>
        <div class="at-sidebar-section at-sidebar-databases">
          <div class="at-sidebar-section-heading">
            <span>{t("Databases ({count})", { count: props.model.databases!.length })}</span>
            <div class="at-sidebar-section-actions">
              <Show when={createDatabaseAction()}>
                {(action) => (
                  <a
                    class="at-sidebar-section-action at-sidebar-database-add"
                    href={action().href}
                    title={action().label || t("Create database")}
                    aria-label={action().label || t("Create database")}
                  >
                    <span aria-hidden="true">+</span>
                  </a>
                )}
              </Show>
            </div>
          </div>
          <div class="at-sidebar-section-body">
            <ul class="at-sidebar-list at-sidebar-database-list">
              <For each={visibleDatabases()}>
                {(db) => (
                  <li>
                    <a
                      class="at-table-link at-database-link at-database-open"
                      href={db.href}
                      title={t("Open database {name}", { name: db.name })}
                      aria-label={t("Open database {name}", { name: db.name })}
                    >
                      {db.name}
                    </a>
                  </li>
                )}
              </For>
            </ul>
            <Show when={visibleDatabases().length === 0}>
              <div class="at-sidebar-empty">{t("No matching databases.")}</div>
            </Show>
          </div>
        </div>
      </Show>

      <Show when={props.model.tables}>
        <div class="at-sidebar-section">
          <div class="at-sidebar-section-heading">
            <span>{t("Tables ({count})", { count: props.model.tableCount })}</span>
          </div>
          <div class="at-sidebar-section-body">
            <div ref={tablesHost} />
            <Show when={emptyText()}>
              <div class="at-sidebar-empty">{emptyText()}</div>
            </Show>
          </div>
        </div>
      </Show>

      <Show when={props.model.logins}>
        <div class="at-sidebar-section at-sidebar-logins">
          <button
            type="button"
            class="at-sidebar-section-toggle"
            aria-expanded={loginsCollapsed() ? "false" : "true"}
            onClick={() => setLoginsCollapsed(!loginsCollapsed())}
          >
            <span>{t("Logins")}</span>
          </button>
          <div class="at-sidebar-section-body" ref={loginsHost} hidden={loginsCollapsed()} />
        </div>
      </Show>
    </aside>
  );
}

function pageItems(pages: number, current: number): Array<number | "ellipsis"> {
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

function Pagination(props: {
  rows: HTMLTableRowElement[];
  totalRows: number;
  ensureRows: (needed: number) => Promise<number>;
}) {
  const [pageSize, setPageSize] = createSignal(25);
  const [page, setPage] = createSignal(0);
  let jumpInput: HTMLInputElement | undefined;
  const [loadedRows, setLoadedRows] = createSignal(props.rows.length);
  const [loading, setLoading] = createSignal(false);
  const total = () => Math.max(props.totalRows, props.rows.length);
  const pages = createMemo(() => Math.max(1, Math.ceil(total() / pageSize())));
  const safePage = () => Math.min(Math.max(0, page()), pages() - 1);
  const rangeStart = () => safePage() * pageSize();
  const rangeEnd = () => Math.min(total(), rangeStart() + pageSize());
  const items = createMemo(() => pageItems(pages(), safePage()));

  createEffect(() => {
    const start = rangeStart();
    const end = rangeEnd();
    const loaded = loadedRows();
    props.rows.forEach((row, index) => {
      row.hidden = index < start || index >= Math.min(end, loaded);
    });
    if (end > loaded) {
      setLoading(true);
      props
        .ensureRows(end)
        .then((count) => setLoadedRows(count))
        .catch(() => undefined)
        .finally(() => setLoading(false));
    }
  });

  const info = () => {
    if (loading()) return t("Loading rows\u2026");
    if (total() === 0) return t("No rows");
    return t("Showing {start}\u2013{end} of {total} rows", {
      start: rangeStart() + 1,
      end: rangeEnd(),
      total: total(),
    });
  };

  return (
    <div
      class="at-data-pagination"
      hidden={total() <= 10}
      aria-busy={loading() ? "true" : "false"}
    >
      <span class="at-pagination-info">{info()}</span>
      <div class="at-pagination-controls">
        <label class="at-page-size">
          {t("Rows per page")}
          <select
            aria-label={t("Rows per page")}
            value={String(pageSize())}
            disabled={loading()}
            onChange={(event) => {
              setPageSize(Number(event.currentTarget.value) || 25);
              setPage(0);
            }}
          >
            <option value="10">10</option>
            <option value="25">25</option>
            <option value="50">50</option>
            <option value="100">100</option>
          </select>
        </label>
        <form
          class="at-page-jump"
          onSubmit={(event) => {
            event.preventDefault();
            const value = Number(jumpInput?.value);
            if (!Number.isFinite(value)) return;
            setPage(Math.min(Math.max(1, Math.trunc(value)), pages()) - 1);
            if (jumpInput) jumpInput.value = "";
          }}
        >
          <input
            ref={jumpInput}
            type="number"
            inputmode="numeric"
            min="1"
            max={pages()}
            placeholder={t("Page")}
            aria-label={t("Go to page")}
            title={t("Go to page")}
          />
          <Button type="submit" variant="secondary" size="sm" disabled={loading()}>
            {t("Go")}
          </Button>
        </form>
        <span class="at-page-nav">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            class="at-page-button at-page-prev"
            title={t("Previous page")}
            aria-label={t("Previous page")}
            disabled={loading() || safePage() === 0}
            onClick={() => setPage(Math.max(0, safePage() - 1))}
          >
            <span aria-hidden="true">‹</span>
          </Button>
          <span class="at-page-numbers">
            <For each={items()}>
              {(item) =>
                item === "ellipsis" ? (
                  <span class="at-page-ellipsis">…</span>
                ) : (
                  <Button
                    type="button"
                    variant={item === safePage() ? "primary" : "ghost"}
                    size="sm"
                    class={`at-page-number${item === safePage() ? " active" : ""}`}
                    aria-current={item === safePage() ? "page" : undefined}
                    disabled={loading()}
                    onClick={() => setPage(item)}
                  >
                    {item + 1}
                  </Button>
                )
              }
            </For>
          </span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            class="at-page-button at-page-next"
            title={t("Next page")}
            aria-label={t("Next page")}
            disabled={loading() || safePage() >= pages() - 1}
            onClick={() => setPage(Math.min(pages() - 1, safePage() + 1))}
          >
            <span aria-hidden="true">›</span>
          </Button>
        </span>
      </div>
    </div>
  );
}

function StructureTabs(props: { sections: StructureSection[] }) {
  const initial =
    props.sections.find(
      (section) =>
        location.hash === `#${section.key === "foreign" ? "foreign-keys" : section.key}`,
    )?.key ||
    props.sections[0]?.key ||
    "columns";
  const [active, setActive] = createSignal(initial);
  createEffect(() => {
    const activeKey = active();
    for (const section of props.sections) {
      section.panel.hidden = section.key !== activeKey;
    }
  });
  const tabs = () =>
    props.sections.map((section) => ({
      id: section.key,
      label: section.label,
      badge: section.count,
    }));
  return (
    <div class="at-section-tabs-host" role="tablist" aria-label={t("Table structure sections")}>
      <TabBar tabs={tabs()} active={active()} onSelect={(id) => setActive(id)} />
    </div>
  );
}

interface SearchEntry {
  name: string;
  href: string;
  kind: string;
}

function GlobalSearch(props: {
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

function Header(props: { model: AdminerModel }) {
  return (
    <header class="at-adminer-header">
      <div class="at-header-inner">
        <div class="at-header-left">
          <span class="header-brand at-brand" aria-label={themeBrand().title}>
            <span class="brand-mark">
              <BrandMark />
            </span>
          </span>
          <Show when={props.model.dbSelect}>
            {(select) => (
              <div class="at-db-picker">
                <span class="at-db-label">{t("Database:")}</span>
                <NativeSelectPicker
                  select={select()}
                  label={t("Database")}
                  placeholder={t("Select database")}
                  skipEmpty
                  class="at-db-picker-select"
                />
              </div>
            )}
          </Show>
        </div>
        <div class="at-header-right">
          <GlobalSearch
            element={props.model.jumpSearch}
            breadcrumb={props.model.breadcrumb}
            actions={props.model.actions}
          />
          <Show
            when={props.model.username}
            fallback={
              <Show when={props.model.langSelect}>
                {(select) => <NativeSelectPicker select={select()} label={t("Language")} class="at-lang-picker" />}
              </Show>
            }
          >
            <UserMenu model={props.model} />
          </Show>
        </div>
      </div>
    </header>
  );
}

export function AdminerApp(props: { model: AdminerModel }): JSX.Element {
  const model = props.model;
  const [sidebarCollapsed, setSidebarCollapsed] = createSignal(false);
  const [sidebarOpen, setSidebarOpen] = createSignal(false);
  let breadcrumbHost!: HTMLDivElement;
  let contentHost!: HTMLDivElement;
  let hiddenFormsHost!: HTMLDivElement;

  try {
    const stored = localStorage.getItem("adminerThemeSidebarCollapsed");
    setSidebarCollapsed(stored === "1" || stored === "0" ? stored === "1" : defaultSidebarCollapsed());
  } catch {
    setSidebarCollapsed(defaultSidebarCollapsed());
  }

  createEffect(() => {
    document.body.classList.add("at-has-sidebar");
    document.body.classList.toggle("at-sidebar-collapsed", sidebarCollapsed());
    document.body.classList.toggle("at-sidebar-open", sidebarOpen());
  });
  onCleanup(() => {
    document.body.classList.remove("at-has-sidebar", "at-sidebar-collapsed", "at-sidebar-open");
  });

  const toggleSidebar = () => {
    if (window.matchMedia("(max-width: 900px)").matches) {
      setSidebarOpen(!sidebarOpen());
      return;
    }
    const collapsed = !sidebarCollapsed();
    setSidebarCollapsed(collapsed);
    try {
      localStorage.setItem("adminerThemeSidebarCollapsed", collapsed ? "1" : "0");
    } catch {
      // Ignore storage errors.
    }
  };

  onMount(() => {
    if (model.breadcrumb && breadcrumbHost) breadcrumbHost.appendChild(model.breadcrumb);
    if (model.content && contentHost) contentHost.appendChild(model.content);
    if (hiddenFormsHost) {
      if (model.dbForm) hiddenFormsHost.appendChild(model.dbForm);
      if (model.langForm) hiddenFormsHost.appendChild(model.langForm);
      if (model.logoutForm) hiddenFormsHost.appendChild(model.logoutForm);
    }
  });

  if (model.loginPage) {
    return (
      <div class="login-screen at-login-shell">
        <div class="at-login-panel">
          <div class="login-brand" aria-label={t("Adminer theme")}>
            <span class="brand-mark login-brand-mark">
              <BrandMark class="login-logo" />
            </span>
            <div>
              <h1>{themeBrand().title}</h1>
              <p>{themeBrand().subtitle}</p>
            </div>
          </div>
          <div class="at-login-content" ref={contentHost} />
        </div>
      </div>
    );
  }

  return (
    <div class="at-adminer">
      <Header model={model} />
      <Show when={model.breadcrumb}>
        {(breadcrumb) => (
          <Portal mount={breadcrumb()}>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              class="at-sidebar-toggle at-breadcrumb-toggle"
              title={t("Toggle sidebar")}
              aria-label={t("Toggle sidebar")}
              aria-expanded={!sidebarCollapsed() || sidebarOpen() ? "true" : "false"}
              icon={<SidebarIcon />}
              onClick={toggleSidebar}
            />
          </Portal>
        )}
      </Show>
      <div class="at-adminer-body">
        <Sidebar model={model} />
        <div class="at-sidebar-backdrop" onClick={() => setSidebarOpen(false)} />
        <main class="at-adminer-main">
          <div class="at-pagebar" ref={breadcrumbHost} />
          <div class="at-content-slot" ref={contentHost} />
        </main>
      </div>
      <div class="at-native-forms" hidden ref={hiddenFormsHost} />
      <Show when={model.breadcrumbActionsHost}>
        {(actionsHost) => (
          <Portal mount={actionsHost()}>
            <BreadcrumbActions model={model} />
          </Portal>
        )}
      </Show>
      <Show when={model.dataPage}>
        {(dataPage) => (
          <Show when={dataPage().paginationHost}>
            <Portal mount={dataPage().paginationHost}>
              <Pagination
                rows={dataPage().rows}
                totalRows={dataPage().totalRows}
                ensureRows={dataPage().ensureRows}
              />
            </Portal>
          </Show>
        )}
      </Show>
      <Show when={model.structurePage}>
        {(structurePage) => (
          <Portal mount={structurePage().tabsHost}>
            <StructureTabs sections={structurePage().sections} />
          </Portal>
        )}
      </Show>
    </div>
  );
}
