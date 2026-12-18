<!-- execution-role: design -->
# Canonical Execution-Plan Grammar Lock and Dead Config/Flag Deletion

Phase: verified
Revision: 1
Approval: maintainer (2026-12-18)
Locked 2026-12-18

This is the authority for `OC-PLAN-GRAMMAR-LOCK`. The register alone orders work.
A requirement changes only by a dated amendment here and in `docs/execution-plan.md`.

## Frozen requirements

### REQ-PGL-1 — Remove `OPEN` from the closed execution-plan state vocabulary
Remove `OPEN` completely from `execution-plan-integrity` and `carapace` (`execution-register.mjs`, `contract.md`, `SKILL.md`, `migration.md`, `completion-proof.md`, `validate.mjs`, `AGENTS.md`, `README.md`, `skills/carapace/SKILL.md`, `references/setup.md`, `references/plan.md`, `assets/prompt.mjs`, `agents/carapace-advisor.md`, and tests). The closed state set is strictly `DONE`, `NOW`, `QUEUED` (ordered table) and `DEFERRED` (unordered table with an explicit reactivation trigger). Any row using `OPEN` fails `check-execution-plan.mjs` with an invalid state error. Source: `{ path: "docs/plans/OC-PLAN-GRAMMAR-LOCK-design.md", anchor: "REQ-PGL-1" }`.

### REQ-PGL-2 — Enforce one fixed canonical `docs/execution-plan.md` skeleton, compact `DONE` rows, and table-boundary comments
`check-execution-plan.mjs` and `execution-register.mjs` enforce a uniform structure on `docs/execution-plan.md` across every repository:
- Outside `<!-- execution-register:start/end -->`: exactly one H1 heading and at most one H2 heading, which must be `## Decisions in Force` (case-insensitive). Any extra H2 bloat section (such as `## Working notes`, `## Current branch map...`, `## Coordination protocol`, `## Mission`, `## Context`, `## Authority`, `## Non-goals`) fails the checker.
- Anywhere in `docs/execution-plan.md`: machine-local absolute paths (`/Users/...`, `/home/...`, Windows drive paths) and session-scratch markers (`cwd ...`, `substep: ...`) fail the checker.
- Inside `<!-- execution-register:start/end -->`: allow explicit divider comments `<!-- ordered-queue -->` and `<!-- deferred-backlog -->` separating the 6-column ordered table (`DONE`/`NOW`/`QUEUED`) from the 5-column unordered table (`DEFERRED`).
- Every `DONE` row's `Work` cell must stay concise (`<= 60` whitespace-separated words, `DONE_WORK_WORD_LIMIT = 60`), since the full original row is preserved verbatim in `docs/execution-proofs/<ID>.json`'s `closedRow`.
- Document this single identical canonical `docs/execution-plan.md` skeleton across `setup.md`, `plan.md`, `requirements.md`, and `contract.md`, and adopt `<!-- ordered-queue -->` in Carapace's own `docs/execution-plan.md`. Source: `{ path: "docs/plans/OC-PLAN-GRAMMAR-LOCK-design.md", anchor: "REQ-PGL-2" }`.

### REQ-PGL-3 — Delete dead `agents.tiers` (`effort`) config surface and `--no-yolo` alias in one wave
Delete `agents.tiers` / `effort` (ignored by OpenCode) and the `--no-yolo` CLI/prompt alias completely in one wave across `execution-plan-integrity.schema.json`, `check-execution-plan.mjs`, `skills/carapace/assets/config.mjs`, `skills/carapace/assets/prompt.mjs`, `.execution-plan-integrity.json`, `skills/carapace/references/agents.md`, `README.md`, and all tests. The `agents` config block strictly accepts only `packageManager`, `extraRules`, and `panel` (`challengeModels`), rejecting `tiers` as an unknown key. Yolo mode flags are strictly `--yolo` and `--discuss`. Source: `{ path: "docs/plans/OC-PLAN-GRAMMAR-LOCK-design.md", anchor: "REQ-PGL-3" }`.

### REQ-PGL-4 — Synchronize `artifact.mjs` checksums, mutation tests, and full repository verification
Update `ARTIFACT_SHA256` in `skills/execution-plan-integrity/scripts/artifact.mjs` and expand `execution-register.test.mjs`, `config.test.mjs`, `skill.test.mjs`, `status.test.mjs`, and `references.test.mjs` so `node scripts/verify.mjs` passes with zero regressions while keeping standalone sub-skill installers and `openai.yaml` files untouched. Source: `{ path: "docs/plans/OC-PLAN-GRAMMAR-LOCK-design.md", anchor: "REQ-PGL-4" }`.

## Decisions

### D1. Handling the `OPEN` state in `execution-plan-integrity`
1. Delete `OPEN` completely from the closed state grammar so only `DONE`, `NOW`, `QUEUED`, and `DEFERRED` exist (Recommended): eliminates model slop where LLMs invent unscheduled `OPEN` items instead of sequencing ordered work or recording a concrete `DEFERRED` trigger.
2. Retain `OPEN` in the parser as a legacy state: leaves the exact ambiguity that causes models to emit `OPEN` rows.

### D2. Enforcing canonical `docs/execution-plan.md` structure outside the register
1. Enforce a strict heading skeleton (one H1, at most one H2 `## Decisions in Force`), ban local paths/session scratch, and cap `DONE` row `Work` cells at 60 words in `check-execution-plan.mjs` / `execution-register.mjs` (Recommended): makes `docs/execution-plan.md` uniform across repos and models mechanically rather than hoping prose instructions hold.
2. Document guidelines in prose only: fails reliably across models and projects.

### D3. Deleting ignored `agents.tiers` (`effort`) and `--no-yolo` alias
1. Delete both completely from schema, checker, `config.mjs`, `prompt.mjs`, `.execution-plan-integrity.json`, docs, and tests in one wave (Recommended): removes dead OpenCode no-ops and undocumented aliases cleanly.
2. Keep them validated as unused fields: retains dead config surface that OpenCode never reads.

## Assumptions

- All 23 existing `DONE` rows in Carapace's `docs/execution-plan.md` are `<= 54` words (`<= 60` limit), and Carapace's `docs/execution-plan.md` has only `# Execution Plan` and `## Decisions in Force` outside the register — Check: measured programmatically (`max = 54` words) and verified with `check-execution-plan.mjs --root .`. [spike-first: no]
- Updating `execution-plan-integrity` docs and checker requires updating `validate.mjs` assertions and `ARTIFACT_SHA256` in `artifact.mjs` — Check: run `node skills/execution-plan-integrity/scripts/validate.mjs`. [spike-first: no]

## Result criteria

- `check-execution-plan.mjs` rejects any `OPEN` row, any extra H2 section outside `## Decisions in Force` (e.g. `## Working notes`, `## Coordination protocol`, `## Current branch map`), any `/Users/...` or `substep:` scratch text, and any `DONE` row exceeding 60 words.
- `<!-- ordered-queue -->` and `<!-- deferred-backlog -->` comments are accepted inside `<!-- execution-register:start/end -->` and documented in one canonical template.
- `agents.tiers` is rejected by JSON Schema and `check-execution-plan.mjs`; `--no-yolo` is rejected by `status.mjs` CLI and ignored by `parseYoloFlag`.
- `node scripts/verify.mjs` exits `0` with all suites, skill validation, and execution-plan check passing.

## Expected files

- `skills/execution-plan-integrity/assets/checker/execution-register.mjs` — Remove `OPEN`, allow table-divider comments, enforce `DONE_WORK_WORD_LIMIT`
- `skills/execution-plan-integrity/assets/checker/check-execution-plan.mjs` — Enforce canonical heading skeleton, ban local paths/session scratch, delete `AGENT_TIERS` / `effort`
- `skills/execution-plan-integrity/assets/execution-plan-integrity.schema.json` — Delete `agents.tiers`, `agentEffort`, `agentTierConfig`
- `skills/execution-plan-integrity/assets/checker/execution-register.test.mjs` — Update `OPEN` -> `DEFERRED`, add tests for `OPEN` rejection, canonical skeleton, local paths, `DONE` word cap, divider comments
- `skills/execution-plan-integrity/references/{contract,migration,completion-proof}.md`, `skills/execution-plan-integrity/{SKILL,README,AGENTS}.md` — Remove `OPEN`, document strict canonical skeleton and divider comments
- `skills/execution-plan-integrity/scripts/{validate,artifact}.mjs` — Update validation assertions and `ARTIFACT_SHA256`
- `skills/execution-plan-integrity/tests/config.test.mjs` — Assert `agents.tiers` is rejected by schema and checker
- `skills/carapace/assets/{config,prompt,status.test}.mjs` — Remove `tiers`/`effort` and `--no-yolo`; update `OPEN` copy
- `skills/carapace/{SKILL.md,references.test.mjs}`, `skills/carapace/references/{setup,plan,requirements,agents}.md`, `agents/carapace-advisor.md`, `README.md` — Align single canonical skeleton, remove `OPEN`, remove `tiers`/`effort`
- `.execution-plan-integrity.json` — Remove dead `agents.tiers` block
- `docs/execution-plan.md` — Add `<!-- ordered-queue -->` marker

## Verification plan

- `REQ-PGL-1`: `node --test skills/execution-plan-integrity/assets/checker/execution-register.test.mjs` proving `OPEN` is rejected as an invalid state and `IDLE` requires `DEFERRED` rows.
- `REQ-PGL-2`: `node --test skills/execution-plan-integrity/assets/checker/execution-register.test.mjs` proving extra H2s, `/Users/...` paths, `substep:` scratch, and >60-word `DONE` rows fail while `<!-- ordered-queue -->` / `<!-- deferred-backlog -->` pass.
- `REQ-PGL-3`: `node --test skills/execution-plan-integrity/tests/config.test.mjs skills/carapace/assets/status.test.mjs` proving `agents.tiers` is rejected and `--no-yolo` is gone.
- `REQ-PGL-4`: `node skills/execution-plan-integrity/scripts/validate.mjs` and `node scripts/verify.mjs` exit `0`.

## Risks

- Existing external repos (like `dz-monorepo-experiment`) with `## Working notes` or long `DONE` rows will fail the upgraded checker until cleaned up — Mitigation: that is the intended enforcement goal; error messages name the exact offending section/row so cleanup is mechanical.

## Non-goals

- Removing standalone `skills/execution-plan-integrity/scripts/install.mjs` or `agents/openai.yaml` (deferred by maintainer decision).
- Running live `scripts/install.mjs` or committing without authorization.

## Discoveries

None yet.
