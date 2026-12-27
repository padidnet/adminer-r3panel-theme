import { Show, createEffect, createSignal, onCleanup, onMount, type JSX } from "solid-js";
import { Portal } from "solid-js/web";
import { Button } from "./ui/Button";
import { BrandMark } from "./ui/Brand";
import { defaultSidebarCollapsed, themeBrand } from "./config";
import { t } from "./i18n";
import type { AdminerModel } from "./types";
import { BreadcrumbActions } from "./components/BreadcrumbActions";
import { Header } from "./components/Header";
import { Pagination } from "./components/Pagination";
import { Sidebar } from "./components/Sidebar";
import { StructureTabs } from "./components/StructureTabs";
import { SidebarIcon } from "./components/icons";
import { menuFocusables } from "./components/menu";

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

  createEffect(() => {
    if (!sidebarOpen()) return;
    if (!window.matchMedia("(max-width: 900px)").matches) return;
    requestAnimationFrame(() => {
      const sidebar = document.querySelector<HTMLElement>(".at-sidebar");
      menuFocusables(sidebar)[0]?.focus();
    });
  });

  onMount(() => {
    const onSidebarKeyDown = (event: KeyboardEvent) => {
      if (!sidebarOpen() || !window.matchMedia("(max-width: 900px)").matches) return;
      const sidebar = document.querySelector<HTMLElement>(".at-sidebar");
      const toggle = document.querySelector<HTMLElement>(".at-sidebar-toggle");
      if (event.key === "Escape") {
        event.preventDefault();
        setSidebarOpen(false);
        toggle?.focus();
        return;
      }
      if (event.key !== "Tab" || !sidebar) return;
      const items = menuFocusables(sidebar);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !sidebar.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !sidebar.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onSidebarKeyDown);
    if (model.breadcrumb && breadcrumbHost) breadcrumbHost.appendChild(model.breadcrumb);
    if (model.content && contentHost) contentHost.appendChild(model.content);
    if (hiddenFormsHost) {
      if (model.dbForm) hiddenFormsHost.appendChild(model.dbForm);
      if (model.langForm) hiddenFormsHost.appendChild(model.langForm);
      if (model.logoutForm) hiddenFormsHost.appendChild(model.logoutForm);
    }
    onCleanup(() => document.removeEventListener("keydown", onSidebarKeyDown));
  });

  if (model.loginPage) {
    return (
      <div class="login-screen at-login-shell">
        <a class="at-skip-link" href="#at-login-content">{t("Skip to login form")}</a>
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
          <div class="at-login-content" id="at-login-content" ref={contentHost} />
        </div>
      </div>
    );
  }

  return (
    <div class="at-adminer">
      <a class="at-skip-link" href="#at-main-content">{t("Skip to content")}</a>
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
        <main class="at-adminer-main" id="at-main-content" tabIndex={-1}>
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
