export interface ActionLink {
  href: string;
  label: string;
  kind: "create" | "query" | "import" | "export" | "other";
}

export interface DatabaseLink {
  name: string;
  href: string;
}

export interface DataPageModel {
  resultForm: HTMLFormElement;
  rows: HTMLTableRowElement[];
  paginationHost: HTMLElement;
  searchToggle: HTMLButtonElement | null;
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
  donationHref: string;
  dbSelect: HTMLSelectElement | null;
  dbForm: HTMLFormElement | null;
  langSelect: HTMLSelectElement | null;
  langForm: HTMLFormElement | null;
  logoutForm: HTMLFormElement | null;
  tables: HTMLUListElement | null;
  tableCount: number;
  databases: DatabaseLink[] | null;
  jumpSearch: HTMLElement | null;
  tableSearchToggle: HTMLButtonElement | null;
  logins: HTMLElement | null;
  actions: ActionLink[];
  breadcrumb: HTMLElement | null;
  content: HTMLElement | null;
  dataPage: DataPageModel | null;
  structurePage: StructurePageModel | null;
}

export type NavigateFn = (
  url: string,
  opts?: { push?: boolean; scroll?: number },
) => void;
