import { Show } from "solid-js";
import { themeBrand } from "../config";

function DefaultMark() {
  return (
    <svg viewBox="0 0 480 480" aria-hidden="true">
      <ellipse cx="240" cy="130" rx="170" ry="70" fill="var(--logo-light, #60a5fa)" />
      <path d="M70 130v110c0 39 76 70 170 70s170-31 170-70V130c0 39-76 70-170 70S70 169 70 130z" fill="var(--logo-dark, #3b82f6)" />
      <path d="M70 240v110c0 39 76 70 170 70s170-31 170-70V240c0 39-76 70-170 70S70 279 70 240z" fill="var(--logo-light, #60a5fa)" />
    </svg>
  );
}

export function BrandMark(props: { class?: string }) {
  const brand = themeBrand();
  return (
    <Show when={brand.logo} fallback={<DefaultMark />}>
      <img class={props.class || "brand-logo"} src={brand.logo} alt="" aria-hidden="true" draggable={false} />
    </Show>
  );
}
