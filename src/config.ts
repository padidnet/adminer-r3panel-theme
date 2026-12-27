import { createSignal } from "solid-js";
import { announce } from "./a11y";

export interface ThemeBrand {
  title?: string;
  subtitle?: string;
  logo?: string;
}

export type ThemeDensity = "compact" | "comfortable" | "spacious";
export type ThemeSidebarDefault = "expanded" | "collapsed";

export interface ThemeConfig {
  brand?: ThemeBrand;
  /** Light-theme token overrides (CSS custom property names with or without `--`). */
  tokens?: Record<string, string>;
  /** Dark-theme token overrides. Falls back to `tokens` when omitted. */
  darkTokens?: Record<string, string>;
  /** Initial theme when the visitor has not chosen one. Defaults to "system". */
  defaultTheme?: ThemeMode;
  /** Table/form spacing preset. Defaults to "comfortable". */
  density?: ThemeDensity;
  /** Optional data-grid row height in pixels (overrides row padding). */
  rowHeight?: number;
  /** Initial sidebar state on desktop when no stored preference exists. */
  sidebarDefault?: ThemeSidebarDefault;
  /** Default rows per page for data/list grids. Defaults to 25. */
  defaultPageSize?: number;
  /** Remember the visitor's page-size choice in localStorage. Defaults to false. */
  persistPageSize?: boolean;
  /** Show the per-row copy action column. Defaults to true. */
  showCopyColumn?: boolean;
  /** Optional Adminer sections/features to hide. Defaults to none. */
  hiddenSections?: string[];
  /** Show the small Adminer author/donation note in the account menu. Defaults to true. */
  showDonationNote?: boolean;
  /** Show the database creation "+" action when Adminer exposes it. Defaults to true. */
  showCreateDatabase?: boolean;
  /** Show the logout action in the account menu. Defaults to true. */
  showLogout?: boolean;
  /** Optional per-language overrides for theme labels, keyed by the English source string. */
  translations?: Record<string, string>;
}

export interface AdminerThemeApi {
  version: string;
  getConfig: () => ThemeConfig;
  getTheme: () => ThemeMode;
  getResolvedTheme: () => "light" | "dark";
  setTheme: (mode: ThemeMode) => void;
  announce: (message: string) => void;
  isSectionHidden: (name: string) => boolean;
}

declare global {
  interface Window {
    AdminerThemeConfig?: ThemeConfig;
    AdminerTheme?: AdminerThemeApi;
  }
}

const DEFAULT_BRAND: Required<Pick<ThemeBrand, "title" | "subtitle">> & { logo: string } = {
  title: "Adminer",
  subtitle: "Database manager",
  logo: "",
};

export type ThemeMode = "system" | "light" | "dark";

const THEME_MODE_KEY = "adminerThemeMode";
const media = typeof window !== "undefined" && window.matchMedia
  ? window.matchMedia("(prefers-color-scheme: dark)")
  : null;

function validThemeMode(value: unknown): value is ThemeMode {
  return value === "system" || value === "light" || value === "dark";
}

function readStoredThemeMode(): ThemeMode {
  if (typeof window === "undefined") return "system";
  try {
    const value = window.localStorage.getItem(THEME_MODE_KEY);
    if (validThemeMode(value)) return value;
  } catch {
    // Storage may be unavailable in hardened contexts.
  }
  const configured = window.AdminerThemeConfig?.defaultTheme;
  return validThemeMode(configured) ? configured : "system";
}

const [prefersDark, setPrefersDark] = createSignal(Boolean(media?.matches));
const [themeModeSignal, setThemeModeSignal] = createSignal<ThemeMode>(readStoredThemeMode());
let currentConfig: ThemeConfig = {};
let appliedTokenProperties: string[] = [];

function resolvedDark(): boolean {
  const mode = themeModeSignal();
  if (mode === "dark") return true;
  if (mode === "light") return false;
  return prefersDark();
}

function applyTokens(config: ThemeConfig, dark: boolean): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  for (const property of appliedTokenProperties) root.style.removeProperty(property);
  appliedTokenProperties = [];
  const tokens = dark ? config.darkTokens || config.tokens : config.tokens;
  if (!tokens) return;
  for (const [name, value] of Object.entries(tokens)) {
    if (typeof value !== "string" || !/^[a-zA-Z0-9_-]+$/.test(name.replace(/^--/, ""))) continue;
    const property = name.startsWith("--") ? name : `--${name}`;
    root.style.setProperty(property, value);
    appliedTokenProperties.push(property);
  }
}

function applyAppearance(config: ThemeConfig): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const mode = themeModeSignal();
  if (mode === "system") root.removeAttribute("data-theme");
  else root.dataset.theme = mode;
  const dark = resolvedDark();
  root.style.colorScheme = dark ? "dark" : "light";
  applyTokens(config, dark);
  try {
    window.dispatchEvent(
      new CustomEvent("adminer-theme:theme-change", {
        detail: { theme: mode, dark },
      }),
    );
  } catch {
    // CustomEvent may be unavailable in non-browser test harnesses.
  }
}

function applyLayoutConfig(config: ThemeConfig): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const density: ThemeDensity =
    config.density === "compact" || config.density === "spacious"
      ? config.density
      : "comfortable";
  root.dataset.density = density;
  const sections = Array.isArray(config.hiddenSections)
    ? config.hiddenSections.filter((value): value is string => typeof value === "string" && value.trim() !== "")
    : [];
  if (sections.length) root.dataset.atHiddenSections = sections.join(" ");
  else delete root.dataset.atHiddenSections;
  const defaults = density === "compact"
    ? { y: 4, x: 8, header: 6 }
    : density === "spacious"
      ? { y: 10, x: 12, header: 11 }
      : { y: 7, x: 10, header: 8 };
  let paddedY = defaults.y;
  if (typeof config.rowHeight === "number" && Number.isFinite(config.rowHeight) && config.rowHeight >= 16) {
    paddedY = Math.max(2, Math.round((config.rowHeight - 20) / 2));
  }
  root.style.setProperty("--at-row-padding-y", `${paddedY}px`);
  root.style.setProperty("--at-row-padding-x", `${defaults.x}px`);
  root.style.setProperty("--at-header-padding-y", `${defaults.header}px`);
}

export function initThemeConfig(): void {
  currentConfig = typeof window === "undefined" ? {} : window.AdminerThemeConfig || {};
  applyLayoutConfig(currentConfig);
  applyAppearance(currentConfig);
  if (typeof window !== "undefined") {
    window.AdminerTheme = {
      version: "0.1.0",
      getConfig: () => ({ ...currentConfig }),
      getTheme: () => themeModeSignal(),
      getResolvedTheme: () => (resolvedDark() ? "dark" : "light"),
      setTheme: (mode) => setThemeMode(mode),
      announce: (message) => announce(message),
      isSectionHidden: (name) => isSectionHidden(name),
    };
  }
  if (media) {
    const onChange = (event: MediaQueryListEvent) => {
      setPrefersDark(event.matches);
      applyAppearance(currentConfig);
    };
    if (media.addEventListener) media.addEventListener("change", onChange);
    else if (media.addListener) media.addListener(onChange);
  }
}

export function themeMode(): ThemeMode {
  return themeModeSignal();
}

export function setThemeMode(mode: ThemeMode): void {
  if (mode !== "system" && mode !== "light" && mode !== "dark") return;
  setThemeModeSignal(mode);
  try {
    window.localStorage.setItem(THEME_MODE_KEY, mode);
  } catch {
    // Ignore storage failures; the mode still applies for this page.
  }
  applyAppearance(currentConfig);
}

export function themeBrand(): { title: string; subtitle: string; logo: string } {
  const config = typeof window === "undefined" ? undefined : window.AdminerThemeConfig;
  const brand = config?.brand || {};
  return {
    title: brand.title || DEFAULT_BRAND.title,
    subtitle: brand.subtitle || DEFAULT_BRAND.subtitle,
    logo: brand.logo || DEFAULT_BRAND.logo,
  };
}

export function showDonationNote(): boolean {
  const config = typeof window === "undefined" ? undefined : window.AdminerThemeConfig;
  return config?.showDonationNote !== false;
}

export function showCreateDatabase(): boolean {
  const config = typeof window === "undefined" ? undefined : window.AdminerThemeConfig;
  return config?.showCreateDatabase !== false;
}

const DEFAULT_DATABASE_FAVICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 480">' +
  '<ellipse cx="240" cy="130" rx="170" ry="70" fill="#60a5fa"/>' +
  '<path d="M70 130v110c0 39 76 70 170 70s170-31 170-70V130c0 39-76 70-170 70S70 169 70 130z" fill="#3b82f6"/>' +
  '<path d="M70 240v110c0 39 76 70 170 70s170-31 170-70V240c0 39-76 70-170 70S70 279 70 240z" fill="#60a5fa"/>' +
  "</svg>";

export function brandFavicon(): string {
  const logo = themeBrand().logo;
  if (logo) return logo;
  return `data:image/svg+xml,${encodeURIComponent(DEFAULT_DATABASE_FAVICON)}`;
}

export function showLogout(): boolean {
  const config = typeof window === "undefined" ? undefined : window.AdminerThemeConfig;
  return config?.showLogout !== false;
}

export function defaultSidebarCollapsed(): boolean {
  const config = typeof window === "undefined" ? undefined : window.AdminerThemeConfig;
  return config?.sidebarDefault === "collapsed";
}

export function isSectionHidden(name: string): boolean {
  const config = typeof window === "undefined" ? undefined : window.AdminerThemeConfig;
  const sections = config?.hiddenSections;
  return Array.isArray(sections) && sections.includes(name);
}

const PAGE_SIZE_STORAGE_KEY = "adminerThemePageSize";

export function defaultPageSize(): number {
  const config = typeof window === "undefined" ? undefined : window.AdminerThemeConfig;
  const value = Number(config?.defaultPageSize);
  if (Number.isFinite(value) && value >= 1 && value <= 500) return Math.trunc(value);
  return 25;
}

export function persistPageSize(): boolean {
  const config = typeof window === "undefined" ? undefined : window.AdminerThemeConfig;
  return config?.persistPageSize === true;
}

export function initialPageSize(): number {
  if (typeof window !== "undefined" && persistPageSize()) {
    try {
      const stored = Number(window.localStorage.getItem(PAGE_SIZE_STORAGE_KEY));
      if (Number.isFinite(stored) && stored >= 1 && stored <= 500) return Math.trunc(stored);
    } catch {
      // Ignore storage failures and use the configured default.
    }
  }
  return defaultPageSize();
}

export function rememberPageSize(value: number): void {
  if (!Number.isFinite(value) || value < 1 || value > 500) return;
  if (typeof window === "undefined" || !persistPageSize()) return;
  try {
    window.localStorage.setItem(PAGE_SIZE_STORAGE_KEY, String(Math.trunc(value)));
  } catch {
    // Ignore storage failures.
  }
}

export function showCopyColumn(): boolean {
  const config = typeof window === "undefined" ? undefined : window.AdminerThemeConfig;
  return config?.showCopyColumn !== false;
}
