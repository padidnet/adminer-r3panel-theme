import { For, Show, createSignal, onCleanup, onMount } from "solid-js";
import { t } from "../i18n";
import { ChevronIcon } from "./icons";

interface DropdownOption {
  value: string;
  label: string;
  group?: string;
}

function readOptions(select: HTMLSelectElement, skipEmpty = false): DropdownOption[] {
  const result: DropdownOption[] = [];
  for (const child of Array.from(select.children)) {
    if (child instanceof HTMLOptGroupElement) {
      for (const option of Array.from(child.children)) {
        if (!(option instanceof HTMLOptionElement)) continue;
        if (skipEmpty && option.value === "") continue;
        result.push({ value: option.value, label: (option.textContent || "").trim() || option.value, group: child.label });
      }
    } else if (child instanceof HTMLOptionElement) {
      if (skipEmpty && child.value === "") continue;
      result.push({ value: child.value, label: (child.textContent || "").trim() || child.value });
    }
  }
  return result;
}

let dropdownSeq = 0;

export function Dropdown(props: {
  options: DropdownOption[];
  value: string;
  placeholder?: string;
  ariaLabel: string;
  class?: string;
  onChange: (value: string) => void;
}) {
  const uid = `at-dropdown-${++dropdownSeq}`;
  const [open, setOpen] = createSignal(false);
  const [activeIndex, setActiveIndex] = createSignal(-1);
  let wrap!: HTMLDivElement;
  let trigger!: HTMLButtonElement;

  const selectedIndex = () =>
    props.options.findIndex((option) => option.value === props.value);
  const optionId = (index: number) => `${uid}-option-${index}`;

  const openMenu = (preferredIndex?: number) => {
    if (!props.options.length) {
      setOpen(true);
      setActiveIndex(-1);
      return;
    }
    const initial = preferredIndex ?? selectedIndex();
    const next = initial >= 0 && initial < props.options.length ? initial : 0;
    setActiveIndex(next);
    setOpen(true);
  };
  const closeMenu = (focusTrigger = false) => {
    setOpen(false);
    setActiveIndex(-1);
    if (focusTrigger) trigger?.focus();
  };
  const chooseIndex = (index: number) => {
    const option = props.options[index];
    if (!option) return;
    setOpen(false);
    setActiveIndex(-1);
    trigger?.focus();
    if (option.value !== props.value) props.onChange(option.value);
  };
  const moveActive = (delta: number) => {
    const count = props.options.length;
    if (!count) return;
    if (!open()) {
      openMenu(delta < 0 ? count - 1 : 0);
      setActiveIndex(delta < 0 ? count - 1 : 0);
      return;
    }
    const current = activeIndex();
    const next = current < 0 ? (delta < 0 ? count - 1 : 0) : (current + delta + count) % count;
    setActiveIndex(next);
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveActive(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      moveActive(-1);
    } else if (event.key === "Home" && open()) {
      event.preventDefault();
      if (props.options.length) setActiveIndex(0);
    } else if (event.key === "End" && open()) {
      event.preventDefault();
      if (props.options.length) setActiveIndex(props.options.length - 1);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (open() && activeIndex() >= 0) chooseIndex(activeIndex());
      else openMenu();
    } else if (event.key === "Escape") {
      if (open()) {
        event.preventDefault();
        event.stopPropagation();
        closeMenu(true);
      }
    } else if (event.key === "Tab" && open()) {
      closeMenu();
    }
  };

  onMount(() => {
    trigger?.addEventListener("keydown", handleKeyDown);
    const onDocClick = (event: MouseEvent) => {
      if (!wrap.contains(event.target as Node)) closeMenu();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && open()) closeMenu();
    };
    document.addEventListener("click", onDocClick);
    document.addEventListener("keydown", onKey);
    onCleanup(() => {
      trigger?.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("click", onDocClick);
      document.removeEventListener("keydown", onKey);
    });
  });

  const currentLabel = () => {
    const found = props.options.find((option) => option.value === props.value);
    return found ? found.label : props.placeholder || t("Select");
  };
  let lastGroup = "";
  return (
    <div class={`at-dropdown${props.class ? ` ${props.class}` : ""}${open() ? " open" : ""}`} ref={wrap}>
      <button
        ref={trigger}
        id={`${uid}-trigger`}
        type="button"
        class="input at-dropdown-button"
        aria-haspopup="listbox"
        aria-expanded={open() ? "true" : "false"}
        aria-controls={open() ? `${uid}-list` : undefined}
        aria-activedescendant={open() && activeIndex() >= 0 ? optionId(activeIndex()) : undefined}
        aria-label={props.ariaLabel}
        onClick={(event) => {
          event.stopPropagation();
          if (open()) closeMenu();
          else openMenu();
        }}
      >
        <span class="at-dropdown-value">{currentLabel()}</span>
        <span class="at-dropdown-chevron"><ChevronIcon /></span>
      </button>
      <Show when={open()}>
        <div
          id={`${uid}-list`}
          class="header-menu at-dropdown-menu"
          role="listbox"
          aria-labelledby={`${uid}-trigger`}
          onClick={(event) => event.stopPropagation()}
        >
          <For each={props.options}>
            {(option, index) => {
              const hasGroup = Boolean(option.group);
              const showGroup = hasGroup && option.group !== lastGroup;
              if (hasGroup && showGroup) lastGroup = option.group || "";
              if (!hasGroup) lastGroup = "";
              return (
                <>
                  <Show when={showGroup}>
                    <div class="user-menu-role-label at-dropdown-group">{option.group}</div>
                  </Show>
                  <button
                    id={optionId(index())}
                    type="button"
                    tabIndex={-1}
                    class={`menu-item at-dropdown-option${option.value === props.value ? " selected" : ""}${index() === activeIndex() ? " active" : ""}`}
                    role="option"
                    aria-selected={option.value === props.value ? "true" : "false"}
                    onMouseEnter={() => setActiveIndex(index())}
                    onClick={(event) => {
                      event.stopPropagation();
                      chooseIndex(index());
                    }}
                  >
                    {option.label}
                  </button>
                </>
              );
            }}
          </For>
        </div>
      </Show>
    </div>
  );
}

export function NativeSelectPicker(props: {
  select: HTMLSelectElement;
  label: string;
  placeholder?: string;
  skipEmpty?: boolean;
  class?: string;
}) {
  const options = readOptions(props.select, props.skipEmpty);
  const [value, setValue] = createSignal(props.select.value);
  const choose = (next: string) => {
    if (next === value()) return;
    setValue(next);
    props.select.value = next;
    props.select.dispatchEvent(new Event("change", { bubbles: true }));
  };
  return (
    <Dropdown
      options={options}
      value={value()}
      placeholder={props.placeholder}
      ariaLabel={props.label}
      class={props.class}
      onChange={choose}
    />
  );
}

