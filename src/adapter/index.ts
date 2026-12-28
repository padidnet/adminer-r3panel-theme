import type { ActionLink, AdminerModel, DatabaseLink, NavigateFn } from "../types";
import { directChildren, ensureBreadcrumbTrail } from "./common";
import {
  extractActionLinks,
  prepareDatabaseListPage,
  prepareDatabasePage,
  prepareTableList,
} from "./database";
import { prepareTablePage } from "./dataGrid";
import {
  prepareCreateTable,
  prepareEditFormPage,
  prepareExportPage,
  prepareGenericForms,
  prepareImportPage,
  prepareLoginForm,
  prepareSchemaPage,
  prepareSqlPage,
} from "./forms";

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
  if (breadcrumb && !loginPage) ensureBreadcrumbTrail(breadcrumb);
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
    breadcrumb &&
    (actions.some((action) => action.kind === "query") ||
      createActions.length > 0)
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
