import { createSignal } from "solid-js";

export interface ThemeBrand {
  title?: string;
  subtitle?: string;
  logo?: string;
}

export interface ThemeConfig {
  brand?: ThemeBrand;
  tokens?: Record<string, string>;
  darkTokens?: Record<string, string>;
  /** Show the small Adminer author/donation note in the account menu. Defaults to true. */
  showDonationNote?: boolean;
  /** Show the database creation "+" action when Adminer exposes it. Defaults to true. */
  showCreateDatabase?: boolean;
  /** Show the logout action in the account menu. Defaults to true. */
  showLogout?: boolean;
  /** Optional per-language overrides for theme labels, keyed by the English source string. */
  translations?: Record<string, string>;
}

declare global {
  interface Window {
    AdminerThemeConfig?: ThemeConfig;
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

function readStoredThemeMode(): ThemeMode {
  if (typeof window === "undefined") return "system";
  try {
    const value = window.localStorage.getItem(THEME_MODE_KEY);
    if (value === "system" || value === "light" || value === "dark") return value;
  } catch {
    // Storage may be unavailable in hardened contexts.
  }
  return "system";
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
}

export function initThemeConfig(): void {
  currentConfig = typeof window === "undefined" ? {} : window.AdminerThemeConfig || {};
  applyAppearance(currentConfig);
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
