import { For, Show, createSignal, onCleanup, onMount } from "solid-js";
import { Avatar } from "../ui/Avatar";
import {
  setThemeMode,
  showDonationNote,
  showLogout,
  themeMode,
  type ThemeMode,
} from "../config";
import { t } from "../i18n";
import type { AdminerModel } from "../types";
import { ChevronIcon, LanguageIcon, LogoutIcon, MonitorIcon, MoonIcon, SunIcon } from "./icons";
import { NativeSelectPicker } from "./Dropdown";
import { menuFocusables, navigateMenu } from "./menu";

export function UserMenu(props: { model: AdminerModel }) {
  const [open, setOpen] = createSignal(false);
  let wrap!: HTMLDivElement;
  let trigger!: HTMLButtonElement;
  let panel: HTMLDivElement | undefined;

  const closeMenu = (focusTrigger = false) => {
    setOpen(false);
    if (focusTrigger) requestAnimationFrame(() => trigger?.focus());
  };
  const openMenu = (focusFirst = false, focusLast = false) => {
    setOpen(true);
    if (focusFirst || focusLast) {
      requestAnimationFrame(() => {
        const items = menuFocusables(panel);
        if (!items.length) return;
        (focusLast ? items[items.length - 1] : items[0]).focus();
      });
    }
  };

  onMount(() => {
    const onDocClick = (event: MouseEvent) => {
      if (!wrap.contains(event.target as Node)) closeMenu();
    };
    document.addEventListener("click", onDocClick);
    onCleanup(() => document.removeEventListener("click", onDocClick));
  });
  const username = () => props.model.username || t("Account");
  const themeOptions = (): Array<{ value: ThemeMode; label: string }> => [
    { value: "system", label: t("System") },
    { value: "light", label: t("Light") },
    { value: "dark", label: t("Dark") },
  ];
  const donationNote = () => {
    const template = t(
      "Adminer is free and developed by {author}. A donation helps support its development. {donate}",
    );
    return template.split(/(\{author\}|\{donate\})/g).map((part) => {
      if (part === "{author}") {
        return (
          <a href="https://www.vrana.cz/" target="_blank" rel="noreferrer noopener">
            Jakub Vrana
          </a>
        );
      }
      if (part === "{donate}") {
        return (
          <a href={props.model.donationHref} target="_blank" rel="noreferrer noopener">
            {t("Donate")}
          </a>
        );
      }
      return part;
    });
  };
  const logout = () => {
    const form = props.model.logoutForm;
    if (!form) return;
    const submit = form.querySelector<HTMLInputElement>('input[name="logout"]');
    setOpen(false);
    if (submit && typeof form.requestSubmit === "function") form.requestSubmit(submit);
    else if (submit) submit.click();
    else form.submit();
  };
  return (
    <div class="user-menu at-user-menu" ref={wrap}>
      <button
        ref={trigger}
        type="button"
        class="user-menu-trigger"
        aria-haspopup="menu"
        aria-expanded={open() ? "true" : "false"}
        aria-controls={open() ? "at-user-menu-panel" : undefined}
        onClick={(event) => {
          event.stopPropagation();
          if (open()) closeMenu();
          else openMenu();
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if (open()) {
              const items = menuFocusables(panel);
              if (!items.length) return;
              (event.key === "ArrowUp" ? items[items.length - 1] : items[0]).focus();
            } else {
              openMenu(event.key !== "ArrowUp", event.key === "ArrowUp");
            }
          } else if (event.key === "Escape" && open()) {
            event.preventDefault();
            closeMenu(true);
          }
        }}
      >
        <Avatar name={username()} />
        <span class="user-menu-copy">
          <span class="user-menu-name">{username()}</span>
          <Show when={props.model.adminerVersion}>
            <span class="user-menu-version">Adminer {props.model.adminerVersion}</span>
          </Show>
        </span>
        <span class="user-menu-chevron"><ChevronIcon /></span>
      </button>
      <Show when={open()}>
        <div
          id="at-user-menu-panel"
          ref={panel}
          class="header-menu user-menu-panel"
          role="menu"
          tabIndex={-1}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => navigateMenu(event, panel, () => closeMenu(), trigger)}
        >
          <Show when={props.model.langSelect}>
            {(select) => (
              <div class="at-dropdown-row">
                <span class="user-menu-role-label at-menu-label">
                  <LanguageIcon />
                  {t("Language")}
                </span>
                <NativeSelectPicker select={select()} label={t("Language")} class="at-lang-picker" />
              </div>
            )}
          </Show>
          <div class="at-dropdown-row at-theme-row">
            <span class="user-menu-role-label">{t("Theme")}</span>
            <div class="at-theme-options" role="group" aria-label={t("Theme")}>
              <For each={themeOptions()}>
                {(option) => (
                  <button
                    type="button"
                    class={`at-theme-option${themeMode() === option.value ? " active" : ""}`}
                    aria-pressed={themeMode() === option.value ? "true" : "false"}
                    onClick={(event) => {
                      event.stopPropagation();
                      setThemeMode(option.value);
                    }}
                  >
                    {option.value === "system" ? (
                      <MonitorIcon />
                    ) : option.value === "light" ? (
                      <SunIcon />
                    ) : (
                      <MoonIcon />
                    )}
                    <span>{option.label}</span>
                  </button>
                )}
              </For>
            </div>
          </div>
          <Show when={props.model.donationHref && showDonationNote()}>
            <div class="user-menu-divider" aria-hidden="true" />
            <p class="user-menu-note">
              <For each={donationNote()}>{(part) => part}</For>
            </p>
          </Show>
          <Show when={props.model.logoutForm && showLogout()}>
            <div class="user-menu-divider" aria-hidden="true" />
            <button type="button" class="user-menu-logout" role="menuitem" onClick={logout}>
              <LogoutIcon />
              <span>{t("Log out")}</span>
            </button>
          </Show>
        </div>
      </Show>
    </div>
  );
}

