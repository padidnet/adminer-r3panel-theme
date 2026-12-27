import { isSectionHidden } from "../config";
import { t } from "../i18n";
import { directChildren, formatRowCount } from "./common";

export function prepareEditFormPage(content: HTMLElement): boolean {
  const form = content.querySelector<HTMLFormElement>('form#form[method="post"]');
  if (!form || !form.querySelector("table.layout") || !form.querySelector('input[name="save"]')) {
    return false;
  }
  if (form.querySelector('input[name^="fields["][name$="][field]"]')) return false;
  form.classList.add("at-edit-form");
  for (const h2 of directChildren<HTMLElement>(content, "h2")) h2.remove();
  for (const select of Array.from(form.querySelectorAll<HTMLSelectElement>("table.layout select"))) {
    for (const option of Array.from(select.options)) {
      if (option.value === "" && !(option.textContent || "").trim()) {
        option.textContent = t("Value");
        break;
      }
    }
  }
  return true;
}

export function prepareCreateTable(content: HTMLElement): void {
  const params = new URLSearchParams(location.search);
  if (params.has("table") || !params.has("create")) return;
  const isNewTable = params.get("create") === "";
  const form = content.querySelector<HTMLFormElement>("form#form") || document.getElementById("form");
  if (!(form instanceof HTMLFormElement) || form.dataset.atCreateReady === "1") return;
  if (!form.querySelector('input[name^="fields["][name$="][field]"]')) return;
  form.dataset.atCreateReady = "1";
  form.classList.add("at-create-form");
  for (const h2 of directChildren<HTMLElement>(content, "h2")) h2.remove();
  const submitRow = Array.from(form.children).find(
    (child): child is HTMLParagraphElement =>
      child instanceof HTMLParagraphElement &&
      Boolean(child.querySelector('input[type="submit"]')) &&
      !child.querySelector('input[name="name"]'),
  );
  if (submitRow) form.appendChild(submitRow);
  const engine = form.querySelector<HTMLSelectElement>('select[name="Engine"]');
  if (engine) {
    const innodb = Array.from(engine.options).find((option) => {
      const value = (option.value || "").trim().toLowerCase();
      const text = (option.textContent || "").trim().toLowerCase();
      return value === "innodb" || text === "innodb" || text.startsWith("innodb ");
    });
    if (innodb) {
      innodb.value = "InnoDB";
      innodb.textContent = t("InnoDB (MySQL default)");
    }
    const selected = Array.from(engine.options).some((option) => option.value === engine.value);
    if (innodb && (!engine.value || !selected)) engine.value = "InnoDB";
  }
  if (!isNewTable) return;
  const hint = document.createElement("p");
  hint.className = "at-create-hint";
  hint.textContent = t(
    "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.",
  );
  form.insertBefore(hint, form.firstChild);
  const error = document.createElement("p");
  error.id = "at-create-column-error";
  error.className = "at-create-error";
  error.setAttribute("role", "alert");
  error.hidden = true;
  form.insertBefore(error, hint.nextSibling);
  form.addEventListener(
    "submit",
    (event) => {
      if (engine && !engine.value) engine.value = "InnoDB";
      const inputs = Array.from(
        form.querySelectorAll<HTMLInputElement>('input[name^="fields["][name$="][field]"]'),
      );
      const hasColumn = inputs.some((input) => input.value.trim() !== "");
      if (!hasColumn) {
        event.preventDefault();
        event.stopImmediatePropagation();
        error.textContent = t("Add at least one column name before saving the table.");
        error.hidden = false;
        inputs[0]?.focus();
      }
    },
    true,
  );
}

export function prepareImportPage(content: HTMLElement): void {
  const params = new URLSearchParams(location.search);
  if (!params.has("import")) return;
  const form =
    content.querySelector<HTMLFormElement>('form[enctype="multipart/form-data"]') ||
    content
      .querySelector<HTMLInputElement>('input[name="sql_file[]"]')
      ?.closest<HTMLFormElement>("form") ||
    null;
  if (!(form instanceof HTMLFormElement)) return;
  form.classList.add("at-import-form");
  for (const h2 of directChildren<HTMLElement>(content, "h2")) h2.remove();

  // The upstream server-side import file is not available in panel usage and
  // only adds a confusing dead control.
  for (const fieldset of Array.from(form.querySelectorAll<HTMLFieldSetElement>(":scope > fieldset"))) {
    if (fieldset.querySelector('input[name="webfile"]')) fieldset.remove();
  }

  // Keep the primary action on a consistent bottom-centered row.
  const execute = form.querySelector<HTMLInputElement>(
    'input[type="submit"][value="Execute"]',
  );
  if (execute && !form.querySelector(":scope > .at-import-actions input[value='Execute']")) {
    const actions = document.createElement("p");
    actions.className = "at-form-actions at-import-actions";
    actions.appendChild(execute);
    form.appendChild(actions);
  }

  // Adminer prints a green "N queries executed OK" summary even when the
  // import failed and produced an error alert. Keep only the error in that
  // case so the result has a single clear signal.
  const children = Array.from(content.children).filter(
    (child): child is HTMLElement => child instanceof HTMLElement,
  );
  if (children.some((child) => child.classList.contains("error"))) {
    for (const message of children) {
      if (message.classList.contains("message")) message.remove();
    }
  }

  // Long imported statements are clipped to a single line by default; give
  // each one an explicit expand/collapse control.
  for (const pre of children) {
    if (pre.tagName !== "PRE" || !pre.id.startsWith("sql-") || pre.dataset.atQueryReady === "1") {
      continue;
    }
    pre.dataset.atQueryReady = "1";
    const wrapper = document.createElement("div");
    wrapper.className = "at-query-block";
    pre.parentNode?.insertBefore(wrapper, pre);
    wrapper.appendChild(pre);
    const toolbar = document.createElement("div");
    toolbar.className = "at-query-toolbar";
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "at-query-expand";
    toggle.textContent = t("Expand full query");
    toggle.setAttribute("aria-expanded", "false");
    toggle.addEventListener("click", () => {
      const expanded = wrapper.classList.toggle("expanded");
      toggle.setAttribute("aria-expanded", expanded ? "true" : "false");
      toggle.textContent = expanded ? t("Collapse query") : t("Expand full query");
    });
    toolbar.appendChild(toggle);
    wrapper.appendChild(toolbar);
  }
}


export function prepareLoginForm(content: HTMLElement): void {
  const form =
    content.querySelector<HTMLFormElement>("form#login") ||
    content.querySelector<HTMLFormElement>(
      'form:has(input[name="auth[username]"]), form:has(input[name="auth[password]"])',
    ) ||
    content.querySelector<HTMLFormElement>("form[method='post']");
  if (!form) return;

  const errorEl = content.querySelector<HTMLElement>(".error, .message");
  if (errorEl) {
    errorEl.setAttribute("role", "alert");
    if (!errorEl.id) errorEl.id = "at-login-error";
  } else if (form.querySelector(".error")) {
    const inlineError = form.querySelector<HTMLElement>(".error");
    inlineError?.setAttribute("role", "alert");
  }
  const errorId = errorEl?.id || "";

  const password = form.querySelector<HTMLInputElement>(
    'input[name="auth[password]"], input[type="password"]',
  );
  if (password) {
    const wrapper = document.createElement("div");
    wrapper.className = "at-password-field";
    password.parentNode?.insertBefore(wrapper, password);
    wrapper.appendChild(password);

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "at-password-toggle";
    toggle.textContent = t("Show");
    toggle.title = t("Show password");
    toggle.setAttribute("aria-label", t("Show password"));
    toggle.setAttribute("aria-pressed", "false");
    toggle.addEventListener("click", (event) => {
      event.preventDefault();
      const showing = password.type === "text";
      password.type = showing ? "password" : "text";
      const label = showing ? t("Show password") : t("Hide password");
      toggle.textContent = showing ? t("Show") : t("Hide");
      toggle.title = label;
      toggle.setAttribute("aria-label", label);
      toggle.setAttribute("aria-pressed", showing ? "false" : "true");
      password.focus();
    });
    wrapper.appendChild(toggle);

    const capsHint = document.createElement("div");
    capsHint.className = "at-capslock-hint";
    capsHint.setAttribute("role", "status");
    capsHint.setAttribute("aria-live", "polite");
    capsHint.hidden = true;
    capsHint.textContent = t("Caps Lock is on");
    wrapper.parentNode?.insertBefore(capsHint, wrapper.nextSibling);

    const syncCaps = (event: KeyboardEvent) => {
      const caps = typeof event.getModifierState === "function" && event.getModifierState("CapsLock");
      capsHint.hidden = !caps;
    };
    password.addEventListener("keydown", syncCaps);
    password.addEventListener("keyup", syncCaps);
    password.addEventListener("blur", () => {
      capsHint.hidden = true;
    });
  }

  for (const field of Array.from(
    form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input, select, textarea"),
  )) {
    if (field.type === "hidden" || field.type === "submit") continue;
    if (!field.hasAttribute("aria-label") && !field.hasAttribute("aria-labelledby")) {
      const label = field.closest("label");
      if (label) {
        if (!field.id) field.id = `at-login-field-${Math.random().toString(36).slice(2, 8)}`;
        const span = label.querySelector("span");
        if (span && !span.id) span.id = `${field.id}-label`;
        if (span) field.setAttribute("aria-labelledby", span.id);
      } else if (field.name) {
        field.setAttribute("aria-label", field.name.replace(/^auth\[|\]$/g, ""));
      }
    }
    if (errorId) {
      const described = (field.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean);
      if (!described.includes(errorId)) {
        described.push(errorId);
        field.setAttribute("aria-describedby", described.join(" "));
      }
    }
  }
}

export function prepareSqlPage(content: HTMLElement): void {
  const params = new URLSearchParams(location.search);
  if (!params.has("sql") || params.has("import")) return;
  const forms = directChildren<HTMLFormElement>(content, "form");
  const form = forms.find(
    (candidate) =>
      candidate.method === "post" &&
      Boolean(candidate.querySelector(".sqlarea, textarea[name='query']")),
  );
  for (const pre of directChildren<HTMLElement>(content, "pre")) {
    if (pre.id.startsWith("sql-")) pre.classList.add("at-result-query");
  }
  for (const resultForm of forms) {
    if (resultForm === form) continue;
    if (resultForm.querySelector(":scope > p.sql-footer")) {
      resultForm.classList.add("at-sql-result-form");
    }
  }
  if (!form) return;
  form.classList.add("at-sql-form", "at-edit-form");
  for (const fieldset of Array.from(directChildren<HTMLFieldSetElement>(form, "fieldset"))) {
    const legend = (fieldset.querySelector(":scope > legend")?.textContent || "").trim();
    if (/^history$/i.test(legend)) {
      if (isSectionHidden("sql-history")) fieldset.remove();
      else fieldset.classList.add("at-form-section", "at-sql-history");
      continue;
    }
    fieldset.classList.add("at-form-section");
  }
  const editorRow = directChildren<HTMLParagraphElement>(form, "p").find((child) =>
    Boolean(child.querySelector(".sqlarea")),
  );
  editorRow?.classList.add("at-sql-editor");
  const queryInput = form.querySelector<HTMLTextAreaElement>('textarea[name="query"]');
  if (queryInput) {
    queryInput.classList.add("at-sql-input");
    queryInput.placeholder = t("Enter SQL command\u2026");
    queryInput.setAttribute("aria-label", t("SQL command"));
    if (queryInput.dataset.atSqlInput !== "1") {
      queryInput.dataset.atSqlInput = "1";
      queryInput.addEventListener("keydown", (event) => {
        if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
          event.preventDefault();
          if (typeof form.requestSubmit === "function") form.requestSubmit();
          else form.submit();
        }
      });
    }
  }
  const actionRow = directChildren<HTMLParagraphElement>(form, "p").find((child) =>
    Boolean(child.querySelector('input[type="submit"]')),
  );
  if (actionRow) {
    actionRow.classList.add("at-sql-actions", "at-form-actions");
    form.appendChild(actionRow);
  }
}

export function prepareExportPage(content: HTMLElement): void {
  const params = new URLSearchParams(location.search);
  if (!params.has("dump") && !params.has("export")) return;
  const form = directChildren<HTMLFormElement>(content, "form").find(
    (candidate) =>
      candidate.method === "post" &&
      Boolean(
        candidate.querySelector(
          'select[name="format"], select[name="data_style"], input[name="format"], input[name="output"]',
        ),
      ),
  );
  if (!form) return;
  form.classList.add("at-export-form", "at-edit-form");
  const layout = form.querySelector<HTMLTableElement>(":scope > table.layout");
  layout?.classList.add("at-export-layout");
  for (const table of Array.from(form.querySelectorAll<HTMLTableElement>(":scope > table"))) {
    if (table === layout) continue;
    table.classList.add("at-export-tables");
  }
  const normalizeRows = (): void => {
    for (const span of Array.from(form.querySelectorAll<HTMLElement>('span[id^="Rows-"]'))) {
      const text = formatRowCount(span.textContent);
      if (text && span.textContent !== text) span.textContent = text;
    }
  };
  normalizeRows();
  if (form.dataset.atRowsObserved !== "1") {
    form.dataset.atRowsObserved = "1";
    // Adminer refreshes these row counts asynchronously via script=db.
    const observer = new MutationObserver(() => normalizeRows());
    observer.observe(form, { childList: true, subtree: true, characterData: true });
  }
  const actionRow = directChildren<HTMLParagraphElement>(form, "p").find((child) =>
    Boolean(child.querySelector('input[type="submit"]')),
  );
  if (actionRow) {
    actionRow.classList.add("at-export-actions", "at-form-actions");
    form.appendChild(actionRow);
  }
}

export function prepareGenericForms(content: HTMLElement): void {
  for (const form of directChildren<HTMLFormElement>(content, "form")) {
    const privilegesForm = Boolean(
      form.querySelector('input[name="user"]') && form.querySelector('input[name="host"]'),
    );
    if (form.method !== "post" && !privilegesForm) continue;
    if (
      form.id === "jump-form" ||
      form.classList.contains("at-edit-form") ||
      form.classList.contains("at-create-form") ||
      form.classList.contains("at-import-form") ||
      form.classList.contains("at-sql-form") ||
      form.classList.contains("at-export-form")
    ) {
      continue;
    }
    if (!form.querySelector("input, select, textarea, button")) continue;
    form.classList.add("at-generic-form", "at-edit-form");
    if (privilegesForm) form.classList.add("at-privileges-form");
    if (form.querySelector(":scope > p.sql-footer")) form.classList.add("at-sql-result-form");

    for (const fieldset of directChildren<HTMLFieldSetElement>(form, "fieldset")) {
      fieldset.classList.add("at-form-section");
    }
    const resultFooter = directChildren<HTMLParagraphElement>(form, "p").find((child) =>
      child.classList.contains("sql-footer"),
    );
    if (resultFooter) {
      resultFooter.classList.add("at-result-footer");
      for (const node of Array.from(resultFooter.childNodes)) {
        if (node.nodeType === Node.TEXT_NODE && (node.nodeValue || "").trim() === ",") {
          node.remove();
        }
      }
    }
    for (const paragraph of directChildren<HTMLParagraphElement>(form, "p")) {
      if (paragraph.querySelector(".sqlarea")) paragraph.classList.add("at-code-row");
    }

    // Collect the primary form actions before wrapping any tables. Upstream
    // renders each view's save/submit button at a different nesting depth.
    const controlSelector = privilegesForm
      ? ':scope > input[type="submit"], :scope > button[type="submit"], :scope > p > input[type="submit"], :scope > p > button[type="submit"], :scope > table input[type="submit"]'
      : ':scope > input[type="submit"], :scope > button[type="submit"], :scope > p > input[type="submit"], :scope > p > button[type="submit"]';
    const controls = Array.from(
      form.querySelectorAll<HTMLInputElement | HTMLButtonElement>(controlSelector),
    ).filter(
      (control) =>
        !control.hidden &&
        !control.closest("fieldset") &&
        !control.closest(".scrollable") &&
        (!control.closest("table") || privilegesForm),
    );
    const unique = new Map<string, HTMLInputElement | HTMLButtonElement>();
    for (const control of controls) {
      const name = control.getAttribute("name") || "";
      const value =
        control instanceof HTMLInputElement ? control.value : (control.textContent || "").trim();
      const key = `${control.tagName}:${name}:${value}`;
      const previous = unique.get(key);
      if (previous) previous.remove();
      unique.set(key, control);
    }
    const actionControls = Array.from(unique.values());
    if (actionControls.length) {
      const actions = document.createElement("p");
      actions.className = "at-form-actions at-generic-actions";
      for (const control of actionControls) actions.appendChild(control);
      form.appendChild(actions);
    }

    const foreignTable = Array.from(form.querySelectorAll<HTMLTableElement>("table")).find(
      (table) => Boolean(table.querySelector('select[name^="source["], select[name^="target["]')),
    );
    foreignTable?.classList.add("at-foreign-grid");

    for (const child of Array.from(form.children)) {
      if (child instanceof HTMLDivElement && child.classList.contains("scrollable")) {
        child.classList.add("at-form-table-wrap");
      } else if (child instanceof HTMLTableElement && !child.classList.contains("layout")) {
        child.classList.add("at-form-table");
        const wrapper = document.createElement("div");
        wrapper.className = "scrollable at-form-table-wrap";
        child.parentNode?.insertBefore(wrapper, child);
        wrapper.appendChild(child);
      }
    }

    for (const paragraph of directChildren<HTMLParagraphElement>(form, "p")) {
      if (
        paragraph.classList.contains("at-form-actions") ||
        paragraph.classList.contains("at-code-row") ||
        paragraph.classList.contains("at-result-footer")
      ) {
        continue;
      }
      if (
        paragraph.querySelector(
          "input:not([type='hidden']), select, textarea, button, label, table, pre, .sqlarea",
        )
      ) {
        continue;
      }
      const text = (paragraph.textContent || "").trim();
      const staleNoscript = Boolean(
        paragraph.querySelector(":scope > noscript") && !paragraph.querySelector("a"),
      );
      if (text === "" || staleNoscript) {
        for (const hidden of Array.from(
          paragraph.querySelectorAll<HTMLInputElement>('input[type="hidden"]'),
        )) {
          form.appendChild(hidden);
        }
        paragraph.remove();
        continue;
      }
      paragraph.classList.add("at-form-note");
    }
  }
}

export function prepareSchemaPage(content: HTMLElement): void {
  const schema = content.querySelector<HTMLElement>(":scope > #schema");
  if (!schema) return;
  const wrapper = document.createElement("div");
  wrapper.className = "at-schema-workspace";
  schema.parentNode?.insertBefore(wrapper, schema);
  wrapper.appendChild(schema);
  for (const child of Array.from(content.children)) {
    if (child instanceof HTMLElement && child.matches("p.links")) wrapper.appendChild(child);
  }
}

