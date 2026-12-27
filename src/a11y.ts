let liveRegion: HTMLElement | null = null;
let announceTimer: ReturnType<typeof setTimeout> | null = null;

export function ensureLiveRegion(): HTMLElement {
  if (liveRegion?.isConnected) return liveRegion;
  let region = document.getElementById("at-live-region");
  if (!region) {
    region = document.createElement("div");
    region.id = "at-live-region";
    region.className = "at-sr-only";
    region.setAttribute("role", "status");
    region.setAttribute("aria-live", "polite");
    region.setAttribute("aria-atomic", "true");
    document.body.appendChild(region);
  }
  liveRegion = region;
  return region;
}

export function announce(message: string): void {
  if (!message || typeof document === "undefined") return;
  const region = ensureLiveRegion();
  if (announceTimer) clearTimeout(announceTimer);
  region.textContent = "";
  announceTimer = setTimeout(() => {
    region.textContent = message;
    announceTimer = null;
  }, 30);
}

export async function copyText(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Fall back to a temporary textarea below.
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = value;
    textarea.setAttribute("readonly", "true");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    textarea.remove();
    return ok;
  } catch {
    return false;
  }
}
