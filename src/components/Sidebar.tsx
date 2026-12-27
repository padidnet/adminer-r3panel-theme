import { For, Show, createSignal, onCleanup, onMount } from "solid-js";
import { Button } from "../ui/Button";
import { showCreateDatabase } from "../config";
import { t } from "../i18n";
import type { ActionLink, AdminerModel } from "../types";
import { announce } from "../a11y";
import { SearchIcon } from "./icons";
import { focusMenuEdge, menuFocusables, navigateMenu } from "./menu";

export function Sidebar(props: { model: AdminerModel }) {
  const [query, setQuery] = createSignal("");
  const [shown, setShown] = createSignal(props.model.tableCount);
  const [loginsCollapsed, setLoginsCollapsed] = createSignal(false);
  const [actionsOpen, setActionsOpen] = createSignal(false);
  let actionsWrap!: HTMLDivElement;
  let actionsButton!: HTMLButtonElement;
  let actionsMenu: HTMLDivElement | undefined;
  let tablesHost!: HTMLDivElement;
  let loginsHost!: HTMLDivElement;
  let sidebarEl!: HTMLElement;
  let toolsEl!: HTMLDivElement;
  let scrollEl!: HTMLDivElement;
  let footerEl: HTMLDivElement | undefined;
  const closeActions = (focusTrigger = false) => {
    setActionsOpen(false);
    if (focusTrigger) requestAnimationFrame(() => actionsButton?.focus());
  };
  const openActions = (focusFirst = false, focusLast = false) => {
    setActionsOpen(true);
    if (focusFirst || focusLast) {
      requestAnimationFrame(() => focusMenuEdge(actionsMenu, focusLast));
    }
  };
  const createDatabaseAction = () =>
    showCreateDatabase() ? props.model.databaseCreate : null;
  const importAction = () =>
    props.model.actions.find((action) => action.kind === "import") || null;
  const exportAction = () =>
    props.model.actions.find((action) => action.kind === "export") || null;
  const moreActions = () =>
    props.model.actions.filter(
      (action) =>
        action.kind !== "create" &&
        action.kind !== "query" &&
        action.kind !== "import" &&
        action.kind !== "export",
    );
  const hasSearchableNav = () =>
    Boolean(props.model.tables || props.model.databases || props.model.logins);

  onMount(() => {
    if (props.model.tables) {
      tablesHost.appendChild(props.model.tables);
      props.model.tables.hidden = props.model.tableCount === 0;
    }
    if (props.model.logins) loginsHost.appendChild(props.model.logins);

    let frame = 0;
    const clearSidebarStyles = () => {
      sidebarEl.style.removeProperty("height");
      sidebarEl.style.removeProperty("min-height");
      sidebarEl.style.removeProperty("max-height");
    };
    const syncSidebarHeight = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (window.matchMedia("(max-width: 900px)").matches) {
          clearSidebarStyles();
          return;
        }
        const computed = getComputedStyle(sidebarEl);
        const stickyTop = parseFloat(computed.top) || 80;
        const available = Math.max(220, window.innerHeight - stickyTop - 20);
        const chrome =
          toolsEl.offsetHeight +
          (footerEl?.offsetHeight || 0) +
          (sidebarEl.offsetHeight - sidebarEl.clientHeight);
        const natural = Math.ceil(chrome + scrollEl.scrollHeight);
        const minHeight = Math.min(260, available);
        const snapToBottom = natural >= available * 0.9;
        const target = Math.max(minHeight, Math.min(available, snapToBottom ? available : natural));
        sidebarEl.style.minHeight = `${minHeight}px`;
        sidebarEl.style.maxHeight = `${available}px`;
        sidebarEl.style.height = `${target}px`;
      });
    };
    const observer = new MutationObserver(syncSidebarHeight);
    observer.observe(sidebarEl, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["hidden", "class", "open"],
    });
    window.addEventListener("resize", syncSidebarHeight);
    if (document.fonts?.ready) void document.fonts.ready.then(syncSidebarHeight).catch(() => undefined);
    syncSidebarHeight();

    const onDocClick = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!actionsWrap?.contains(target)) closeActions();
    };
    document.addEventListener("click", onDocClick);
    onCleanup(() => {
      observer.disconnect();
      window.removeEventListener("resize", syncSidebarHeight);
      if (frame) cancelAnimationFrame(frame);
      document.removeEventListener("click", onDocClick);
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
      role="menuitem"
      tabIndex={-1}
      onClick={() => {
        closeActions();
      }}
    >
      {action.label}
    </a>
  );

  return (
    <aside id="at-sidebar" class="at-sidebar" ref={sidebarEl} aria-label={t("Database navigation")}>
      <div class="at-sidebar-tools" ref={toolsEl}>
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
                ref={actionsButton}
                type="button"
                variant="ghost"
                size="sm"
                class="at-new-button"
                aria-haspopup="menu"
                aria-expanded={actionsOpen() ? "true" : "false"}
                aria-controls={actionsOpen() ? "at-sidebar-actions-menu" : undefined}
                aria-label={t("More actions")}
                title={t("Actions")}
                onClick={(event) => {
                  event.stopPropagation();
                  if (actionsOpen()) closeActions();
                  else openActions();
                }}
                onKeyDown={(event) => {
                  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                    event.preventDefault();
                    if (actionsOpen()) {
                      const items = menuFocusables(actionsMenu);
                      if (!items.length) return;
                      (event.key === "ArrowUp" ? items[items.length - 1] : items[0]).focus();
                    } else {
                      openActions(event.key !== "ArrowUp", event.key === "ArrowUp");
                    }
                  } else if (event.key === "Escape" && actionsOpen()) {
                    event.preventDefault();
                    closeActions(true);
                  }
                }}
              >
                <span class="at-new-ellipsis" aria-hidden="true">⋮</span>
              </Button>
              <Show when={actionsOpen()}>
                <div
                  id="at-sidebar-actions-menu"
                  ref={actionsMenu}
                  class="at-new-menu-list"
                  role="menu"
                  onKeyDown={(event) =>
                    navigateMenu(event, actionsMenu, () => closeActions(), actionsButton)
                  }
                >
                  <For each={moreActions()}>{(action) => renderAction(action)}</For>
                </div>
              </Show>
            </div>
          </Show>
        </div>
      </div>

      <div class="at-sidebar-scroll" ref={scrollEl}>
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
      </div>

      <Show when={importAction() || exportAction()}>
        <div class="at-sidebar-footer" ref={footerEl}>
          <Show when={importAction()}>
            {(action) => (
              <a
                class="at-sidebar-footer-action at-action-import"
                href={action().href}
                title={action().label}
                aria-label={action().label}
              >
                <span class="at-sidebar-footer-action-label">{action().label}</span>
              </a>
            )}
          </Show>
          <Show when={exportAction()}>
            {(action) => (
              <a
                class="at-sidebar-footer-action at-action-export"
                href={action().href}
                title={action().label}
                aria-label={action().label}
              >
                <span class="at-sidebar-footer-action-label">{action().label}</span>
              </a>
            )}
          </Show>
        </div>
      </Show>
    </aside>
  );
}

