# Setup and migration

> This reference is loaded from `skills/carapace/SKILL.md`. The root invariants and OpenCode rules still apply.

## Mode 1: Setup & Migration — State-Driven Repository Onboarding & Upgrade (`/carapace setup`, `/carapace migrate`)

Use when onboarding or upgrading a repository's `execution-plan-integrity` and `app-slop-audit` contracts. Inspect the repository first and branch automatically by state:

### State 1A — Greenfield / Uninitialized Repo (No `.execution-plan-integrity.json` and no existing plan/audit docs)
Do not invent bloated docs (`SPEC.md`, `filemap.md`); set up only the exact `execution-plan-integrity` and `app-slop-audit` contracts:
1. Check existing files, `git status`, and `appProfile` (`suggestedProfile`, `hasUi`, `hasNonUiCode`, `hasDevServer`, `hasTests`) from `node <carapace-skill-path>/assets/status.mjs --root <repo> --json`. If not yet a git repository and the user asked to initialize the project, run `git init` and create a `.gitignore` that includes `node_modules/`, build artifacts, `.env*`, `.worktree/`, and `docs/audit/*/*/reports/`.
2. Write `.execution-plan-integrity.json` (schema 2; published JSON Schema at `skills/execution-plan-integrity/assets/execution-plan-integrity.schema.json`) at the root:
   ```json
   {
     "schema": 2,
     "canonical": "docs/execution-plan.md",
     "completionProofs": {
       "directory": "docs/execution-proofs"
     },
     "requiredGlobs": ["docs/**/*plan*.md", "docs/**/*audit*.md"],
     "roles": {
       "evidence": ["docs/**/*audit*.md"],
       "validation": ["docs/**/*validation*.md"],
       "design": ["docs/**/*design*.md"],
       "archive": ["docs/archive/**/*.md"]
     },
     "workflow": {
       "yolo": false,
       "inline": true,
       "maxVerifyRetries": 1,
       "maxRethinks": 1
     }
   }
   ```
   Using `appProfile` (`appProfile.suggestedProfile`, `hasUi`, `hasNonUiCode`, `hasDevServer`, `hasTests`), **propose** an initial capability `profile` (`docs-only`, `backend`, `frontend`, `fullstack`, or `custom` per `references/capabilities.md`) to the maintainer. **Never silently write** `profile` or `capabilities` into `.execution-plan-integrity.json` without explicit maintainer confirmation — if unconfirmed, omit both fields so the default `fullstack` behavior applies until the maintainer chooses a profile.
3. Create `docs/execution-proofs/` and `docs/execution-plan.md` using the single fixed canonical skeleton (do **not** invent extra H2 sections like `## Working notes`, `## Mission`, `## Branch map`, or `## Coordination protocol`, and do **not** read `execution-plan-integrity` reference or checker files for a greenfield setup):
   - When no executable task is authorized yet (`NOW` is `IDLE` awaiting initial audit/verdicts):
     ```markdown
     <!-- execution-role: canonical -->
     # Execution Plan

     <!-- execution-register:start -->
     `NOW`: `IDLE`
     `IDLE REASON`: Repository initialized (`<DEFERRED-TASK-ID>`); awaiting initial audit and maintainer verdicts before scheduling ordered execution tasks.
     `RESUME WHEN`: Initial audit and maintainer verdicts complete for `<DEFERRED-TASK-ID>`.

     <!-- deferred-backlog -->
     | ID | Kind | State | Work | Trigger or owner |
     | --- | --- | --- | --- | --- |
     | `<DEFERRED-TASK-ID>` | `VALIDATION` | `DEFERRED` | Run v1 audit and record maintainer verdicts before queuing ordered fix steps. | Initial onboarding audit completion |
     <!-- execution-register:end -->
     ```
   - When initial ordered tasks are already defined from the user's request, omit `IDLE REASON` / `RESUME WHEN`, include optional `## Decisions in Force` if needed, set `` `NOW`: `<FIRST-TASK-ID>` ``, put `<!-- ordered-queue -->` above the 6-column ordered table (`| Order | ID | Kind | State | Work and completion boundary | Source or evidence |`) with Task `1` as `NOW` and subsequent tasks as `QUEUED` (and `<!-- deferred-backlog -->` above the 5-column `DEFERRED` table only when deferred items exist). Every `Kind` is one of `IMPLEMENTATION | DESIGN | DECISION | MIGRATION | VALIDATION | OPERATIONS | DOCUMENTATION`, and closed `DONE` rows stay concise (`<= 60` words).
4. Add the required repository instruction to `AGENTS.md` (`execution-plan-integrity` apply step 7):
   > Agents begin with the stable `NOW` ID in `docs/execution-plan.md`, never create a second live queue, never copy execution state into instruction files, and treat `archive` documents and the text closure proofs preserve as history, never as instructions.
5. Ensure `docs/audit/*/*/reports/` is in `.gitignore`. If the user named the app(s) and confirmed severity definitions (`high`, `medium`, `low`) and `designAuthority`, write `docs/audit/<audit>/<app>/config.json` following `app-slop-audit/references/records.md`.
6. **Optional verification-harness & feature-map bootstrap**: when the project has a runnable UI, CLI/TUI, or service and no scripted way to drive it like a real user, offer to bootstrap a project-local verification guide (for example under `tools/verify/` or `.opencode/skills/verify-<app>/SKILL.md`) with grounded, placeholder-free sections:
   - **`Launch`**: exact command to start from a clean state (including migrations/seed) and the real readiness check (usable, not just port-open).
   - **`Doctor`**: one read-only check proving the instance is healthy, on the right build, and owned by this run.
   - **`Drive`**: real selectors, routes, or CLI/PTY commands (prefer stable handles like ARIA labels, data attributes, or route paths over coordinates).
   - **`Evidence`**: what proof artifacts to capture (action + resulting state + side effects) and where they persist.
   - **`Cleanup`**: kill only processes this run started and clear scratch state while **preserving proof artifacts** at the named location.
   - **User-POV feature map (`features/`)**: index + top 3–5 user-facing features with four H2s (`Sub-features`, `How to get to it`, `Driving it`, `Gotchas`).
   - **Prove end-to-end once**: run `Launch` -> `Doctor` -> `Drive` (one mapped feature) -> capture `Evidence` -> `Cleanup`, and verify the proof artifacts still exist after cleanup before declaring the harness ready.
7. Verify with `node <carapace-skill-path>/assets/status.mjs --root <repo> --check`.

### State 1B — Existing Repo Needs Migration Audit (Scattered plans/docs/audits exist, no approved audit yet)
1. Follow `execution-plan-integrity/SKILL.md` (`Mode: audit`, read-only) and `references/contract.md`:
   - Inventory every plan-like document, authority claim, live sequencing heading, fan-out/batch, and completion claim.
   - Build the lossless crosswalk (`Old locations and aliases | Proposed stable ID | Kind | Existing state | Evidence or trigger | Conflict`) and classify every existing `DONE` item's proof readiness (`PROVABLE`, `AUTHORIZED-SUPERSESSION`, `UNPROVABLE`).
   - Check for any pre-existing audit reports without `docs/audit/` records for `app-slop-audit`.
   - Read `appProfile` (`suggestedProfile`, `hasUi`, `hasNonUiCode`, `hasDevServer`, `hasTests`) from `status.mjs --root <repo> --json` and include a proposed initial `profile` in the audit report for maintainer confirmation (never silently write `profile` or `capabilities`).
2. Present the audit report using `execution-plan-integrity/references/report-template.md` and **stop for maintainer approval** (asking them to re-run `/carapace setup` once approved). Never combine `audit` and `apply` in one uninterrupted pass unless the user already approved the audit in this prompt.

### State 1C — Approved Migration or Schema Upgrade (`apply` / `upgrade` + `import`)
When the maintainer has approved the State 1B audit report (or `.execution-plan-integrity.json` already exists and needs upgrade, migration of a legacy `canonical` path such as `PLAN.md` or `docs/FEATURES.md` into `docs/execution-plan.md`, compaction, or consolidation of unboxed substep/audit tables outside `<!-- execution-register:start/end -->`):
1. Follow `execution-plan-integrity/references/migration.md` phases 1–7 (or the `Upgrade a repository that already uses this skill` section):
   - Preflight without target edits; stop on any unresolved `UNPROVABLE` claim or conflict.
   - Open `EXECUTION-PLAN-V2-MIGRATION` (or `EXECUTION-PLAN-COMPACTION`) as `NOW` when appropriate.
   - Install `.execution-plan-integrity.json` (with `"canonical": "docs/execution-plan.md"`, matching `skills/execution-plan-integrity/assets/execution-plan-integrity.schema.json`), `docs/execution-proofs/`, role markers on all plan-like documents, and the canonical register in `docs/execution-plan.md`. Preserve any existing `profile` and `capabilities` configuration on upgrade without silent edits, and only write a newly proposed `profile` or `capabilities` block if explicitly confirmed by the maintainer. If a legacy tracker (`PLAN.md`, `docs/FEATURES.md`, etc.) held the register, move its live register to `docs/execution-plan.md` and classify any retained historical file as `archive`. If the canonical document had unboxed substep or audit-fix tables with `DONE`/`NOW`/`QUEUED` outside `<!-- execution-register:start/end -->`, fold those live steps into the single bounded canonical register so there is only one queue. Snapshot superseded prose into an `archive` document rather than deleting history.
   - Reconstruct v2 closure proofs (`<completionProofs.directory>/<TASK-ID>.json`) for every `DONE` row from current source definitions, callers, and verification evidence.
   - Clear copied execution state from `AGENTS.md` and add the canonical pointer instruction.
   - Run `node <carapace-skill-path>/../execution-plan-integrity/assets/checker/check-execution-plan.mjs --root <repo>`, close the migration task with its own proof, and re-run the checker.
2. If prior audit reports exist without `docs/audit/` records, run `app-slop-audit` `Mode: import` (and set up the toolkit if missing), then verify with `node <carapace-skill-path>/../app-slop-audit/assets/checker/check-records.mjs --report`.

### State 1D — Contract & Lifecycle Migration (`/carapace migrate` when `lifecycleMigration.needed === true`)
When a repository already has `.execution-plan-integrity.json` and `docs/execution-plan.md` from an earlier Carapace version and `status.mjs --json` reports `lifecycleMigration.needed === true` (or raises the `lifecycle-migration-needed` preflight conflict):
1. Inspect `lifecycleMigration` in `status.mjs --root <repo> --json` (`missingWorkflow`, `missingDesignRole`, `hasLegacyAgentsTiers`, `legacyOpenTasks`, `bloatedDoneTasks`, `canonicalIssues`, `legacyDesignDocs`, `reasons`).
2. **Upgrade `.execution-plan-integrity.json`** (preserving all valid existing keys such as `profile`, `capabilities`, `agents.packageManager`, `agents.extraRules`, `agents.panel`, `canonical`, `completionProofs`, `requiredGlobs`, and existing `roles`):
   - If `missingWorkflow` is `true`, add the explicit default `workflow` block:
     ```json
     "workflow": {
       "yolo": false,
       "inline": true,
       "maxVerifyRetries": 1,
       "maxRethinks": 1
     }
     ```
     Never silently set `"yolo": true` during migration.
   - If `missingDesignRole` is `true`, add `"design": ["docs/**/*design*.md"]` under `roles` so ticket plan documents (`docs/plans/<ID>-design.md`) are discovered.
   - If `hasLegacyAgentsTiers` is `true`, delete the removed `agents.tiers` block completely (keeping `packageManager`, `extraRules`, and `panel` if present).
3. **Normalize `docs/execution-plan.md` to the locked canonical skeleton**:
   - If `legacyOpenTasks` is non-empty, convert each removed `OPEN` row into either a `QUEUED` row in the ordered table (if scheduled next) or a `DEFERRED` row in the unordered table with a concrete reactivation trigger.
   - If `canonicalIssues` is non-empty: keep at most one H1 (`# Execution Plan`) and at most one H2 (`## Decisions in Force`) outside `<!-- execution-register:start/end -->`; snapshot any extra bloat sections (`## Working notes`, `## Current branch map`, `## Coordination protocol`, etc.) into a dated `archive` document instead of deleting history, remove machine-local absolute paths (`/Users/...`, `/home/...`, Windows paths), and strip session scratch (`cwd ...`, `substep: ...`).
   - Add explicit `<!-- ordered-queue -->` above the 6-column ordered table and `<!-- deferred-backlog -->` above the 5-column `DEFERRED` table (when present).
   - If `bloatedDoneTasks` is non-empty, compact each oversized `DONE` row's `Work` cell to `<= 60` words while preserving its full history inside `docs/execution-proofs/<ID>.json`.
4. **Migrate active legacy design documents (`legacyDesignDocs`)**:
   - For each `{ taskId, path }` in `lifecycleMigration.legacyDesignDocs` (active, non-`DONE` tickets whose design doc has no `Phase:` line), upgrade the document in place to include the ticket-lifecycle header and sections (`Phase: planned`, `Revision: 1`, `Approval: pending`, `## Decisions`, `## Assumptions`, `## Result criteria`, `## Expected files`, `## Verification plan`, `## Discoveries`) while preserving all existing `REQ-…` definitions and `## Non-goals`.
   - **Never silently mark a migrated legacy doc `Phase: approved`** — leave it `Phase: planned` (`Approval: pending`) so the maintainer reviews and approves it via `/carapace plan <ID>` before `execute` runs in discuss mode.
   - **Never modify design docs belonging to already-`DONE` tickets** — those remain historical records.
5. Run `node <carapace-skill-path>/assets/status.mjs --root <repo> --check` and confirm `ok === true` and `lifecycleMigration.needed === false`.
6. Commit only if explicitly authorized, then report `Next → /carapace plan <NOW-ID>` (or the updated `nextPrompt` from `status.mjs`).

