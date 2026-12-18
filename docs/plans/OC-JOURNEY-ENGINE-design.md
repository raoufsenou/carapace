<!-- execution-role: design -->
# Port Zero-Dependency Node.js UI Journey Engine with Single-Theme Support

Phase: verified
Revision: 1
Approval: maintainer (2026-12-18)
Locked 2026-12-18

This is the authority for `OC-JOURNEY-ENGINE`. The register alone orders work.
A requirement changes only by a dated amendment here and in `docs/execution-plan.md`.

## Frozen requirements

### REQ-JE-1 — Port zero-dependency Node.js journey engine and static viewer runtime into `skills/carapace/assets/journey/`
Port the zero-dependency Node.js implementation from `resources/ui-journey-review/src/` into `skills/carapace/assets/journey/` (`image.mjs`, `layout.mjs`, `builder.mjs`, `cli.mjs`) alongside its static viewer runtime in `skills/carapace/assets/journey/viewer/` (`runtime.js`, `viewer.css`, `mona-sans.woff2`), preserving PNG/JPEG/WebP dimension parsing, SHA-256 checksum verification, local `assets/` containment (rejecting absolute paths, symlinks escaping `baseDir`, external URLs, and `..` traversal), Oklab PNG LQIP placeholders, automatic spine + non-overlapping collapsible branch layout, and self-contained offline static HTML export (`index.html`, `journey-data.js`, `journey.js`, `journey.css`, `mona-sans.woff2`, `build-manifest.json`). Do not port the Python scripts (`build.py`, `layout.py`), `sync-runtime.mjs`, Shadow DOM Web Component (`viewer/index.js`, `styles.js`), npm package metadata, or demo site. Source: `{ path: "docs/plans/OC-JOURNEY-ENGINE-design.md", anchor: "REQ-JE-1" }`.

### REQ-JE-2 — Adapt `layout.mjs`, `builder.mjs`, and `viewer/runtime.js` for single-theme and dual-theme captures
Relax the upstream hard requirement that every screen must provide both `light` and `dark` variants:
1. Each screen's `variants` accepts `light` only, `dark` only, or both `light` and `dark` (rejecting empty `variants`, unknown theme keys, or missing/mismatched `provenance.theme`).
2. `layout.mjs` computes screen heights and aspect ratios from whichever theme variant is present (`light ?? dark`) and hydrates dimensions, SHA-256 checksums, and `defaultProvenance` for every declared variant.
3. `builder.mjs` validates and copies every declared variant's local capture bytes and checksum, emits preloads for the journey's initial theme, and never fabricates a missing theme.
4. `viewer/runtime.js` initializes to the available theme when only one theme exists across the journey, hides the Light/Dark theme switch when screens have only a single theme, and keeps full dual-theme switching when both `light` and `dark` variants exist. Source: `{ path: "docs/plans/OC-JOURNEY-ENGINE-design.md", anchor: "REQ-JE-2" }`.

### REQ-JE-3 — Trim `cli.mjs` to `layout`, `validate`, `build`, and `--inspect`
Expose a clean zero-dependency CLI at `skills/carapace/assets/journey/cli.mjs` supporting:
- `layout <spec.json> [-o <journey.json>] [--build <dir>] [--base-dir <dir>] [--spine-gap <n>] [--max-branch-cols <n>]`
- `layout --inspect <image> [...]`
- `validate <journey.json>`
- `build <journey.json> --output <dir>`
Drop `init`, `install-skill`, and the long-running `preview` HTTP server so agents never leave orphaned background servers or duplicate Carapace's installer. Source: `{ path: "docs/plans/OC-JOURNEY-ENGINE-design.md", anchor: "REQ-JE-3" }`.

### REQ-JE-4 — Add automated tests, wire into `scripts/verify.mjs`, and verify OpenCode temp-dir install
Add `skills/carapace/assets/journey/journey.test.mjs` covering:
- PNG/JPEG/WebP inspection, SHA-256 mismatch failure, path-traversal / missing-file rejection, and concise spec auto-layout with non-overlapping collapsible branches.
- Single-theme (`light`-only and `dark`-only) and dual-theme (`light`+`dark`) `layout`, `validate`, and `build` exports (verifying `index.html`, `journey-data.js`, `journey.js`, `journey.css`, `mona-sans.woff2`, `build-manifest.json`, and copied images).
- CLI exit codes and output for `layout --build`, `layout --inspect`, `validate`, `build`, and unknown/removed commands (`init`, `install-skill`, `preview`).
Wire `skills/carapace/assets/journey/journey.test.mjs` into `JS_TEST_SUITES` in `scripts/verify.mjs`, confirm `scripts/install.test.mjs` proves `skills/carapace/assets/journey/` installs cleanly into a temporary OpenCode home without editing `scripts/install.mjs` or adding a 4th skill, and verify `node scripts/verify.mjs` passes. Source: `{ path: "docs/plans/OC-JOURNEY-ENGINE-design.md", anchor: "REQ-JE-4" }`.

## Decisions

### D1. Runtime language for the journey builder/layout engine
1. Port only the zero-dependency Node.js ESM implementation (`src/*.js` -> `skills/carapace/assets/journey/*.mjs`) (Recommended): Carapace is already 100% Node.js with zero Python requirement, eliminating ~1,340 lines of duplicate Python code and `sync-runtime.mjs` drift.
2. Port the Python 3.10+ scripts (`build.py` + `layout.py`): introduces a second runtime dependency and diverges from every other Carapace tool (`status.mjs`, `check-execution-plan.mjs`, `check-records.mjs`).

### D2. Where to bundle the journey engine inside Carapace
1. Bundle inside `skills/carapace/assets/journey/` (Recommended): keeps Carapace at 3 skills and 1 slash command, auto-installs via `scripts/install.mjs` (`SKILL_PARTS` already includes `assets`) with zero installer changes, and matches `status.mjs` placement.
2. Create a 4th sibling skill `skills/ui-journey-review/`: adds an extra installed skill directory and boilerplate without standalone-install demand inside Carapace.

### D3. Handling single-theme applications
1. Support `light`-only, `dark`-only, and `light`+`dark` variants natively while hiding the theme toggle for single-theme journeys (Recommended): lets single-theme apps generate real visual flow canvases without failing or wasting time capturing/fabricating a nonexistent theme.
2. Preserve upstream's mandatory Light+Dark pair requirement: blocks single-theme apps from building screenshot canvases at all.

### D4. CLI subcommand surface
1. Keep only `layout`, `validate`, `build`, and `--inspect`; drop `init`, `install-skill`, and blocking `preview` (Recommended): exported static `index.html` opens offline directly (`file://`), avoids orphaned local HTTP servers, and keeps `scripts/install.mjs` as the sole installer.
2. Port all upstream CLI commands including `preview` and `install-skill`: risks agents starting persistent servers and ships dead `.claude`/`.cursor` install code.

## Assumptions

- `scripts/install.mjs` recursively copies all files under `skills/carapace/assets/` (including binary `mona-sans.woff2`) without modifying `scripts/install.mjs` — Check: verify `collect()` in `scripts/install.mjs` and run `scripts/install.test.mjs`. [spike-first: no]
- `viewer/runtime.js` only requires small localized changes in theme initialization, `variantFor()`, `platformFor()`, and `themeSwitch()` to support single-theme journeys cleanly — Check: inspect all theme references in `resources/ui-journey-review/src/viewer/runtime.js` before editing. [spike-first: no]

## Result criteria

- Running `node skills/carapace/assets/journey/cli.mjs layout <spec.json> -o <journey.json> --build <site>` succeeds on `light`-only, `dark`-only, and `light`+`dark` specs with real raster screenshots, emitting a self-contained static site and valid `build-manifest.json`.
- `validate` fails closed on missing files, path traversal, SHA-256 mismatch, empty `variants`, and mismatched `provenance.theme`.
- `node scripts/verify.mjs` passes with `journey.test.mjs` included in `JS_TEST_SUITES`.

## Expected files

- `skills/carapace/assets/journey/image.mjs` — Zero-dependency PNG/JPEG/WebP dimension reader, SHA-256 helper, and PNG Oklab LQIP encoder
- `skills/carapace/assets/journey/layout.mjs` — Concise spec hydrator and non-overlapping spine + collapsible branch auto-layout (single- and dual-theme)
- `skills/carapace/assets/journey/builder.mjs` — Fail-closed v2 validator and self-contained static site exporter (single- and dual-theme)
- `skills/carapace/assets/journey/cli.mjs` — Trimmed CLI (`layout`, `validate`, `build`, `--inspect`)
- `skills/carapace/assets/journey/viewer/runtime.js` — Static pan-and-zoom canvas runtime adapted to hide theme switcher for single-theme journeys
- `skills/carapace/assets/journey/viewer/viewer.css` — Static canvas stylesheet
- `skills/carapace/assets/journey/viewer/mona-sans.woff2` — Bundled SIL OFL-1.1 variable font for zero-network offline exports
- `skills/carapace/assets/journey/journey.test.mjs` — Unit, CLI, single/dual-theme build, and falsification tests
- `scripts/verify.mjs` — Register `skills/carapace/assets/journey/journey.test.mjs` in `JS_TEST_SUITES`
- `scripts/install.test.mjs` — Assert `skills/carapace/assets/journey/` files install cleanly into a temp OpenCode home

## Verification plan

- `REQ-JE-1`..`REQ-JE-3`: `node --test skills/carapace/assets/journey/journey.test.mjs` covering image parsing, layout, validation failures, single-theme and dual-theme builds, and trimmed CLI behavior.
- `REQ-JE-4`: `node --test scripts/install.test.mjs scripts/verify.test.mjs` and `node scripts/verify.mjs` exit `0`.

## Risks

- Minifying `runtime.js` or patching single-theme logic could break canvas rendering or theme switching on dual-theme journeys — Mitigation: keep `runtime.js` edits minimal and surgical, preserve `minifyJs`/`minifyCss` tests, and test both single-theme and dual-theme emitted `journey-data.js` / `journey.js` / `index.html` payloads in `journey.test.mjs`.

## Non-goals

- Porting Python scripts (`build.py`, `layout.py`), `sync-runtime.mjs`, Shadow DOM Web Component (`<ui-journey-review>`), npm library exports, or the `site/` marketing demo.
- Modifying `scripts/install.mjs`, `skills/execution-plan-integrity/`, `skills/app-slop-audit/`, or `agents/carapace-*.md`.
- Running live `scripts/install.mjs --replace` against user home directories or committing without authorization.

## Discoveries

- **2026-12-18 — `deviation` (`recorded`)**: Updated `scripts/verify.test.mjs` alongside `scripts/verify.mjs` because `scripts/verify.test.mjs` asserts the exact `JS_TEST_SUITES` array contents and requires `'skills/carapace/assets/journey/journey.test.mjs'` to keep `node scripts/verify.mjs` green.
