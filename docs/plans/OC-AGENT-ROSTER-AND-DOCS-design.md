<!-- execution-role: design -->
# Consolidate to 4-Subagent Roster (Add Read-Only `carapace-verifier`), Fix Batch Closure & Doc Drift

Phase: verified
Revision: 1
Approval: maintainer (2026-12-19)
Locked 2026-12-19

This is the authority for `OC-AGENT-ROSTER-AND-DOCS`. The register alone orders work.
A requirement changes only by a dated amendment here and in `docs/execution-plan.md`.

## Frozen requirements

### REQ-AR-1 — Replace 5 near-identical worker agents with `carapace-worker` and add read-only `carapace-verifier`
Align `agents/` with actual OpenCode V2 mechanics (`D-MODEL-INHERIT`, no `agents.tiers` effort overrides) as Orchestrator + 4 subagents:
1. Delete the 5 copy-pasted worker definitions (`agents/carapace-fable.md`, `agents/carapace-heavy.md`, `agents/carapace-careful.md`, `agents/carapace-medium.md`, `agents/carapace-light.md`) and add one `agents/carapace-worker.md` authored natively in OpenCode V2 frontmatter (`description`, `mode: subagent`, `permissions` denying `subagent`, no `name:`/`model:`/`tools:`/`effort:`). Keep the scope bar, `D-MODEL-INHERIT`, no-re-delegation, worktree ownership, audit capture, and never-write-closure-proof rules.
2. Add one dedicated read-only `agents/carapace-verifier.md` authored natively in OpenCode V2 frontmatter (`description`, `mode: subagent`, `permissions` denying `edit` and `subagent`, no `name:`/`model:`/`tools:`/`effort:`). It runs in a fresh context for delegated `verify <ID>`, checks every frozen `REQ-*`, `Expected files`/deviations, integration trace, `Result criteria`, comment keep-list, `Discoveries`, and falsification commands against the real `git diff`, and returns `PASS` or `GAPS` with structured closure-proof evidence without editing files or weakening tests.
3. Keep `agents/carapace-advisor.md` (read-only research/context-offload, fan-out feasibility, options/recommendations, copy-ready prompts — no separate `brainstormer` or `planner` subagents) and `agents/carapace-challenger.md` (read-only proof-only `interrogate` + 5-rung `blast-radius`, optional `agents.panel.challengeModels` seat).
4. Update `READ_ONLY_AGENTS` in `scripts/install.mjs` (line 26) to `new Set(['carapace-advisor', 'carapace-challenger', 'carapace-verifier'])` so `edit: deny` and `subagent: deny` are validated mechanically before install. Source: `{ path: "docs/plans/OC-AGENT-ROSTER-AND-DOCS-design.md", anchor: "REQ-AR-1" }`.

### REQ-AR-2 — Wire the 4-subagent roster across docs and verification handoff
Update `skills/carapace/SKILL.md` (keeping `<= 160` lines), `skills/carapace/references/agents.md`, `skills/carapace/references/run.md`, `skills/carapace/references/verify.md`, `skills/carapace/references/audit.md`, and `README.md` in one wave so:
1. Every reference to the 5 legacy worker tiers is replaced with `carapace-worker` (zero dangling tier names in shipped docs/agents).
2. In delegated `verify <ID>` (`gate.inline === false`), `carapace-verifier` performs independent read-only verification and returns `PASS`/`GAPS` plus verified evidence; the **orchestrator** writes `<completionProofs.directory>/<ID>.json`, updates `Phase: verified`, and marks the row `DONE` atomically only on `PASS`. Optional `agents.panel.challengeModels` remains strictly scoped to `carapace-challenger`.
3. Inline mode (`workflow.inline: true`, default) continues spawning zero subagents (`self-verified (inline)`).
4. Clarify that brainstorming and interactive planning stay in the main orchestrator session, offloading heavy repo/history digging to `carapace-advisor` to keep the main context clean. Source: `{ path: "docs/plans/OC-AGENT-ROSTER-AND-DOCS-design.md", anchor: "REQ-AR-2" }`.

### REQ-AR-3 — Resolve batch-member closure-proof contradiction across `run.md` and `execution-plan-integrity`
1. In `skills/carapace/references/run.md` (line 72, uncommitted-tree fallback), remove `<completionProofs.directory>/<STEP>.json` from the executor worker's owned files so it matches lines 95 and 104, `execute.md`, `verify.md`, and `agents/carapace-worker.md`: executor workers never write closure proofs; independent `verify` / coordinator writes `<completionProofs.directory>/<STEP>.json`.
2. In `skills/execution-plan-integrity/SKILL.md` (line 153) and `skills/execution-plan-integrity/references/contract.md` (line 161), reword batch-member closure so it reads that a member's proof is written on its branch/worktree by the agent that did it, *or* by an independent verifier/coordinator when the orchestrator splits `execute` and `verify`. Preserve every batch invariant verified by `skills/execution-plan-integrity/tests/skill.test.mjs`. Source: `{ path: "docs/plans/OC-AGENT-ROSTER-AND-DOCS-design.md", anchor: "REQ-AR-3" }`.

### REQ-AR-4 — Delete duplicated `skills/carapace/references/requirements.md` and fold redirect into `plan.md`
Make `skills/carapace/references/plan.md` the sole ticket-plan template authority:
1. Fold the legacy phrase note (`/carapace lock in the requirements for <ID>` routes to `/carapace plan <ID>`) into `references/plan.md` (already noted in line 7 — verify no unique rule is lost).
2. Delete `skills/carapace/references/requirements.md` and remove its reference from `skills/carapace/SKILL.md` (line 123).
3. Update `skills/carapace/references.test.mjs` (lines 32 and 438–441) in the same wave so no stale assertion expects `requirements.md`. Source: `{ path: "docs/plans/OC-AGENT-ROSTER-AND-DOCS-design.md", anchor: "REQ-AR-4" }`.

### REQ-AR-5 — Replace stale `report.mjs` and incomplete "never read" list with directory/glob rules
In `skills/carapace/SKILL.md` (line 26) and `skills/carapace/references/audit.md` (line 11):
1. Remove the stale `report.mjs` reference (verified absent from `skills/`).
2. Replace the individual `.mjs` filename list with directory/glob rules covering `skills/carapace/assets/**/*.mjs`, `skills/carapace/assets/journey/viewer/*`, `skills/execution-plan-integrity/assets/checker/*.mjs`, and `skills/app-slop-audit/assets/checker/*.mjs` (keeping the rule concise and immune to future module splits). Source: `{ path: "docs/plans/OC-AGENT-ROSTER-AND-DOCS-design.md", anchor: "REQ-AR-5" }`.

### REQ-AR-6 — Clean root config `packageManager` and document `journey.md` capability gate
1. Remove misleading `"packageManager": "pnpm"` from `.execution-plan-integrity.json` (line 17) because this repository is zero-dependency Node with no `package.json` or `pnpm-lock.yaml`; keep `extraRules`, `workflow`, `profile`, and `roles` unchanged.
2. Add one concise sentence to `skills/carapace/references/journey.md` noting that `/carapace show flow` / `/carapace journey` requires `capabilities.uiAudit` or `capabilities.devServer` enabled (otherwise preflight returns `capability-disabled`, matching `prompt.mjs`). Source: `{ path: "docs/plans/OC-AGENT-ROSTER-AND-DOCS-design.md", anchor: "REQ-AR-6" }`.

### REQ-AR-7 — Migrate tests and pass the full verification floor
Update `scripts/install.test.mjs` (4 native OpenCode V2 agents: `carapace-advisor`, `carapace-challenger`, `carapace-verifier`, `carapace-worker`; verify `READ_ONLY_AGENTS` enforces `edit: deny` on all 3 read-only agents and `subagent: deny` on all 4) and `skills/carapace/references.test.mjs` (4-agent roster, `carapace-verifier` read-only handoff, removed `requirements.md`, updated never-read glob rule, `run.md` fallback proof fix, `journey.md` gate). Confirm `node scripts/verify.mjs` exits `0`. Source: `{ path: "docs/plans/OC-AGENT-ROSTER-AND-DOCS-design.md", anchor: "REQ-AR-7" }`.

## Decisions

### D1. Subagent roster (Orchestrator + 4 vs 6 roles vs 7 agents)
1. Orchestrator + 4 subagents (`carapace-advisor`, `carapace-worker`, `carapace-challenger`, `carapace-verifier`) (Recommended): aligns the roster with real OpenCode V2 mechanics (`edit` permission boundary, fresh isolated context, optional multi-model panel seat). Keeps interactive brainstorming and planning in the main session (offloading research to `carapace-advisor`), replaces 5 identical worker files with 1 `carapace-worker`, separates read-only proof-only `carapace-challenger` from read-only checklist `carapace-verifier` so `agents.panel.challengeModels` stays lean and attack-focused.
2. Keep 7 agents (`advisor`, `challenger`, and 5 worker tiers): preserves copy-pasted files (`carapace-heavy.md` and `carapace-medium.md` are byte-for-byte identical except `description:`) with identical model, permissions, and effort under `D-MODEL-INHERIT`.
3. Add `brainstormer` and `planner` as separate background subagents: background subagents cannot interview the maintainer live, creating lossy telephone-game handoffs.

### D2. `carapace-verifier` permissions
1. Strictly read-only (`edit: deny`, `subagent: deny`), returning `PASS`/`GAPS` and proof evidence for the orchestrator to write `<completionProofs.directory>/<ID>.json` (Recommended): physically prevents the verifier from patching code or weakening tests to force a pass.
2. Allow `edit` so `carapace-verifier` writes proof JSON directly: lets a verifier accidentally mutate product code or tests under coarse `edit` permissions.

### D3. Disposition of `skills/carapace/references/requirements.md`
1. Delete `requirements.md` after folding its redirect note into `plan.md` and update `SKILL.md` + `references.test.mjs` in the same wave (Recommended): matches `principles.md` #11 (migrate callers then delete legacy APIs) so one template authority exists.
2. Keep `requirements.md` as a stub redirect: retains an extra file solely to appease a stale test assertion.

## Assumptions

- `agents/carapace-heavy.md` and `agents/carapace-medium.md` differ only in the frontmatter `description:` line — Check: verified via `diff -u` on 2026-12-19. [spike-first: no]
- No test asserts `agents.packageManager === 'pnpm'` on the root `.execution-plan-integrity.json` — Check: verified via `grep` across `status.test.mjs` and `references.test.mjs` on 2026-12-19. [spike-first: no]
- `skills/app-slop-audit/` contains no `report.mjs` file — Check: verified via `find skills/ -name "report.mjs"` on 2026-12-19. [spike-first: no]

## Result criteria

- `agents/` contains exactly 4 files: `carapace-advisor.md`, `carapace-challenger.md`, `carapace-verifier.md`, and `carapace-worker.md`, all passing `validateOpenCodeAgent`.
- Zero references to `carapace-fable`, `carapace-heavy`, `carapace-careful`, `carapace-medium`, `carapace-light`, or `report.mjs` remain in shipped `agents/`, `skills/carapace/SKILL.md`, `skills/carapace/references/`, `README.md`, or `scripts/install.mjs`.
- `skills/carapace/references/requirements.md` does not exist and `references/plan.md` is the sole plan template.
- `run.md` L72 no longer grants executor workers ownership of `<completionProofs.directory>/<STEP>.json`, and `execution-plan-integrity` preserves all batch invariants while allowing independent `verify`.
- `.execution-plan-integrity.json` omits `packageManager`, and `journey.md` documents the `uiAudit`/`devServer` gate.
- `node scripts/verify.mjs` exits `0`.

## Expected files

- `agents/carapace-worker.md` — Consolidated single writer worker agent
- `agents/carapace-verifier.md` — New dedicated read-only independent verifier agent
- `agents/carapace-fable.md` — Deleted (consolidated into `carapace-worker.md`)
- `agents/carapace-heavy.md` — Deleted (consolidated into `carapace-worker.md`)
- `agents/carapace-careful.md` — Deleted (consolidated into `carapace-worker.md`)
- `agents/carapace-medium.md` — Deleted (consolidated into `carapace-worker.md`)
- `agents/carapace-light.md` — Deleted (consolidated into `carapace-worker.md`)
- `scripts/install.mjs` — Add `carapace-verifier` to `READ_ONLY_AGENTS`
- `scripts/install.test.mjs` — Update assertions for 4 native agents and 3 read-only agents
- `skills/carapace/SKILL.md` — 4-agent roster, drop `requirements.md`, directory/glob never-read rule
- `skills/carapace/references/agents.md` — Document 4-agent roster and `carapace-verifier` read-only contract
- `skills/carapace/references/run.md` — 4-agent roster and fix uncommitted-tree fallback proof ownership
- `skills/carapace/references/verify.md` — Wire read-only `carapace-verifier` handoff (orchestrator writes closure proof)
- `skills/carapace/references/audit.md` — Replace legacy worker tier names and stale `report.mjs`
- `skills/carapace/references/plan.md` — Confirm sole plan template and legacy `lock in the requirements` redirect
- `skills/carapace/references/requirements.md` — Deleted (folded into `plan.md`)
- `skills/carapace/references/journey.md` — Document `uiAudit`/`devServer` capability gate
- `skills/carapace/references.test.mjs` — Update tests for 4-agent roster, deleted `requirements.md`, never-read rule, `run.md`, `journey.md`
- `skills/execution-plan-integrity/SKILL.md` — Qualify batch-member closure rule for split execute/verify
- `skills/execution-plan-integrity/references/contract.md` — Qualify batch-member closure rule for split execute/verify
- `.execution-plan-integrity.json` — Remove misleading `"packageManager": "pnpm"`
- `README.md` — Document Orchestrator + 4 subagents

## Verification plan

- `REQ-AR-1`, `REQ-AR-7`: `node --test scripts/install.test.mjs` passes with 4 agents (3 read-only) and rejects `carapace-verifier` missing `edit: deny`.
- `REQ-AR-2`..`REQ-AR-6`, `REQ-AR-7`: `node --test skills/carapace/references.test.mjs skills/execution-plan-integrity/tests/skill.test.mjs` and `node scripts/verify.mjs` exit `0`.
- Supersession: closure proof for `OC-AGENT-ROSTER-AND-DOCS` records `"supersedes"` for any deleted files referenced by earlier `DONE` proofs (such as `OC-NATIVE-CLEANUP` or `PSTACK-CRAFT-AND-HELP`).

## Risks

- Historical `DONE` proofs reference deleted `agents/carapace-{fable,heavy,careful,medium,light}.md` or `references/requirements.md` — Mitigation: include `"supersedes"` in `OC-AGENT-ROSTER-AND-DOCS`'s closure proof when closing, so `check-execution-plan.mjs` validates intentional deletion cleanly.
- Rewording batch-member closure in `execution-plan-integrity` could drop a string asserted by `skills/execution-plan-integrity/tests/skill.test.mjs` — Mitigation: run `node --test skills/execution-plan-integrity/tests/skill.test.mjs` immediately after editing.

## Non-goals

- Creating `brainstormer` or `planner` background subagents.
- Re-introducing per-tier model overrides or `agents.tiers` effort configuration (`D-MODEL-INHERIT` remains absolute).
- Running live `scripts/install.mjs --replace` against user home directories or committing without authorization.
- Modifying gitignored local files (`scripts/claude.mjs`, `artifact/`, `resources/`).

## Discoveries

- **deviation (2026-12-19, recorded)**: Updated `ARTIFACT_SHA256` checksums in `skills/execution-plan-integrity/scripts/artifact.mjs` for the edited `skills/execution-plan-integrity/SKILL.md` and `skills/execution-plan-integrity/references/contract.md` (unlisted in `Expected files`, required by `skills/execution-plan-integrity/tests/skill.test.mjs`), and updated `agents/carapace-advisor.md` line 50 to replace `carapace-heavy`/`carapace-careful` with `carapace-worker`.
