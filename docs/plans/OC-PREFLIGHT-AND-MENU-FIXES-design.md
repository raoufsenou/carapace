<!-- execution-role: design -->
# Fix Capability Menu Gating, DONE-Task Guard, Preflight Regexes, and `--check` Exit Code

Phase: verified
Revision: 1
Approval: maintainer (2026-12-19)
Locked 2026-12-19

This is the authority for `OC-PREFLIGHT-AND-MENU-FIXES`. The register alone orders work.
A requirement changes only by a dated amendment here and in `docs/execution-plan.md`.

## Frozen requirements

### REQ-PM-1 — Capability-gate audit menu options across all stages and early returns
Fix the reproduced bug where bare `/carapace audit` menu options bypass `optionCapability()` disabling (observed on a `docs-only` fixture where `uiAudit` and `nonUiAudit` are both `false`):
1. In `skills/carapace/assets/prompt.mjs` (`buildStageAndOptionsCore`), replace bare `command: '/carapace audit'` across all nine menu branches (lines 72, 175, 227, 256, 276, 303, 329, 348, 377) with the scoped command matching the option's label (`/carapace audit screens and UI` when `appProfile?.hasUi`, else `/carapace audit backend, data, and code`).
2. In `skills/carapace/assets/core.mjs`, extract one helper applying `optionCapability()` disabling and recommended-label fallback, and call it on the missing-canonical early return (lines 231–258) as well as the initialized branch (lines 318–332).
3. Keep `optionCapability()` single-purpose without guessing one capability for unscoped `/carapace audit`. Source: `{ path: "docs/plans/OC-PREFLIGHT-AND-MENU-FIXES-design.md", anchor: "REQ-PM-1" }`.

### REQ-PM-2 — Guard explicit lifecycle actions targeting already-`DONE` tickets
Add a deterministic `task-already-done` preflight conflict in `skills/carapace/assets/prompt.mjs` so `status.mjs` enforces `plan.md`'s rule never to reopen a `DONE` ticket:
1. Trigger `task-already-done` only when `action.kind` is one of `'plan'`, `'run'`, `'execute'`, or `'verify'` AND `action.taskId` matches a row in `status.rows` whose `state === 'DONE'`.
2. Return plain-text options recommending `1. Create a new follow-up ticket (/carapace plan) (Recommended)` and `2. Run read-only repository-wide checks (/carapace verify)` — never recommending reopening, planning, or re-executing the closed ticket.
3. Leave natural-language prompts that merely cite a closed ticket ID (`action.kind === 'prompt'`) and bare `/carapace verify` (`action.kind === 'verify-repo'`) unblocked. Source: `{ path: "docs/plans/OC-PREFLIGHT-AND-MENU-FIXES-design.md", anchor: "REQ-PM-2" }`.

### REQ-PM-3 — Anchor overbroad conflict regexes to `action.kind` and deduplicate repeated helpers in `prompt.mjs`
Fix false-positive preflight conflicts in `skills/carapace/assets/prompt.mjs`:
1. Gate `no-undecided-findings` (line 1089) on `action.kind === 'decide'` instead of `/\b(?:decide|verdicts?)\b/i` anywhere in `cleanCommand` (reproduced false positive on `"add UI to decide refund eligibility"`).
2. Exclude `action.kind === 'plan'` from `asksApplyOrNewAudit` (line 1050) so planning prompts containing the word `"fix"` (for example `"plan a step to fix login"`) are not blocked by undecided audit findings; keep mutating and audit actions blocked.
3. Deduplicate the repeated `/carapace` prefix + mode-flag stripping between `parsePromptAction` and `evaluatePromptConflicts`, and deduplicate the repeated `uninitialized-git-subdirectory` (lines 702 and 842) and `lifecycle-migration-needed` (lines 727 and 914) conflict builders into small local helpers inside `prompt.mjs`. Do not split `prompt.mjs` into multiple files. Source: `{ path: "docs/plans/OC-PREFLIGHT-AND-MENU-FIXES-design.md", anchor: "REQ-PM-3" }`.

### REQ-PM-4 — Make `status.mjs --check` fail closed when uninitialized or canonical plan is missing
Fix the reproduced silent exit `0` when running `status.mjs --root <repo> --check` on an uninitialized directory or a repo whose `.execution-plan-integrity.json` points to a missing `canonical` file:
1. In `skills/carapace/assets/core.mjs`, when `check === true` on the `!existsSync(absConfig)` and `!existsSync(absCanonical)` early returns, set `ok: false` and populate `checkFindings` naming the missing config or canonical plan path.
2. In `skills/carapace/assets/status.mjs`, ensure both `--json --check` and text `--check` exit `1` when `ok === false` or `checkFindings.length > 0`.
3. Keep bare `status.mjs` (without `--check`) exiting `0` on uninitialized repos so onboarding continues cleanly. Source: `{ path: "docs/plans/OC-PREFLIGHT-AND-MENU-FIXES-design.md", anchor: "REQ-PM-4" }`.

### REQ-PM-5 — Add falsifying regression tests in `skills/carapace/assets/status.test.mjs`
Add unit and CLI tests covering:
1. `docs-only` and `backend` + `capabilities.nonUiAudit: false` menu options mark the audit option `disabled: true` across stages and missing-canonical early returns.
2. `plan T-1`, `run T-1`, `execute T-1`, and `verify T-1` return `task-already-done` when `T-1` is `DONE`, while `"add a follow-up referencing T-1"` and bare `verify` stay unblocked.
3. `"add UI to decide refund eligibility"` does not trigger `no-undecided-findings`, and `"plan a step to fix login"` is not blocked by `undecided-audit-findings`.
4. `status.mjs --root <empty-dir> --check` and missing-canonical `--check` (text and `--json`) exit `1` with `ok: false` and non-empty `checkFindings`, while bare `status.mjs` exits `0`.
Confirm `node scripts/verify.mjs` exits `0`. Source: `{ path: "docs/plans/OC-PREFLIGHT-AND-MENU-FIXES-design.md", anchor: "REQ-PM-5" }`.

## Decisions

### D1. How to gate bare `/carapace audit` menu options
1. Emit the scoped command matching each option's label (`/carapace audit screens and UI` or `/carapace audit backend, data, and code`) in `buildStageAndOptionsCore` (Recommended): keeps `optionCapability()` simple and accurate for `docs-only`, `frontend`, and `backend`+`nonUiAudit: false` without guessing a single key for unscoped `/carapace audit`.
2. Hardcode `optionCapability('/carapace audit')` to return `'nonUiAudit'` or `'uiAudit'`: wrongly disables valid UI audits on frontend repos or valid backend audits on backend repos.

### D2. Structural refactoring scope in `prompt.mjs`
1. Deduplicate only the prefix/flag stripping and the two repeated conflict builders inline inside `prompt.mjs` (Recommended): fixes real duplication alongside the regex bugs without speculative file-splitting churn.
2. Split `prompt.mjs` (1,425 lines) into separate modules in the same ticket: widens blast radius and diff size without being needed for the bug fixes.

## Assumptions

- No existing test in `status.test.mjs` asserts that `status.mjs --root <empty> --check` exits `0` — Check: grepped `status.test.mjs` for `--check` on 2026-12-19. [spike-first: no]
- The nine bare `command: '/carapace audit'` branches in `prompt.mjs` are at lines 72, 175, 227, 256, 276, 303, 329, 348, and 377 — Check: verified via `grep -n` on 2026-12-19. [spike-first: no]

## Result criteria

- On a `docs-only` repo, the menu's audit option has `disabled: true` and `reason: "capabilities.nonUiAudit is disabled"`.
- On a repo with `DONE` ticket `T-1`, `plan T-1`, `run T-1`, `execute T-1`, and `verify T-1` all report `task-already-done` with no option recommending reopening `T-1`.
- `"add UI to decide refund eligibility"` returns `hasConflict: false` on an `IDLE` repo with no undecided audit findings.
- `status.mjs --root <empty-dir> --check` exits `1` (both text and `--json`), while `status.mjs --root <empty-dir>` exits `0`.
- `node scripts/verify.mjs` exits `0`.

## Expected files

- `skills/carapace/assets/prompt.mjs` — Scoped audit commands, `task-already-done` conflict, `action.kind`-anchored regexes, local helper dedup
- `skills/carapace/assets/core.mjs` — Shared capability-disabling helper on missing-canonical return; `ok: false` + `checkFindings` for `--check` early returns
- `skills/carapace/assets/status.mjs` — Ensure text `--check` exits `1` when `ok === false` or `checkFindings.length > 0`
- `skills/carapace/assets/status.test.mjs` — Regression tests for `REQ-PM-1`..`REQ-PM-4`

## Verification plan

- `REQ-PM-1`..`REQ-PM-5`: `node --test skills/carapace/assets/status.test.mjs` and `node scripts/verify.mjs` exit `0`.
- Falsification: confirm each new test case fails against current `HEAD` behavior before finalizing the fix.

## Risks

- Changing `asksApplyOrNewAudit` to exclude `action.kind === 'plan'` could alter an existing test asserting that planning during undecided findings conflicts — Mitigation: run full `status.test.mjs` immediately and inspect any conflict expectations explicitly before changing assertions.

## Non-goals

- Splitting `prompt.mjs` into multiple modules.
- Changing `optionCapability()` to invent a default scope for unscoped `/carapace audit`.
- Editing agent definitions, references, or running live `scripts/install.mjs --replace`.

## Discoveries

- **deviation (2026-12-19, recorded)**: Updated the stale assertion in `skills/carapace/assets/status.test.mjs` (line 619) that expected the `docs-only` audit menu option to stay enabled, because `REQ-PM-1` replaces bare `/carapace audit` with the scoped command so it is now disabled (`capabilities.nonUiAudit is disabled`). Also corrected the `v1-findings.json` fixture in the `OC-PLAN-UPDATE-WORKFLOW` test to canonical `config.json` + `v1.json` with `stage === 'decide'` and a mutating-prompt control.
- **follow-up (2026-12-19, recorded)**: Unrelated `skills/app-slop-audit/assets/fanout/fanout.test.mjs:226` has a 600ms orphan-wait timing race under high parallel load (passed 14/14 standalone and in the final 357/357 `node scripts/verify.mjs` run).
