<!-- execution-role: design -->
# Wire Interactive UI Journey Playbook, Plain-English Routing, Opt-In Verify Hook, and UI Audit Checks

Phase: verified
Revision: 1
Approval: maintainer (2026-12-18)
Locked 2026-12-18

This is the authority for `OC-JOURNEY-PLAYBOOK-AND-ROUTING`. The register alone orders work.
A requirement changes only by a dated amendment here and in `docs/execution-plan.md`.

## Frozen requirements

### REQ-JP-1 — Add concise on-demand `skills/carapace/references/journey.md`
Create `skills/carapace/references/journey.md` as an on-demand playbook (~60–90 lines) loaded only when a user requests an interactive user-flow review or a ticket plan opts into one during `verify <ID>`:
1. **Flow-mapping discipline**: start with the shortest complete path from entry to result; add collapsible branches only where behavior actually differs (permissions, empty, loading, error, cancel, retry); distinguish observed behavior, source-confirmed behavior, and unverified gaps; never fabricate, redraw, or invert screenshots; keep flow mapping strictly read-only with no product code edits and no new commit or merge gate.
2. **Reuse-first & gitignored output**: check for fresh current-`HEAD` captures first (e.g. from a `verify` run or `docs/audit/ui/<app>/reports/vN/shots/`) to avoid redundant browser runs; capture only missing states and themes actually supported by the app (single-theme or dual-theme, never inventing a missing theme). Write spec, captures, `journey.json`, and exported static `site/` under a dedicated gitignored folder `docs/journeys/<slug>/` (outside `docs/audit/` and outside `requiredGlobs`, adding `docs/journeys/` to `.gitignore` once when absent).
3. **CLI & delivery**: run `node <carapace-skill-path>/assets/journey/cli.mjs layout <spec.json> -o <journey.json> --build <site>` without ever reading `assets/journey/` implementation or viewer source into context; skip per-task `REVIEW.md` status files and per-run viewer-chrome QA rituals; deliver the `docs/journeys/<slug>/site/index.html` path plus a concise coverage and limitations summary in plain text, killing any app server started for capture immediately after screenshots complete. Source: `{ path: "docs/plans/OC-JOURNEY-PLAYBOOK-AND-ROUTING-design.md", anchor: "REQ-JP-1" }`.

### REQ-JP-2 — Wire read-only plain-English `journey` routing with capability gating in `prompt.mjs`
Extend `skills/carapace/assets/prompt.mjs` so plain-English prompts asking to show what was built as a user flow (e.g., `/carapace journey ...`, `/carapace show flow ...`, `/carapace show what you built ...`, `/carapace user flow ...`) parse to `action.kind = 'journey'` (preserving an optional `taskId` when named):
1. Treat `journey` as read-only with respect to mutating preflight conflicts (never blocked by an active `NOW` task, interrupted step, or undecided audit).
2. Still check `capabilities.uiAudit` and `capabilities.devServer` unless bypassed (`proceed without capability: ...`): if both `uiAudit` and `devServer` are disabled (e.g. `backend` or `docs-only` profile), return a `capability-disabled` preflight conflict naming the exact config keys so agents do not attempt UI browser captures on non-UI repositories.
3. Preserve all existing `parsePromptAction` and `evaluatePromptConflicts` behavior without regressions. Source: `{ path: "docs/plans/OC-JOURNEY-PLAYBOOK-AND-ROUTING-design.md", anchor: "REQ-JP-2" }`.

### REQ-JP-3 — Wire `SKILL.md`, `help.md`, and opt-in rung-5 hook in `verify.md`
Update Carapace's orchestration docs cleanly without adding a new slash command or breaking `SKILL.md`'s concise line budget (`<= 160` lines):
1. `skills/carapace/SKILL.md`: add `assets/journey/` (`cli.mjs`, `builder.mjs`, `layout.mjs`, `image.mjs`, `viewer/runtime.js`, `viewer/viewer.css`) to the never-read-source invariant; add the plain-English `journey` / `show flow` / `show what you built` trigger and link `references/journey.md`.
2. `skills/carapace/references/help.md`: add one intent-routing row mapping "Show what was built as an interactive user flow" -> `/carapace show flow <scope or ID>` -> `references/journey.md`.
3. `skills/carapace/references/verify.md`: add an explicit **opt-in** note under the verification checklist: never run journey generation by default; run `references/journey.md` during `verify <ID>` **only** when the ticket's approved plan (`## Result criteria` / `## Verification plan`) requests a visual user-flow walkthrough or the user explicitly asks alongside `verify <ID>`, reusing the same rung-5 browser pass so the app is started and walked once. Source: `{ path: "docs/plans/OC-JOURNEY-PLAYBOOK-AND-ROUTING-design.md", anchor: "REQ-JP-3" }`.

### REQ-JP-4 — Cherry-pick 3 missing UI checks into `app-slop-audit/references/ui.md` while keeping `audit` decoupled
Add only the 3 concrete UI checks from `ui-journey-review` that are missing from `skills/app-slop-audit/references/ui.md` without duplicating existing lenses or coupling `app-slop-audit` to journey exports:
1. **Titled scrolling**: content scrolling under a fixed header, long titles, and top/middle/end scroll states (`Frame and navigation`).
2. **Partial-load control feedback**: immediate control feedback while only affected content loads during filter, sort, pagination, or view switching, including delayed requests, rapid changes, empty results, and retry (`States`).
3. **Hovered cursor semantics**: cursor matches the hovered region's primary operation — editing, clicking, or dedicated dragging/panning (`Page structure` / `Frame and navigation`).
Leave `app-slop-audit`'s `check-records.mjs`, `records.mjs`, `report.md`, and `review.html` contract completely unchanged. Source: `{ path: "docs/plans/OC-JOURNEY-PLAYBOOK-AND-ROUTING-design.md", anchor: "REQ-JP-4" }`.

### REQ-JP-5 — Add unit and contract test coverage and pass `scripts/verify.mjs`
Add unit tests in `skills/carapace/assets/status.test.mjs` covering `parsePromptAction` for `journey` / `show flow` / `show what you built` (with and without task IDs), read-only exemption from active-`NOW` conflicts on UI-capable repos, and `capability-disabled` gating on `backend`/`docs-only` repos; add contract tests in `skills/carapace/references.test.mjs` verifying `references/journey.md`, `SKILL.md` (`<= 160` lines and never-read guard), `help.md`, `verify.md` opt-in hook, and the 3 new checks in `app-slop-audit/references/ui.md`. Confirm `node scripts/verify.mjs` exits `0`. Source: `{ path: "docs/plans/OC-JOURNEY-PLAYBOOK-AND-ROUTING-design.md", anchor: "REQ-JP-5" }`.

## Decisions

### D1. Lifecycle placement of interactive user-flow reviews
1. Standalone read-only plain-English trigger (`/carapace show flow ...` / `/carapace journey ...`) plus an opt-in rung-5 hook inside `verify <ID>`, decoupled from `audit` (Recommended): matches Carapace's `challenge`/`unslop` pattern, avoids breaking `app-slop-audit`'s strict `reports/vN/` checker contract or producing two competing HTML viewers on every audit, avoids adding mandatory verify overhead to non-UI tickets, and eliminates double browser capture via reuse-first and opt-in `verify` pass sharing.
2. Run automatically inside every UI `audit` and/or every `verify <ID>`: doubles report output on audits, collides with `check-records.mjs --report`, and adds unnecessary capture cost to tickets that do not need a flow canvas.

### D2. Output directory for generated journey exports
1. Dedicated gitignored `docs/journeys/<slug>/` outside `docs/audit/` and outside `requiredGlobs` (Recommended): mirrors `docs/audit/*/*/reports/` visibility under `docs/` without colliding with `check-records.mjs` (which scans `docs/audit/{ui,non-ui}/`) or `execution-plan-integrity` `requiredGlobs`.
2. Place inside `docs/audit/ui/<app>/reports/vN/`: fails `check-records.mjs --report` layout validation and ties ticket-level flow reviews to whole-app slop audit versions.

### D3. Per-task `REVIEW.md` and per-run viewer self-QA
1. Drop both `REVIEW.md` and the per-run viewer-chrome QA checklist (Recommended): Carapace already tracks plan/proof state in `docs/execution-plan.md`, `docs/plans/`, and `docs/execution-proofs/`, and Carapace tests the viewer/builder itself in `scripts/verify.mjs`; per-run delivery is simply `docs/journeys/<slug>/site/index.html` plus a concise plain-text coverage/limitations reply.
2. Keep `REVIEW.md` and manual drag/Escape/Back testing per run: creates status-doc sprawl and wastes tokens re-testing Carapace's own static viewer on every target repo.

## Assumptions

- Adding `docs/journeys/` to `.gitignore` in target repos will not match `requiredGlobs` (`docs/**/*plan*.md`, `docs/**/*audit*.md`) — Check: verify against default `requiredGlobs` in `skills/execution-plan-integrity/`. [spike-first: no]
- `skills/carapace/SKILL.md` currently sits at 130 lines and has comfortable headroom below 160 lines for the new plain-English trigger and asset-read guard — Check: verify line count in `references.test.mjs`. [spike-first: no]

## Result criteria

- `status.mjs --json --prompt "show what you built for TICKET-1"` returns `action: { kind: "journey", taskId: "TICKET-1" }` with `preflight.hasConflict: false` on a `fullstack`/`frontend` repo even when `NOW` is active, and returns a `capability-disabled` conflict on a `backend` or `docs-only` repo.
- `skills/carapace/SKILL.md` remains `<= 160` lines and routes cleanly to `references/journey.md`.
- `skills/carapace/references/verify.md` documents the strictly opt-in rung-5 journey hook without making it mandatory.
- `skills/app-slop-audit/references/ui.md` includes the 3 cherry-picked checks while `app-slop-audit` checker tests pass unchanged.
- `node scripts/verify.mjs` exits `0`.

## Expected files

- `skills/carapace/references/journey.md` — Concise on-demand interactive user-flow review playbook
- `skills/carapace/assets/prompt.mjs` — Read-only `journey` plain-English action parsing and `uiAudit`/`devServer` capability gating
- `skills/carapace/SKILL.md` — Add `assets/journey/` never-read guard, plain-English trigger, and `references/journey.md` link
- `skills/carapace/references/help.md` — Add interactive user-flow intent row
- `skills/carapace/references/verify.md` — Add opt-in rung-5 visual flow walkthrough hook
- `skills/app-slop-audit/references/ui.md` — Cherry-pick `Titled scrolling`, partial-load control feedback, and hovered cursor semantics
- `skills/carapace/assets/status.test.mjs` — Unit tests for `journey` action parsing, active-`NOW` exemption, and capability gating
- `skills/carapace/references.test.mjs` — Contract tests for `journey.md`, `SKILL.md`, `help.md`, `verify.md`, and `ui.md`

## Verification plan

- `REQ-JP-1`..`REQ-JP-5`: `node --test skills/carapace/assets/status.test.mjs skills/carapace/references.test.mjs` and `node scripts/verify.mjs` exit `0`.

## Risks

- Over-broad regex for `journey` plain-English triggers in `prompt.mjs` could steal unrelated `prompt` or `plan` requests mentioning the word "flow" — Mitigation: anchor trigger patterns to explicit show/map/review flow phrases (`journey`, `show (?:me )?(?:the )?(?:user )?flow`, `show what (?:you|was) built`, `map (?:the )?(?:user )?flow`) and test non-matching prompts in `status.test.mjs`.

## Non-goals

- Adding a standalone slash command beyond `/carapace` or adding a new capability key in `.execution-plan-integrity.json`.
- Modifying `skills/app-slop-audit/assets/checker/` or requiring journey generation during `/carapace audit` or ordinary `/carapace verify <ID>` runs.
- Running live `scripts/install.mjs --replace` against user home directories or committing without authorization.

## Discoveries

None yet.
