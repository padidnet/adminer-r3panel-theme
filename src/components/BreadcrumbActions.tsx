import { For, Show, createSignal, onCleanup, onMount } from "solid-js";
import { t } from "../i18n";
import type { AdminerModel } from "../types";
import { ChevronIcon } from "./icons";
import { menuFocusables, navigateMenu } from "./menu";

export function BreadcrumbActions(props: { model: AdminerModel }) {
  const [createOpen, setCreateOpen] = createSignal(false);
  let createWrap!: HTMLDivElement;
  let createButton!: HTMLButtonElement;
  let createMenuEl: HTMLDivElement | undefined;
  const closeCreate = (focusTrigger = false) => {
    setCreateOpen(false);
    if (focusTrigger) requestAnimationFrame(() => createButton?.focus());
  };
  const openCreate = (focusFirst = false, focusLast = false) => {
    setCreateOpen(true);
    if (focusFirst || focusLast) {
      requestAnimationFrame(() => {
        const items = menuFocusables(createMenuEl);
        if (!items.length) return;
        (focusLast ? items[items.length - 1] : items[0]).focus();
      });
    }
  };
  const queryAction = () =>
    props.model.actions.find((action) => action.kind === "query") || null;
  const importAction = () =>
    props.model.actions.find((action) => action.kind === "import") || null;
  const exportAction = () =>
    props.model.actions.find((action) => action.kind === "export") || null;
  const createActions = () => props.model.createActions;
  const singleCreateAction = () =>
    createActions().length === 1 ? createActions()[0] : null;

  onMount(() => {
    const onDocClick = (event: MouseEvent) => {
      const target = event.target as Node;
      if (createWrap && !createWrap.contains(target)) closeCreate();
    };
    document.addEventListener("click", onDocClick);
    onCleanup(() => document.removeEventListener("click", onDocClick));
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
            ref={createButton}
            type="button"
            class="at-breadcrumb-action at-breadcrumb-create-button"
            aria-haspopup="menu"
            aria-expanded={createOpen() ? "true" : "false"}
            aria-controls={createOpen() ? "at-create-menu-list" : undefined}
            aria-label={t("New ...")}
            title={t("New ...")}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              if (createOpen()) closeCreate();
              else openCreate();
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                if (createOpen()) {
                  const items = menuFocusables(createMenuEl);
                  if (!items.length) return;
                  (event.key === "ArrowUp" ? items[items.length - 1] : items[0]).focus();
                } else {
                  openCreate(event.key !== "ArrowUp", event.key === "ArrowUp");
                }
              } else if (event.key === "Escape" && createOpen()) {
                event.preventDefault();
                closeCreate(true);
              }
            }}
          >
            <span class="at-breadcrumb-action-glyph" aria-hidden="true">+</span>
            <span class="at-breadcrumb-action-label">{t("New ...")}</span>
            <span class="at-breadcrumb-action-arrow" aria-hidden="true"><ChevronIcon /></span>
          </button>
          <Show when={createOpen()}>
            <div
              id="at-create-menu-list"
              ref={createMenuEl}
              class="at-new-menu-list at-create-menu-list"
              role="menu"
              onKeyDown={(event) =>
                navigateMenu(event, createMenuEl, () => closeCreate(), createButton)
              }
            >
              <For each={createActions()}>
                {(action) => (
                  <a
                    class={`at-action-link at-action-${action.kind}`}
                    href={action.href}
                    role="menuitem"
                    tabIndex={-1}
                    onClick={() => closeCreate()}
                  >
                    {action.label}
                  </a>
                )}
              </For>
            </div>
          </Show>
        </div>
      </Show>
      <Show when={importAction()}>
        {(action) => (
          <a
            class="at-breadcrumb-action at-breadcrumb-secondary at-action-import"
            href={action().href}
            title={action().label}
            aria-label={action().label}
          >
            <span class="at-breadcrumb-action-label">{action().label}</span>
          </a>
        )}
      </Show>
      <Show when={exportAction()}>
        {(action) => (
          <a
            class="at-breadcrumb-action at-breadcrumb-secondary at-action-export"
            href={action().href}
            title={action().label}
            aria-label={action().label}
          >
            <span class="at-breadcrumb-action-label">{action().label}</span>
          </a>
        )}
      </Show>
    </div>
  );
}

