import rawTranslations from "./translations.json";

type TranslationTable = Record<string, Record<string, string>>;

const translations = rawTranslations as TranslationTable;
const FALLBACK_LOCALE = "en";
let activeLocale = FALLBACK_LOCALE;
let overrides: Record<string, string> = {};

function normalizeLocale(value: string): string {
  return value.trim().toLowerCase().replace(/_/g, "-");
}

export function initI18n(): void {
  const config = typeof window === "undefined" ? undefined : window.AdminerThemeConfig;
  overrides = config?.translations || {};
  const docLang =
    typeof document === "undefined" ? "" : normalizeLocale(document.documentElement.lang || "");
  const navLang =
    typeof navigator === "undefined" ? "" : normalizeLocale(navigator.language || "");
  const candidates = [
    docLang,
    navLang,
    docLang.split("-")[0],
    navLang.split("-")[0],
  ].filter(Boolean);
  activeLocale = candidates.find((code) => code in translations) || FALLBACK_LOCALE;
}

export function currentLocale(): string {
  return activeLocale;
}

export function t(key: string, params?: Record<string, string | number>): string {
  let text = overrides[key] ?? translations[activeLocale]?.[key] ?? key;
  if (params) {
    text = text.replace(/\{(\w+)\}/g, (match, name: string) => {
      const value = params[name];
      return value === undefined ? match : String(value);
    });
  }
  return text;
}
