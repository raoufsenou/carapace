<!-- execution-role: design -->
# Upgrade `app-slop-audit` with Pstack Craft, Forensics, and OpenCode Worktrees

Phase: verified
Revision: 1
Approval: maintainer (2026-12-18)
Locked 2026-12-18

This is the authority for `PSTACK-APP-SLOP-AUDIT`. The register alone orders work.
A requirement changes only by a dated amendment here and in `docs/execution-plan.md`.

## Frozen requirements

### REQ-ASA-1 — Upgrade `non-ui.md` with TS/type discipline, comment/suppression audit, enforcement hierarchy, forensics, and proof-only survival
`skills/app-slop-audit/references/non-ui.md` adds concrete audit criteria and proposal discipline for:
1. Type-system & boundary discipline (discriminated unions over optional-field bags, verified branded primitives, `unknown` + single boundary parse instead of leaked `any` / `Record<string, unknown>`, no unverified `as` casts, `never` exhaustiveness, lying type guards).
2. Comment & suppression audit (strict keep-list: legal/license, public API contract, proven external/vendor gotcha, issue/RFC link; audit `eslint-disable`, `@ts-ignore`, `@ts-expect-error`, and `"IMPORTANT / do not remove"` workaround sermons, flagging our-code surprises as reshape findings).
3. Four-level enforcement hierarchy in proposals (`architecture > types > lint/CI check whose error names the fix > behavior test > prose last`).
4. Behavior-vs-implementation test audit (flag mock-heavy tests that pass when user-observable behavior breaks or shatter on harmless refactors).
5. Performance & forensics rigor (`benchmark-checklist` vetting for perf claims; CPU profiles, heap snapshots, and SQLite-queried traces for leaks/idle-CPU spins).
6. Proof-only finding survival & 5-rung blast-radius certainty ladder (runtime/breakage claims proven by running code at rung 4+ rather than static speculation).
Source: `{ path: "docs/plans/pstack-slop-review-design.md", anchor: "REQ-ASA-1" }`.

### REQ-ASA-2 — Upgrade `ui.md` with unslopped UI copy checks, visual parity baselines, and feature-map coverage
`skills/app-slop-audit/references/ui.md` strengthens UI auditing with:
1. Concrete AI-writing/copy tells (vague superlatives, filler taglines, chatbot empty states, decorative emojis, "not just X, but Y") under `What generation leaves behind` / `Words`.
2. Visual parity baseline integrity for `v2+` re-audits and redesign migrations (deterministic image-diff baselines with anti-shortcut clauses: never edit the baseline or harness to make a diff pass).
3. User-POV feature-map coverage (`Sub-features`, `How to get to it`, `Driving it`, `Gotchas`) alongside route-based capture so multi-step journeys hidden behind a single route are audited.
Source: `{ path: "docs/plans/pstack-slop-review-design.md", anchor: "REQ-ASA-2" }`.

### REQ-ASA-3 — Upgrade `fixing.md` with characterization pins, one-wave legacy deletion, `Attack the Premise`, `patch-id`, and `.worktree/` paths
`skills/app-slop-audit/references/fixing.md` adds:
1. Characterization pin (test/snapshot/equivalence check) before structural refactors.
2. Migrate callers and delete legacy APIs in the same wave (no throwaway compatibility shims).
3. `Attack the Premise` after two failed fix attempts sharing one premise, `worker.md` scope-bar discipline (report pre-existing base issues in one line), and `git patch-id` check when a rebased fan-out branch needs re-verification.
4. Align worktree creation path in `One agent per app` from `../<project>-<audit>-apply/<app>` to `.worktree/<audit>-apply-<app>` inside the repo (gitignored).
Source: `{ path: "docs/plans/pstack-slop-review-design.md", anchor: "REQ-ASA-3" }`.

### REQ-ASA-4 — Preserve `app-slop-audit` record schema, checker, and `fanout.mjs` invariants
None of the reference upgrades alter `vN.json`, `vN-verdicts.json`, `fixes/<STEP>.json`, `check-records.mjs`, or `fanout.mjs` contracts; all existing `app-slop-audit` tests remain green alongside new reference tests. Source: `{ path: "docs/plans/pstack-slop-review-design.md", anchor: "REQ-ASA-4" }`.

## Decisions

### D1. Where to place the new audit criteria
1. Integrate directly into `skills/app-slop-audit/references/{non-ui,ui,fixing}.md` (Recommended): `app-slop-audit` is already loaded during `/carapace audit` and `apply`, so agents get the sharper checks automatically with zero extra routing steps.
2. Put audit upgrades only in `skills/carapace/references/audit.md`: splits audit criteria across two skills and misses direct `app-slop-audit` usage.

## Assumptions

- `skills/app-slop-audit/assets/checker/records.test.mjs` and `fanout.test.mjs` do not hardcode the old `../<project>-<audit>-apply/` string — Check: grep `skills/app-slop-audit/` for `-apply` before editing. [spike-first: yes]

## Result criteria

- `skills/app-slop-audit/references/{non-ui,ui,fixing}.md` contain all required upgrades in concise, non-bloated prose matching the skill's existing voice.
- `node --test skills/app-slop-audit/assets/checker/records.test.mjs skills/app-slop-audit/assets/fanout/fanout.test.mjs skills/app-slop-audit/scripts/install.test.mjs` and `skills/carapace/references.test.mjs` all pass.

## Expected files

- `skills/app-slop-audit/references/non-ui.md` — TS/boundary, comment/suppression, 4-level hierarchy, behavior tests, perf/forensics, proof-only blast-radius
- `skills/app-slop-audit/references/ui.md` — Unslopped copy tells, visual parity baseline rules, user-POV feature-map coverage
- `skills/app-slop-audit/references/fixing.md` — Characterization pins, one-wave caller migration, `Attack the Premise`, `patch-id`, `.worktree/` path
- `skills/carapace/references.test.mjs` — Assertions verifying the upgraded `app-slop-audit` references

## Verification plan

- `REQ-ASA-1`: `skills/carapace/references.test.mjs` assertions on `skills/app-slop-audit/references/non-ui.md`.
- `REQ-ASA-2`: `skills/carapace/references.test.mjs` assertions on `skills/app-slop-audit/references/ui.md`.
- `REQ-ASA-3`: `skills/carapace/references.test.mjs` assertions on `skills/app-slop-audit/references/fixing.md` (including `.worktree/`).
- `REQ-ASA-4`: `node scripts/verify.mjs` passes all `app-slop-audit` checker, fanout, and install tests unchanged.

## Risks

- Changing prose in `app-slop-audit` must not weaken its existing zero-browser rule for `non-ui` audits — Mitigation: explicitly preserve the "No browser and no screenshot" capture rule in `non-ui.md`.

## Non-goals

- Changing `vN.json`, `vN-verdicts.json`, `fixes/<STEP>.json`, or `check-records.mjs` JSON schemas.
- Adding a standalone `comment-sicko` subagent.

## Discoveries

None yet.
