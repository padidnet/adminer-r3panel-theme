export interface ActionLink {
  href: string;
  label: string;
  kind: "create" | "database" | "query" | "import" | "export" | "schema" | "other";
}

export interface DatabaseLink {
  name: string;
  href: string;
}

export interface DataPageModel {
  resultForm: HTMLFormElement;
  rows: HTMLTableRowElement[];
  totalRows: number;
  ensureRows: (needed: number) => Promise<number>;
  paginationHost: HTMLElement;
}

export interface StructureSection {
  key: string;
  label: string;
  count: number;
  panel: HTMLElement;
}

export interface StructurePageModel {
  tabsHost: HTMLElement;
  sections: StructureSection[];
}

export interface AdminerModel {
  loginPage: boolean;
  username: string;
  adminerVersion: string;
  donationHref: string;
  dbSelect: HTMLSelectElement | null;
  dbForm: HTMLFormElement | null;
  langSelect: HTMLSelectElement | null;
  langForm: HTMLFormElement | null;
  logoutForm: HTMLFormElement | null;
  tables: HTMLUListElement | null;
  tableCount: number;
  databases: DatabaseLink[] | null;
  databaseCreate: ActionLink | null;
  createActions: ActionLink[];
  jumpSearch: HTMLElement | null;
  logins: HTMLElement | null;
  actions: ActionLink[];
  breadcrumb: HTMLElement | null;
  breadcrumbActionsHost: HTMLElement | null;
  content: HTMLElement | null;
  dataPage: DataPageModel | null;
  structurePage: StructurePageModel | null;
}

export type NavigateFn = (
  url: string,
  opts?: { push?: boolean; scroll?: number },
) => void;
