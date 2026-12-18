# Audit, reconcile, and report

> This reference is loaded from `skills/carapace/SKILL.md`. The root invariants and OpenCode rules still apply.

## Mode 2A: Audit lifecycle (`/carapace audit [scope]`)

`reconcile` and `report` are steps inside this lifecycle. They remain available through the plain-text numbered menu and natural prompts, not as separate documented commands.

Use when the user asks to run, reconcile, or rewrite an audit (with or without naming `ui` / `non-ui`).

Read only `app-slop-audit/references/records.md` and the single mode reference you need (`references/ui.md` or `references/non-ui.md`, plus `references/report.md` when generating `review.html`). **Never** read `check-records.mjs`, `records.mjs`, `report.mjs`, `report.css`, or `report.js` source files (copy `report.css` and `report.js` via `cp`).

**Resolving Audit Scope Without Forcing `ui` / `non-ui` Flags**:
- Internal records live under `docs/audit/ui/` (screens & visual UI) and `docs/audit/non-ui/` (backend, data, API, CLI, and code).
- Determine which internal directory (`ui` vs `non-ui`) applies:
  1. If the user's prompt mentions screens, pages, layout, visual polish, or `ui`, use `ui`.
  2. If the user's prompt mentions backend, API, database, queries, security, CLI, worker, code, or `non-ui`, use `non-ui`.
  3. If the repository has no frontend (`appProfile.hasUi === false` in `status.mjs --json`), automatically use `non-ui`.
  4. If the user typed bare `/carapace audit` on a web/full-stack repository without specifying scope, present two plain-text numbered options and wait for their reply:
     - `1. Audit screens & UI (Recommended)` -> `/carapace audit screens and UI`
     - `2. Audit backend, data & code` -> `/carapace audit backend, data, and code`

**Inspect `docs/audit/<audit>/` first (never combine `audit` / `reconcile` / `report` with `decide` or `apply` in one uninterrupted pass):**

1. **Guard against undecided findings on the latest `v<N>.json`**:
   - If the latest `v<N>.json` (in `docs/audit/<audit>/shared/` or `docs/audit/<audit>/<app>/`) still has undecided `open` findings or unanswered reopen proposals, **do not silently jump into `decide` and do not start `v<N+1>`**:
     - Stop and present the plain-text numbered preflight options: `1. Record verdicts on the open findings of v<N> first (/carapace decide <app>) (Recommended)` vs `2. Proceed anyway`.
2. **Unreconciled Multi-App Round or Report Correction (`reconcile` / `report`)**:
   - **If rewriting a report (`report`)**: Follow `app-slop-audit` `Mode: report` steps 1–8 from existing captures and records before any verdicts exist on the latest version. Verify with `check-records.mjs <audit> <app> --report` and **stop** with `Next → /carapace decide <app>`.
   - **If reconciling across apps (`reconcile`)**: Follow `app-slop-audit` `Mode: reconcile` steps 1–8 across all apps whose latest `v<N>.json` has no verdicts yet. Move shared-code findings into `docs/audit/<audit>/shared/v<N>.json` (and `shared/config.json` on v1), update each app's `v<N>.json` (`withdrawn` with `shared` or cut down to its local part), write `docs/audit/<audit>/shared/reports/v<N>/review.html` and rewrite each corrected app report, verify with `check-records.mjs <audit> --report`, and **stop** with `Next → /carapace decide shared`.
3. **Run Next Audit Version (`v1` or `vN`, Single-App or Multi-App Fan-Out)**:
   - Ensure `docs/audit/*/*/reports/` is in `.gitignore` and the committed toolkit directory named by `config.json` (e.g. `tools/audit/`) exists. If an app has no `config.json` yet, confirm severity definitions (`high`, `medium`, `low`) and `standards.designAuthority` with the maintainer in plain text one question at a time before writing `docs/audit/<audit>/<app>/config.json`.
   - If `status.mjs --json` shows `auditState.targets` already has a clean `v<N>.json` at `HEAD` (`isClean: true` and `matchesHead: true`, e.g. left uncommitted from an interrupted turn), verify it with `node <carapace-skill-path>/../app-slop-audit/assets/checker/check-records.mjs <audit> <app>` instead of re-running the audit from scratch.
   - **Zero-finding rule (`0` open findings)**:
     - Every `v<N>.json` **always** requires `"report": "docs/audit/<audit>/<app>/reports/v<N>/review.html"` and a valid `reports/v<N>/review.html` (with `report.css` and `report.js` copied beside it via `cp`), even when `raised` is `[]` and `0` findings are open (`review.html` records each `rechecked` finding that `holds`, any `cleared` items, and the `id="coverage"` appendix, with no finding cards). On a multi-app re-audit (`v<N>` with `N > 1`), if no app raises or reopens any shared-code finding, `docs/audit/<audit>/shared/` stays at its existing version and does not add a `v<N>.json`.
     - Whenever an audit (`v1` or `v<N>`) finishes with **0 open findings**, do **not** suggest `/carapace decide <app>` — re-run `node <carapace-skill-path>/assets/status.mjs --root <repo> --json` and use its `nextPrompt`.
   - **Single-app run (`<app>`)**:
     - Follow `app-slop-audit` `Mode: audit` steps 1–9: record `git rev-parse --short HEAD`, tidy earlier report folders, capture from a production build at real-use dimensions into `docs/audit/<audit>/<app>/reports/v<N>/` (in `reports/v<N>/capture/*.mjs` scripts, import toolkit modules via `pathToFileURL(path.resolve(process.cwd(), 'tools/audit/...')).href` rather than counting `../` relative segments), re-check every earlier non-rejected/non-obsolete finding first, inspect for new findings (`A1`, `B1`, ...), write `docs/audit/<audit>/<app>/v<N>.json` and `reports/v<N>/review.html` from `<carapace-skill-path>/../app-slop-audit/assets/report/review.html` (copying `report.css` and `report.js` beside it via `cp`), verify with `node <carapace-skill-path>/../app-slop-audit/assets/checker/check-records.mjs <audit> <app> --report`, kill any server started for capture, update `IDLE REASON` / `RESUME WHEN` in `docs/execution-plan.md` when `NOW` is `IDLE`, and **stop** with `Next → /carapace decide <app>` (or the next stage from `status.mjs --json` if `0` open findings were raised).
   - **Multi-app fan-out (`<app1>, <app2>, ...`)**:
     - **Inline variant (`gate.inline === true`, default or `--inline`)**: do not spawn per-app `carapace-*` workers. Audit the apps **serially in the orchestrator context**: build, serve, capture, and kill each app before starting the next, so no browser tab or CDP isolation is needed. Follow the same `app-slop-audit` record/report rules for each app, then run `reconcile` and `check-records.mjs` exactly as below; report `no subagents spawned (inline)` instead of naming workers. Pass `--delegate` (or set `workflow.inline: false`) to use parallel per-app workers below.
     - Follow `app-slop-audit/SKILL.md` (`One app or several`):
       1. Confirm `git status` is clean and no one outside the run is working in the repo; record the audit fan-out in the canonical execution register (`docs/execution-plan.md`).
       2. Confirm severity definitions for any app missing `config.json` upfront so no worker has to ask.
       3. Build each app at the audited commit one after another and serve each on its own isolated port with its own data copy (and external/paid calls pointed at a refusing address), recording each server's PID.
       4. Spawn one `carapace-heavy` or `carapace-careful` worker per app concurrently via OpenCode's `subagent` tool (**omit `model`** so workers inherit the parent session model; inject `agents.packageManager` when set and `agents.extraRules` when non-empty into each worker brief — see `references/agents.md`). **Browser CDP isolation for `ui` audits**: assign each worker its own dedicated browser tab/target ID or serialize browser commands through `node <carapace-skill-path>/../app-slop-audit/assets/fanout/fanout.mjs run -- <command>`. **No browser in `non-ui` audits**: never launch headless Chrome/Playwright or take screenshots of `review.html` (`check-records.mjs --report` verifies `review.html` statically); use a single fast `01-capture.mjs` script and copy `report.css` / `report.js` via `cp`. Each worker writes **only** inside `docs/audit/<audit>/<app>/`, builds nothing, starts/stops no server, changes nothing in the plan, `.gitignore`, or toolkit, commits nothing, and returns any questions or toolkit helpers in its final report.
       5. When all `<background-result>` reports return: kill every started server by PID, add returned helpers/checks to the committed toolkit, close the fan-out entry in the register, automatically run **`reconcile`** across the apps into `docs/audit/<audit>/shared/`, run `node <carapace-skill-path>/../app-slop-audit/assets/checker/check-records.mjs <audit> --report`, and **stop** with `Next → /carapace decide shared` (or the next stage from `status.mjs --json` if all apps had `0` open findings).
