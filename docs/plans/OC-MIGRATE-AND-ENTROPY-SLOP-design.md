<!-- execution-role: design -->
# Upgrade `/carapace migrate`, Codebase Entropy Slop Hunting, and `unslop` Routing

Phase: verified
Revision: 1
Approval: maintainer (2026-12-18)
Locked 2026-12-18

This is the authority for `OC-MIGRATE-AND-ENTROPY-AUDIT`. The register alone orders work.
A requirement changes only by a dated amendment here and in `docs/execution-plan.md`.

## Frozen requirements

### REQ-MEA-1 — Upgrade `/carapace migrate` detection and playbook for existing repositories
Extend `detectLifecycleMigration()` in `skills/carapace/assets/core.mjs` (and `emptyLifecycleMigration()`) and `State 1D` in `skills/carapace/references/setup.md` so running `status.mjs --json` or `/carapace migrate` on an older Carapace repository detects and guides remediation for all current-contract drift:
- `missingWorkflow`, `missingDesignRole`, `legacyDesignDocs` (existing checks preserved).
- `hasLegacyAgentsTiers`: `.execution-plan-integrity.json` still contains removed `agents.tiers`.
- `legacyOpenTasks`: `docs/execution-plan.md` register rows still using removed `OPEN` state (to be converted to `QUEUED` in the ordered table or `DEFERRED` with a reactivation trigger).
- `bloatedDoneTasks`: `DONE` rows whose `Work` cell exceeds `DONE_WORK_WORD_LIMIT` (60 words), to be compacted while preserving full detail in `docs/execution-proofs/<ID>.json`.
- `canonicalIssues`: non-canonical structure findings from `checkCanonicalStructure()` (extra H2 bloat headings like `## Working notes` / `## Current branch map` / `## Coordination protocol`, multiple H1s, H3 outside `## Decisions in Force`, machine-local absolute paths, `cwd`/`substep:` scratch).
- `setup.md` removes remaining stale `CLAUDE.md` references (lines 54, 82) and documents the complete `State 1D` migration checklist (including adding `<!-- ordered-queue -->` / `<!-- deferred-backlog -->` dividers). Source: `{ path: "docs/plans/OC-MIGRATE-AND-ENTROPY-SLOP-design.md", anchor: "REQ-MEA-1" }`.

### REQ-MEA-2 — Add explicit codebase entropy slop hunting to `app-slop-audit` (`non-ui.md` and `ui.md`)
Upgrade `skills/app-slop-audit/references/non-ui.md` and `skills/app-slop-audit/references/ui.md` with dedicated, measurable codebase entropy checks covering:
- **Duplicated & diverged code**: copy-pasted helpers, parsers, validators, queries, types, formatters, or UI components across files/apps that drift apart instead of sharing one source of truth.
- **Orphaned & dead code**: unused files, unused functions/classes/types/exports, unreachable branches, zombie feature flags, dead scripts/hooks/manifests/assets, and unused `package.json` dependencies nothing imports.
- **Over-engineered & pass-through slop**: 1-caller wrapper classes/hooks/factories, interfaces with one implementation, multi-file pass-through chains that only forward arguments, and generic frameworks built for a single call site.
- **Broken & stale wiring**: configs, scripts, docs, or tests referencing deleted/renamed files, symbols, or flags. Source: `{ path: "docs/plans/OC-MIGRATE-AND-ENTROPY-SLOP-design.md", anchor: "REQ-MEA-2" }`.

### REQ-MEA-3 — Sync full `unslop` checklist into `technical-writing.md` and wire plain-English `/carapace unslop` routing
- Update `skills/carapace/references/technical-writing.md` section 3 with the complete mechanical `unslop` checklist (matching `app-slop-audit`: trailing `-ing` filler, vague attributions, banned AI vocabulary, copula dodging, `"not just X, but Y"`, forced rule-of-three, em-dash/parenthetical crutches, bold-label restatements, abstract metaphor nouns, chatbot manners/decorative emojis, generic sentences).
- Wire plain-English `/carapace unslop <target>` / `/carapace clean prose <target>` routing in `skills/carapace/assets/prompt.mjs` (`action.kind = 'unslop'`, routed to `references/technical-writing.md` without introducing a separate slash command), `skills/carapace/SKILL.md` (keeping `<= 160` lines), and `skills/carapace/references/help.md`. Source: `{ path: "docs/plans/OC-MIGRATE-AND-ENTROPY-SLOP-design.md", anchor: "REQ-MEA-3" }`.

### REQ-MEA-4 — Unit and contract test coverage plus full repository verification
Add unit tests in `skills/carapace/assets/status.test.mjs` proving `lifecycleMigration` detects `hasLegacyAgentsTiers`, `legacyOpenTasks`, `bloatedDoneTasks`, and `canonicalIssues` on an older-contract temp repo (and clears to `needed: false` once migrated), plus `parsePromptAction` routing for `unslop` / `clean prose`, and contract tests in `skills/carapace/references.test.mjs` covering `REQ-MEA-1`..`REQ-MEA-3`. Confirm `node scripts/verify.mjs` passes with zero regressions. Source: `{ path: "docs/plans/OC-MIGRATE-AND-ENTROPY-SLOP-design.md", anchor: "REQ-MEA-4" }`.

## Decisions

### D1. How `unslop` is invoked
1. Route `/carapace unslop <target>` and `/carapace clean prose <target>` as a plain-English trigger under `/carapace` backed by `references/technical-writing.md` (Recommended): keeps `/carapace` as the sole slash command while giving one-line access to prose cleanup.
2. Add a separate `/unslop` slash command: violates the single-slash-command surface decision (`D-OPENCODE-PSTACK-ADOPTION`).

### D2. Preflight behavior for `/carapace unslop`
1. Allow `/carapace unslop <target>` without blocking on an unrelated `NOW` code ticket (or route cleanly as its own `action.kind = 'unslop'`), while still warning/blocking only if `lifecycleMigration.needed` or `outerGitRoot` applies — wait: prose cleanup edits target files, so keeping `action.kind = 'unslop'` with standard `outerGitRoot` / `lifecycleMigration` safety and no spurious `requirements-not-locked` code-ticket block (Recommended): lets the user clean prose/docs anytime without forcing a ticket lock.
2. Require a locked execution ticket before running `unslop`: adds needless friction for quick doc/copy cleanup.

## Assumptions

- Extending `lifecycleMigration` in `core.mjs` will not break any existing fixture in `status.test.mjs` — Check: run `node --test skills/carapace/assets/status.test.mjs`. [spike-first: no]

## Result criteria

- `status.mjs --json` reports `lifecycleMigration.needed === true` with concrete `hasLegacyAgentsTiers`, `legacyOpenTasks`, `bloatedDoneTasks`, and `canonicalIssues` fields on an old-contract repository, and `needed === false` after migration.
- `skills/carapace/references/setup.md` `State 1D` walks through every one of those upgrades with zero `CLAUDE.md` mentions.
- `skills/app-slop-audit/references/{non-ui,ui}.md` explicitly hunt duplicated/diverged code, orphaned/dead code (files, exports, deps, scripts, assets, flags), over-abstracted pass-through slop, and stale wiring.
- `skills/carapace/references/technical-writing.md`, `SKILL.md`, `help.md`, and `prompt.mjs` sync the full `unslop` list and route `/carapace unslop <target>`.
- `node scripts/verify.mjs` exits `0`.

## Expected files

- `skills/carapace/assets/core.mjs` — Extended `detectLifecycleMigration()`
- `skills/carapace/assets/prompt.mjs` — Updated `lifecycle-migration-needed` message and `unslop` action routing
- `skills/carapace/references/setup.md` — Upgraded `State 1D` migration checklist and removed stale `CLAUDE.md`
- `skills/app-slop-audit/references/non-ui.md` — Codebase entropy section (duplicated, orphaned, dead, over-abstracted, stale wiring)
- `skills/app-slop-audit/references/ui.md` — Frontend duplication, orphaned components/assets/tokens, and wrapper slop checks
- `skills/carapace/references/technical-writing.md` — Full `unslop` checklist synced with `app-slop-audit`
- `skills/carapace/SKILL.md` & `skills/carapace/references/help.md` — Document `/carapace unslop <target>` plain-English trigger
- `skills/carapace/assets/status.test.mjs` & `skills/carapace/references.test.mjs` — Regression and contract tests

## Verification plan

- `REQ-MEA-1`..`REQ-MEA-4`: `node --test skills/carapace/assets/status.test.mjs skills/carapace/references.test.mjs` and `node scripts/verify.mjs` exit `0`.

## Risks

- Adding a new `lifecycleMigration` check could accidentally flag an existing valid fixture — Mitigation: run full `status.test.mjs` and `node scripts/verify.mjs`.

## Non-goals

- Adding standalone slash commands beyond `/carapace`.
- Running live `scripts/install.mjs` or committing without explicit authorization.

## Discoveries

None yet.
