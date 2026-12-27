import { Show } from "solid-js";
import { themeBrand } from "../config";
import { t } from "../i18n";
import type { AdminerModel } from "../types";
import { BrandMark } from "../ui/Brand";
import { GlobalSearch } from "./GlobalSearch";
import { NativeSelectPicker } from "./Dropdown";
import { UserMenu } from "./UserMenu";

export function Header(props: { model: AdminerModel }) {
  return (
    <header class="at-adminer-header">
      <div class="at-header-inner">
        <div class="at-header-left">
          <span class="header-brand at-brand" aria-label={themeBrand().title}>
            <span class="brand-mark">
              <BrandMark />
            </span>
          </span>
          <Show when={props.model.dbSelect}>
            {(select) => (
              <div class="at-db-picker">
                <span class="at-db-label">{t("Database:")}</span>
                <NativeSelectPicker
                  select={select()}
                  label={t("Database")}
                  placeholder={t("Select database")}
                  skipEmpty
                  class="at-db-picker-select"
                />
              </div>
            )}
          </Show>
        </div>
        <div class="at-header-right">
          <GlobalSearch
            element={props.model.jumpSearch}
            breadcrumb={props.model.breadcrumb}
            actions={props.model.actions}
          />
          <Show
            when={props.model.username}
            fallback={
              <Show when={props.model.langSelect}>
                {(select) => <NativeSelectPicker select={select()} label={t("Language")} class="at-lang-picker" />}
              </Show>
            }
          >
            <UserMenu model={props.model} />
          </Show>
        </div>
      </div>
    </header>
  );
}

