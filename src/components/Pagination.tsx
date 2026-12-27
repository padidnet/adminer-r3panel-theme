import { For, createEffect, createMemo, createSignal } from "solid-js";
import { Button } from "../ui/Button";
import { initialPageSize, rememberPageSize } from "../config";
import { t } from "../i18n";

function pageItems(pages: number, current: number): Array<number | "ellipsis"> {
  if (pages <= 7) return Array.from({ length: pages }, (_, index) => index);
  const items: Array<number | "ellipsis"> = [0];
  const start = Math.max(1, current - 1);
  const end = Math.min(pages - 2, current + 1);
  if (start > 1) items.push("ellipsis");
  for (let page = start; page <= end; page++) items.push(page);
  if (end < pages - 2) items.push("ellipsis");
  items.push(pages - 1);
  return items;
}

export function Pagination(props: {
  rows: HTMLTableRowElement[];
  totalRows: number;
  ensureRows: (needed: number) => Promise<number>;
}) {
  const [pageSize, setPageSize] = createSignal(initialPageSize());
  const [page, setPage] = createSignal(0);
  let jumpInput: HTMLInputElement | undefined;
  const [loadedRows, setLoadedRows] = createSignal(props.rows.length);
  const [loading, setLoading] = createSignal(false);
  const total = () => Math.max(props.totalRows, props.rows.length);
  const pages = createMemo(() => Math.max(1, Math.ceil(total() / pageSize())));
  const safePage = () => Math.min(Math.max(0, page()), pages() - 1);
  const rangeStart = () => safePage() * pageSize();
  const rangeEnd = () => Math.min(total(), rangeStart() + pageSize());
  const items = createMemo(() => pageItems(pages(), safePage()));

  createEffect(() => {
    const start = rangeStart();
    const end = rangeEnd();
    const loaded = loadedRows();
    props.rows.forEach((row, index) => {
      row.hidden = index < start || index >= Math.min(end, loaded);
    });
    if (end > loaded) {
      setLoading(true);
      props
        .ensureRows(end)
        .then((count) => setLoadedRows(count))
        .catch(() => undefined)
        .finally(() => setLoading(false));
    }
  });

  const info = () => {
    if (loading()) return t("Loading rows\u2026");
    if (total() === 0) return t("No rows");
    return t("Showing {start}\u2013{end} of {total} rows", {
      start: rangeStart() + 1,
      end: rangeEnd(),
      total: total(),
    });
  };

  return (
    <div
      class="at-data-pagination"
      aria-label={t("Pagination")}
      hidden={total() <= 10}
      aria-busy={loading() ? "true" : "false"}
    >
      <span class="at-pagination-info" role="status" aria-live="polite">{info()}</span>
      <div class="at-pagination-controls">
        <label class="at-page-size">
          {t("Rows per page")}
          <select
            aria-label={t("Rows per page")}
            value={String(pageSize())}
            disabled={loading()}
            onChange={(event) => {
              const next = Number(event.currentTarget.value) || initialPageSize();
              setPageSize(next);
              rememberPageSize(next);
              setPage(0);
            }}
          >
            <For each={[...new Set([10, 25, 50, 100, pageSize()])].sort((a, b) => a - b)}>
              {(size) => <option value={String(size)}>{size}</option>}
            </For>
          </select>
        </label>
        <form
          class="at-page-jump"
          onSubmit={(event) => {
            event.preventDefault();
            const value = Number(jumpInput?.value);
            if (!Number.isFinite(value)) return;
            setPage(Math.min(Math.max(1, Math.trunc(value)), pages()) - 1);
            if (jumpInput) jumpInput.value = "";
          }}
        >
          <input
            ref={jumpInput}
            type="number"
            inputmode="numeric"
            min="1"
            max={pages()}
            placeholder={t("Page")}
            aria-label={t("Go to page")}
            title={t("Go to page")}
          />
          <Button type="submit" variant="secondary" size="sm" disabled={loading()}>
            {t("Go")}
          </Button>
        </form>
        <span class="at-page-nav">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            class="at-page-button at-page-prev"
            title={t("Previous page")}
            aria-label={t("Previous page")}
            disabled={loading() || safePage() === 0}
            onClick={() => setPage(Math.max(0, safePage() - 1))}
          >
            <span aria-hidden="true">‹</span>
          </Button>
          <span class="at-page-numbers">
            <For each={items()}>
              {(item) =>
                item === "ellipsis" ? (
                  <span class="at-page-ellipsis">…</span>
                ) : (
                  <Button
                    type="button"
                    variant={item === safePage() ? "primary" : "ghost"}
                    size="sm"
                    class={`at-page-number${item === safePage() ? " active" : ""}`}
                    aria-current={item === safePage() ? "page" : undefined}
                    disabled={loading()}
                    onClick={() => setPage(item)}
                  >
                    {item + 1}
                  </Button>
                )
              }
            </For>
          </span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            class="at-page-button at-page-next"
            title={t("Next page")}
            aria-label={t("Next page")}
            disabled={loading() || safePage() >= pages() - 1}
            onClick={() => setPage(Math.min(pages() - 1, safePage() + 1))}
          >
            <span aria-hidden="true">›</span>
          </Button>
        </span>
      </div>
    </div>
  );
}

