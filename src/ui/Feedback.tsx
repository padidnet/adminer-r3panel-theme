import { For, Show, type JSX } from "solid-js";

export function Badge(props: {
  tone?: "neutral" | "good" | "warn" | "danger" | "info";
  children: JSX.Element;
}) {
  return <span class={`badge badge-${props.tone ?? "neutral"}`}>{props.children}</span>;
}

export function TabBar<T extends string>(props: {
  tabs: { id: T; label: string; icon?: JSX.Element; badge?: string | number }[];
  active: T;
  onSelect: (id: T) => void;
}) {
  return (
    <div class="tab-bar" role="tablist">
      <For each={props.tabs}>
        {(tab) => (
          <button
            type="button"
            role="tab"
            aria-selected={props.active === tab.id}
            class={`tab${props.active === tab.id ? " tab-active" : ""}`}
            onClick={() => props.onSelect(tab.id)}
          >
            {tab.icon}
            {tab.label}
            <Show when={tab.badge !== undefined}>
              <span class="tab-badge">{tab.badge}</span>
            </Show>
          </button>
        )}
      </For>
    </div>
  );
}
