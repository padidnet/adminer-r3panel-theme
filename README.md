# adminer-r3panel-theme

Generic modern SolidJS theme for [Adminer](https://www.adminer.org/) with
muted light and dark-slate color schemes.

<p align="center">
  <img src="assets/adminer-hero.png" alt="Adminer theme data explorer in dark and light themes" width="640" />
</p>

The theme mounts a modern shell around Adminer's stock server-rendered UI:
header, sidebar, breadcrumbs, custom database/language dropdowns, table
explorer with pagination, structure tabs and soft same-origin GET navigation.
Adminer still handles authentication, CSRF, forms, queries and inline scripts.
It does not modify `adminer.php`.

Demos:

- **Themed showcase:** <https://padidnet.github.io/adminer-r3panel-theme/> (this repository's static demo)
- **Official unthemed Adminer in the browser:** <https://padidnet.github.io/adminer-browser-demo/> ([source](https://github.com/padidnet/adminer-browser-demo)) — official unmodified Adminer as a lean example of [`php-wasm-static-template`](https://github.com/padidnet/php-wasm-static-template).
- **Reusable PHP-WASM static template:** <https://github.com/padidnet/php-wasm-static-template> — generic runtime, loader, CLI, reusable CI workflow, and configuration docs shared by both demos.

## Gallery

5:4 screenshots (1200×960) captured from the bundled demo Adminer instance by
the `screenshots` workflow on stable release tags (and when a pre-release is
promoted to a release), with manual dispatch available (`assets/`). The hero
image above combines the dark (left) and light (right) data explorer captures
with a diagonal cut.

### Dark

| Databases | Database | Data | Structure | Create table | Inline edit | Login |
| --- | --- | --- | --- | --- | --- | --- |
| <img src="assets/adminer-databases-dark.png" alt="Database list (dark)" width="150" /> | <img src="assets/adminer-database-dark.png" alt="Database view (dark)" width="150" /> | <img src="assets/adminer-data-dark.png" alt="Data view (dark)" width="150" /> | <img src="assets/adminer-structure-dark.png" alt="Structure view (dark)" width="150" /> | <img src="assets/adminer-create-table-dark.png" alt="Create table (dark)" width="150" /> | <img src="assets/adminer-inline-dark.png" alt="Inline editing (dark)" width="150" /> | <img src="assets/adminer-login-dark.png" alt="Login (dark)" width="150" /> |

### Light

| Databases | Database | Data | Structure | Create table | Inline edit | Login |
| --- | --- | --- | --- | --- | --- | --- |
| <img src="assets/adminer-databases-light.png" alt="Database list (light)" width="150" /> | <img src="assets/adminer-database-light.png" alt="Database view (light)" width="150" /> | <img src="assets/adminer-data-light.png" alt="Data view (light)" width="150" /> | <img src="assets/adminer-structure-light.png" alt="Structure view (light)" width="150" /> | <img src="assets/adminer-create-table-light.png" alt="Create table (light)" width="150" /> | <img src="assets/adminer-inline-light.png" alt="Inline editing (light)" width="150" /> | <img src="assets/adminer-login-light.png" alt="Login (light)" width="150" /> |

## Serverless static demo

Stable `v*` release tags (and GitHub pre-releases promoted to releases, or
manual workflow dispatch) deploy a fully static, browser-only Adminer demo to
GitHub Pages using the Actions pages artifact workflow (no `gh-pages` branch);
the `screenshots` workflow also refreshes the screenshot gallery then:

- `https://padidnet.github.io/adminer-r3panel-theme/`

The demo runs real PHP 8.4, SQLite and Adminer in the browser through
[`php-cgi-wasm`](https://github.com/seanmorris/php-wasm) inside a Service Worker;
no PHP server is required by GitHub Pages. The theme assets are the same root
`adminer.js` and `adminer.css` built by this repository, wired up through a
small `php-wasm.config.mjs` and built with the generic
[`php-wasm-static-template`](https://github.com/padidnet/php-wasm-static-template)
CLI. Changes persist only in that visitor's browser (IndexedDB); clear site
data or bump the seed to reset.

The demo schema includes `customers`, `products`, `orders`, `order_items`,
`reviews`, and a 240-row `events` table for pagination/load-more stress.
Sample rows cover URL/email cells, NULL vs empty strings, booleans, JSON
objects, binary blobs, long multi-line labels, negative/zero values,
Persian/Arabic/Japanese Unicode, and related foreign keys so the theme's
rendering and interactions can be exercised end to end.

Runtime assets are cached by per-file SHA-256 content hash, so later theme or
demo updates only download changed files while unchanged PHP/WASM dependencies
stay cached. The loading screen downloads up to five assets in parallel and
shows per-asset progress plus checksum verification states. This demo points at
the canonical shared runtime published by the template repo
(`https://padidnet.github.io/php-wasm-static-template/runtime-manifest.json`),
so its `gh-pages` branch no longer carries the ~15 MiB PHP-WASM binaries, and
visitors who open both this demo and the official unthemed demo on
`padidnet.github.io` reuse the same verified runtime from origin-wide Cache
Storage. It uses Adminer's SQLite driver, not MySQL/MariaDB, and the Pages
deployment is updated on stable release tags (or when a pre-release is promoted
to a release). The existing `assets/` screenshot gallery and the r3panel
integration remain unchanged.

For a local build of the static demo:

```sh
npm ci
npm run build
node scripts/fetch-adminer.mjs demo/adminer.php
npx php-wasm-static install
npx php-wasm-static build
npx php-wasm-static validate
npx php-wasm-static serve
```

Open <http://127.0.0.1:8080/>. The loader/template configuration lives in
`php-wasm.config.mjs`; the Adminer wrapper, schema, and theme build remain in
this repo. GitHub Actions uploads `dist-static-demo/` as the Pages artifact and
deploys it with `actions/deploy-pages`, matching the other padidnet demos.

Playwright smoke tests cover desktop and mobile data grids, keyboard grid
navigation, type rendering, copy/TSV actions, column resizing,
inline editing, filtering, export, success/error-free navigation, theme
switching, RTL layout, login helpers, config/API options, and console errors.
Visual regression baselines cover the desktop database view, desktop data
view in light/dark, mobile orders, and RTL login:

```sh
npx playwright install chromium
npm test
npm run test:visual
```

The tests use `dist-static-demo/` built above and fixture pages under
`tests/fixtures/`. Update visual baselines intentionally with
`UPDATE_VISUAL=1 npm run test:visual`.

## Build

Every commit in this repository includes the built root artifacts:

- `adminer.js` — minified IIFE bundle with embedded Solid runtime
- `adminer.css` — minified theme styles

Source is split for maintainability:

```text
src/adapter/      config-independent Adminer DOM adapters (common, database, dataGrid, forms, index)
src/components/   SolidJS shell components (Dropdown, menus, sidebar, pagination, search, header)
src/styles/       CSS sections imported by src/adminer.css
src/App.tsx       top-level shell orchestrator
```

```sh
npm ci
npm run build
```

CI runs typecheck, builds, and validates `adminer.js` (syntax check + theme
markers) and `adminer.css` (PostCSS parse + markers) before publishing rebuilt
root artifacts on `main`. Pull requests additionally require the committed root
artifacts to match the source build.

## Install

The theme does not require modifying `adminer.php`. Choose the method that
matches your Adminer entry point.

### Stock Adminer — official plugin (no PHP edits)

Adminer already loads `adminer.css` automatically from the directory it runs
in, and the official `adminer.js` plugin loads `adminer.js` with the request's
CSP nonce:

1. Copy `adminer.css` and `adminer.js` beside `adminer.php`.
2. Download the official `adminer.js` plugin (`adminer.js.php`) from the
   [Adminer plugins page](https://www.adminer.org/en/plugins/#adminer.js) and
   place it in an `adminer-plugins/` directory beside `adminer.php`:

```text
adminer.php
adminer.css
adminer.js
adminer-plugins/
└── adminer.js.php
```

No PHP edits are needed. Adminer's runtime auto-loader scans
`adminer-plugins/*.php` (the upstream source repository's `plugins/` folder
name is not used at runtime). This loads the theme with its default
configuration.

**Wrapper caveat:** Adminer skips automatic plugin loading when the entry PHP
file defines `adminer_object()` (for example a custom authentication or login
hand-off wrapper). In that case, placing the plugin alone in `adminer-plugins/`
has no effect; use the wrapper method below instead.

### Custom wrapper or theme configuration

Copy `adminer.css` and `adminer.js` beside your entry PHP file (the wrapper or
index file that includes `adminer.php`) and emit the theme configuration and
nonce-protected script tag from its Adminer `head()` hook, before Adminer's
stylesheet loads:

```php
echo \Adminer\script(
    'window.AdminerThemeConfig = ' . json_encode([
        'brand' => [
            'title' => 'My Panel',
            'subtitle' => 'Adminer',
            'logo' => '/path-or-data-uri.svg',
        ],
        'tokens' => ['primary' => '#2563eb'],
        'darkTokens' => ['primary' => '#60a5fa'],
    ], JSON_UNESCAPED_SLASHES) . ';'
);
echo \Adminer\script_src('adminer.js?v=' . filemtime(__DIR__ . '/adminer.js'), true);
```

Adminer automatically loads `adminer.css` beside `adminer.php`; the wrapper
only needs to emit `window.AdminerThemeConfig` when customizing the theme and
the `adminer.js` script tag. This is the method used by wrappers that define
`adminer_object()` so the official plugin auto-loader is bypassed. The theme
script can be served directly beside `adminer.php` (same origin is recommended
so a strict CSP can keep `script-src` nonce/self-only).

## Configuration

Set `window.AdminerThemeConfig` before loading `adminer.js`:

```ts
interface AdminerThemeConfig {
  brand?: { title?: string; subtitle?: string; logo?: string };
  tokens?: Record<string, string>;      // light theme CSS variable values
  darkTokens?: Record<string, string>;  // dark theme CSS variable values
  showDonationNote?: boolean;           // default true; false hides the account-menu note
  showCreateDatabase?: boolean;         // default true; false hides the database creation "+"
  showLogout?: boolean;                 // default true; false hides the account-menu logout action
  translations?: Record<string, string>; // optional overrides keyed by English source string
  defaultTheme?: "system" | "light" | "dark"; // initial theme when none is stored (default "system")
  density?: "compact" | "comfortable" | "spacious"; // table/form spacing preset (default "comfortable")
  rowHeight?: number;                          // optional data-grid row height in pixels
  sidebarDefault?: "expanded" | "collapsed";   // desktop sidebar default (default "expanded")
  hiddenSections?: Array<               // optional Adminer sections to hide; empty by default
    "server-links" | "kill" | "db-checkboxes" | "drop-database" | "sql-history"
  >;
  defaultPageSize?: number;              // default rows per page (default 25)
  persistPageSize?: boolean;             // remember visitor page size in localStorage (default false)
  showCopyColumn?: boolean;              // show per-row copy action column (default true)
}

interface AdminerThemeApi {
  version: string;
  getConfig(): AdminerThemeConfig;
  getTheme(): "system" | "light" | "dark";
  getResolvedTheme(): "light" | "dark";
  setTheme(mode: "system" | "light" | "dark"): void;
  announce(message: string): void;
  isSectionHidden(name: string): boolean;
}
```

`window.AdminerTheme` exposes the runtime API above, and theme changes dispatch
`window` event `adminer-theme:theme-change` with `detail: { theme, dark }`.
`tokens` / `darkTokens` may override brand colors and any other theme custom
property (with or without the leading `--`). By default Adminer's server links,
kill/drop controls, and SQL history fieldset are shown; use `hiddenSections` to
hide only the ones a deployment does not want.

The data grid supports keyboard-first navigation: Arrow keys move cells,
Home/End moves within a row, Ctrl/Cmd+Home/End jumps to grid corners, F2/Enter
edits, Escape cancels, and Space toggles row selection. The inline editor's
per-cell Save/Cancel buttons commit or discard the edited cell immediately.
Copy actions cover the current cell and the per-row copy column.

Import and Export are labeled actions pinned to the bottom of the sidebar
footer, keeping the sidebar `...` menu for remaining secondary actions. The
desktop sidebar fills the available viewport height and the mobile drawer fills
the space between the header and bottom edge; the search header and footer stay
fixed while the sidebar's database/table list scrolls independently. Database
table listings use visible action labels (for example `Edit`).

Theme labels follow Adminer's selected language automatically from the page's
`<html lang>` attribute; built-in translations cover all Adminer languages.
`translations` can override individual labels (keyed by the English source
string used by the theme).

Token keys map to the base CSS variables defined in `src/tokens.css` (without
`--`, or with it accepted): `bg`, `surface`, `surface-muted`, `sidebar`,
`sidebar-muted`, `text`, `text-muted`, `border`, `border-strong`, `primary`,
`primary-hover`, `primary-contrast`, `primary-soft`, `danger`, `danger-soft`,
`danger-border`, `danger-hover`, `on-danger`, `good`, `good-soft`, `warn`,
`warn-soft`, `info`, `info-soft`, `shadow`, `login-bg`, `brand-mark-bg`,
`brand-mark-ring`, `focus-ring`, `input-bg`, `field-label`, `badge-bg`,
`badge-text`, `notice-bg`, `notice-border`, `notice-text`, `backdrop`,
`logo-light`, `logo-dark`.

Without configuration the theme uses a muted slate light palette by default
and a dark-slate palette under OS `prefers-color-scheme: dark`. Both schemes
are captured in the gallery above.

## Pinning from another project

Use immutable raw URLs pinned to a full commit SHA and verify SHA-256:

```text
https://raw.githubusercontent.com/padidnet/adminer-r3panel-theme/<commit>/adminer.js
https://raw.githubusercontent.com/padidnet/adminer-r3panel-theme/<commit>/adminer.css
```

## License

MIT


## Demo screenshots

`demo/` contains the minimal Adminer wrapper (`demo/index.php`) and MariaDB
seed (`demo/schema.sql`) used by the **Screenshots** GitHub Actions workflow.
The workflow runs on stable release tags and when a pre-release is promoted to
a release (and via manual dispatch), builds and validates the theme, starts a
local demo Adminer instance, captures 5:4 dark/light screenshots plus the
combined hero with Playwright, and commits them to `main` as `padidadmin`.
