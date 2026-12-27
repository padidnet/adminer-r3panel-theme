import { render } from "solid-js/web";
import "./tokens.css";
import "./adminer.css";
import { brandFavicon, initThemeConfig } from "./config";
import { initI18n } from "./i18n";
import { AdminerApp } from "./App";
import { prepareModel } from "./adapter/index";
import { announce, ensureLiveRegion } from "./a11y";
import { t } from "./i18n";
import {
  capturePageNonce,
  eligibleLink,
  executeBodyScripts,
  fetchPage,
  isAdminerUrl,
  markBaseGlobalsReady,
  replaceBody,
} from "./nav";

let disposeRoot: (() => void) | null = null;
let mountNode: HTMLDivElement | null = null;
let navSeq = 0;

function unmountShell(): void {
  if (disposeRoot) {
    disposeRoot();
    disposeRoot = null;
  }
  if (mountNode) {
    mountNode.remove();
    mountNode = null;
  }
}

function mountShell(): void {
  const model = prepareModel(softNavigate);
  if (!model) return;
  mountNode = document.createElement("div");
  mountNode.id = "at-adminer-root";
  document.body.appendChild(mountNode);
  disposeRoot = render(() => <AdminerApp model={model} />, mountNode);
}

function finishNavigation(seq: number): void {
  if (seq === navSeq) document.documentElement.classList.remove("at-navigating");
}

function softNavigate(url: string, opts: { push?: boolean; scroll?: number } = {}): void {
  const seq = ++navSeq;
  document.documentElement.classList.add("at-navigating");
  announce(t("Loading page\u2026"));
  fetchPage(url)
    .then((page) => {
      if (seq !== navSeq) return;
      if (!page.ok || !page.html) {
        location.href = url;
        return;
      }
      let finalUrl: URL;
      try {
        finalUrl = new URL(page.url);
      } catch {
        location.href = url;
        return;
      }
      if (!isAdminerUrl(finalUrl)) {
        location.href = url;
        return;
      }
      const doc = new DOMParser().parseFromString(page.html, "text/html");
      if (!doc.getElementById("content") || !doc.getElementById("foot")) {
        location.href = finalUrl.href;
        return;
      }
      if (opts.push) {
        let pushed = false;
        try {
          const currentState = Object.assign({}, history.state || {}, {
            atScroll: window.scrollY,
          });
          history.replaceState(currentState, "", location.href);
        } catch {
          // Scroll restoration metadata is optional.
        }
        try {
          history.pushState({ atScroll: opts.scroll || 0 }, "", finalUrl.href);
          pushed =
            location.pathname === finalUrl.pathname && location.search === finalUrl.search;
        } catch {
          // Fall back to a full navigation below when History API is restricted.
        }
        if (!pushed) {
          window.location.assign(finalUrl.href);
          return;
        }
      }
      unmountShell();
      replaceBody(doc);
      document.title = doc.title;
      executeBodyScripts();
      mountShell();
      window.scrollTo(0, typeof opts.scroll === "number" ? opts.scroll : 0);
      announce(document.title ? t("Page loaded: {title}", { title: document.title }) : t("Page loaded"));
    })
    .catch(() => {
      if (seq === navSeq) {
        announce(t("Navigation failed"));
        location.href = url;
      }
    })
    .finally(() => finishNavigation(seq));
}

function installNavigation(): void {
  document.addEventListener("click", (event) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    const link = target ? target.closest("a[href]") : null;
    const url = eligibleLink(link);
    if (!url) return;
    if (url.href === location.href) {
      event.preventDefault();
      return;
    }
    event.preventDefault();
    softNavigate(url.href, { push: true, scroll: 0 });
  });

  const prefetch = (event: Event) => {
    const target = event.target instanceof Element ? event.target : null;
    const link = target ? target.closest("a[href]") : null;
    const url = eligibleLink(link);
    if (!url) return;
    fetchPage(url.href).catch(() => undefined);
  };
  document.addEventListener("pointerdown", prefetch);
  document.addEventListener("focusin", prefetch);

  window.addEventListener("popstate", (event) => {
    let url: URL;
    try {
      url = new URL(location.href);
    } catch {
      return;
    }
    if (!isAdminerUrl(url)) {
      location.reload();
      return;
    }
    const state = event.state as { atScroll?: number } | null;
    const scroll = state && typeof state.atScroll === "number" ? state.atScroll : 0;
    softNavigate(location.href, { push: false, scroll });
  });
}

function installFavicon(): void {
  const href = brandFavicon();
  const links = Array.from(document.head.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]'));
  let icon = links.shift();
  if (!icon) {
    icon = document.createElement("link");
    icon.rel = "icon";
    document.head.appendChild(icon);
  }
  for (const extra of links) extra.remove();
  icon.removeAttribute("type");
  icon.removeAttribute("sizes");
  icon.href = href;
}

function boot(): void {
  initI18n();
  installFavicon();
  ensureLiveRegion();
  markBaseGlobalsReady();
  mountShell();
}

initThemeConfig();
capturePageNonce();
installNavigation();
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot, { once: true });
} else {
  boot();
}
