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

const media = typeof window !== "undefined" && window.matchMedia
  ? window.matchMedia("(prefers-color-scheme: dark)")
  : null;

const [isDark, setIsDark] = createSignal(Boolean(media?.matches));

function applyTokens(config: ThemeConfig, dark: boolean): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const tokens = dark ? config.darkTokens || config.tokens : config.tokens;
  if (!tokens) return;
  for (const [name, value] of Object.entries(tokens)) {
    if (typeof value !== "string" || !/^[a-zA-Z0-9_-]+$/.test(name.replace(/^--/, ""))) continue;
    const property = name.startsWith("--") ? name : `--${name}`;
    root.style.setProperty(property, value);
  }
}

export function initThemeConfig(): void {
  const config = typeof window === "undefined" ? {} : window.AdminerThemeConfig || {};
  applyTokens(config, isDark());
  if (media) {
    const onChange = (event: MediaQueryListEvent) => {
      setIsDark(event.matches);
      applyTokens(config, event.matches);
    };
    if (media.addEventListener) media.addEventListener("change", onChange);
    else if (media.addListener) media.addListener(onChange);
  }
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
