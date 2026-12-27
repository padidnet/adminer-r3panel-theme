export function menuFocusables(panel: HTMLElement | null | undefined): HTMLElement[] {
  if (!panel) return [];
  return Array.from(
    panel.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((el) => !el.hidden && el.getClientRects().length > 0);
}

export function navigateMenu(
  event: KeyboardEvent,
  panel: HTMLElement | null | undefined,
  onClose: () => void,
  trigger?: HTMLElement,
): void {
  if (event.defaultPrevented) return;
  const items = menuFocusables(panel);
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const index = active ? items.indexOf(active) : -1;
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    onClose();
    trigger?.focus();
    return;
  }
  if (!items.length) return;
  if (event.key === "ArrowDown") {
    event.preventDefault();
    items[(index + 1 + items.length) % items.length].focus();
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    items[(index - 1 + items.length) % items.length].focus();
  } else if (event.key === "Home") {
    event.preventDefault();
    items[0].focus();
  } else if (event.key === "End") {
    event.preventDefault();
    items[items.length - 1].focus();
  } else if (event.key === "Tab") {
    onClose();
  }
}


export function focusMenuEdge(
  panel: HTMLElement | null | undefined,
  last = false,
  attempts = 0,
): void {
  const items = menuFocusables(panel);
  if (!items.length) {
    if (attempts < 20) {
      requestAnimationFrame(() => focusMenuEdge(panel, last, attempts + 1));
    }
    return;
  }
  (last ? items[items.length - 1] : items[0]).focus();
}
