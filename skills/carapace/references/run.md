# Run and batch execution

> This reference is loaded from `skills/carapace/SKILL.md`. The root invariants and harness rules still apply.

## Mode 3: Run — Chained Ticket Lifecycle (`/carapace run <ID>`)

`/carapace run <ID>` is the chained shorthand for the three-phase ticket lifecycle:

```text
plan <ID>  ──(approval)──►  execute <ID>  ──►  verify <ID>  ──►  DONE
```

- **Discuss mode (`gate.yolo === false`, default or `--discuss`)**: runs `plan <ID>` (`references/plan.md`) and **stops after the plan** to discuss decisions with the maintainer in plain text when the plan is not yet approved. Once approved, `run <ID>` (or `execute <ID>` followed by `verify <ID>`) runs `execute` -> `verify`.
- **Yolo mode (`gate.yolo === true`, via `--yolo` or `workflow.yolo: true`)**: auto-approves the plan with no exception and chains `plan <ID>` -> `execute <ID>` -> `verify <ID>` in one invocation, respecting `workflow.maxVerifyRetries` (default `1`) for verify gaps and `workflow.maxRethinks` (default `1`) for `rethink` discoveries.
- **Inline vs. delegated**: inline execution (`gate.inline === true`) is the default (`--delegate` or `workflow.inline: false` opts into `carapace-*` subagents; `--inline` forces inline). Every phase gate, discovery rule, closure proof, checker, and verification gate applies identically in both modes.

Use when the repository is already set up with `.execution-plan-integrity.json` (and optionally `docs/audit/`) and the user invokes `run <ID>`, a bare task ID, or a maintainer-directed parallel fan-out batch (`/carapace run <ID1> <ID2> … in parallel` is a form of this command, not a separate one).

### 1. Preflight and State Check

1. Read `AGENTS.md`, `.execution-plan-integrity.json`, and the output of `node <carapace-skill-path>/assets/status.mjs --root <repo> --json --prompt "<$ARGUMENTS>" [--yolo] [--discuss] [--inline] [--delegate]`. `gate.inline === true` (the default) selects the inline variants below; `--delegate` (or `workflow.inline: false`) selects delegated execution. Mode flags are not task text and never relax any conflict, phase gate, or proof requirement.
2. Check `interruptedSteps`, `ticketPlan`, and `gitState`:
   - If a prior step's work, fix record, and closure proof (`<completionProofs.directory>/<TASK-ID>.json`) are already on disk or partially closed, verify the proof and gates against current files first and finish closing that step atomically before moving on.
   - If the maintainer directed forming a `Batch:` in the same pass as closing the prior step, transition the pointer directly from the closed step to the new `Batch:` row in that pass.
3. **Requirements brief & plan phase**: read `requirements` and `ticketPlan` from the same JSON and show a short brief (task ID, current phase/revision, REQ ids and statements, source and lock date, non-goals).
   - If `requirements.status` is not `LOCKED` (including `MISSING`, `AMBIGUOUS`, or a `LEGACY` design doc without a `Phase:` line): in discuss mode (`gate.yolo === false`), stop on `requirements-not-locked` and route to `references/plan.md`; in yolo mode (`gate.yolo === true`), `plan <ID>` auto-approves the plan with no exception and continues into `execute <ID>` -> `verify <ID>`.
   - For an `app-slop-audit` fix step whose findings are already `accepted` in `vN-verdicts.json`, generate the plan automatically from the accepted verdict and its `doneWhen` (`Phase: approved`, `Approval: verdict (YYYY-MM-DD)`) and proceed to `execute` -> `verify` (never skip `verify`).

### 2. Design Authority (Orchestrator Only)

- Design decisions belong to the orchestrator and the repository's configured design authority (e.g., `standards.designAuthority` in `docs/audit/<audit>/<app>/config.json` or the `design`-role document in `.execution-plan-integrity.json`).
- Workers never invent UI or contradict a settled principle in `vN-verdicts.json`.
- If an accepted `app-slop-audit` design finding settles a new principle, update the design authority first (or as the first step before app steps) as `app-slop-audit` requires.
- Only when the user explicitly asks to delegate a targeted design feature may it be assigned to `carapace-worker` with strict bounds.

### 3. Subagent Roles (Orchestrator + 4 Subagents)

**Inline exception**: when `gate.inline === true`, skip this entire section. Spawn no subagent; the orchestrator applies the rules itself, writes its own closure proof, and reports `no subagents spawned (inline)`. All conflict checks, requirements briefs, proofs, checkers, and verification gates remain mandatory.

**Model inheritance (`D-MODEL-INHERIT`) & subagent rules — non-negotiable**:
- Every standard `carapace-*` spawn **omits `model`** so subagents inherit the parent session model (see the Harness Spawning table in `references/agents.md`). Never pass a model override for `carapace-advisor`, `carapace-worker`, `carapace-verifier`, or `carapace-challenger` (when `agents.panel.enabled === false` or outside OpenCode).
- Interactive brainstorming and planning stay in the main orchestrator session; offload heavy repo/history digging to `carapace-advisor` to keep the main context clean.
- Inject `agents.packageManager` (when set) and `agents.extraRules` (when non-empty) from `status.mjs --json` into every delegated worker brief (see `references/agents.md`).
- Only the orchestrator spawns `carapace-*` subagents. Installed harness permissions/tool blocks deny re-delegation on all 4 agents (and deny edits on read-only `carapace-advisor`, `carapace-verifier`, and `carapace-challenger`, keeping shell verification commands callable).
- Spawn with the plain `carapace-*` agent ID, task `title` / description, and complete `prompt`; wait for completion notifications without polling where the harness runs subagents asynchronously, then review and close.
- **Fresh subagents by default**: on retries, fix rounds, or re-verification, spawn a fresh `carapace-*` subagent with the original brief, later directives, and prior findings instead of resuming stale context.
- Match the subagent **role** to the task:

| Role | Agent | Use for |
|------|-------|---------|
| Advisor | `carapace-advisor` | Read-only research/context-offload, fan-out feasibility analysis (`FAN-OUT READY` / `HYBRID` / `SEQUENTIAL ONLY` / `BATCH RESUME`), options/recommendations, and copy-ready prompts |
| Worker | `carapace-worker` | Scoped implementation, refactors, per-app audit capture, and assigned worktree batch execution (`execute` only — never writes closure proofs) |
| Verifier | `carapace-verifier` | Read-only independent `verify <ID>` in a fresh context (`edit: deny`, `subagent: deny`), returning `PASS`/`GAPS` and structured closure-proof evidence for the orchestrator to write |
| Challenger | `carapace-challenger` | Read-only proof-only adversarial challenge (`interrogate` + 5-rung `blast-radius`, optionally fanned across `agents.panel.challengeModels` during `--delegate` `verify`) |

### 4A. Single-Task Execution (`NOW` is a single task row)

Follow the three phase references in order:
1. **Plan (`references/plan.md`)**: if no approved plan exists (`ticketPlan.phase` is missing or `planned`), draft the plan with options, one `(Recommended)` + reason per decision, `Assumptions`, `Result criteria`, `Expected files`, `Verification plan`, and `Discoveries`. In discuss mode (`gate.yolo === false`), stop for plain-text maintainer discussion and approval. In yolo mode (`gate.yolo === true`), auto-approve with no exception.
2. **Execute (`references/execute.md`)**: once `Phase: approved`, test any `spike-first: yes` assumptions, implement against the plan (inline by default, or delegated via `--delegate` / `workflow.inline: false`), record any deviations or discoveries in `## Discoveries`, and set `Phase: executed`. Never write the closure proof or mark the row `DONE` during `execute`.
3. **Verify & Close (`references/verify.md`)**: verify every planned requirement, file, falsification check, `Result criteria`, and `Discoveries` entry (using read-only `carapace-verifier` in a fresh context when delegated, or building the checklist strictly from the plan + diff and stating `self-verified (inline)` when inline). Only on `PASS`: the **orchestrator** writes `<completionProofs.directory>/<TASK-ID>.json`, runs `check-execution-plan.mjs --root <repo>` and narrow repo gates, marks the register row `DONE`, advances `NOW`, and sets `Phase: verified`. On gaps, return to `execute` (auto-retrying up to `workflow.maxVerifyRetries` times in yolo, default `1`, then stopping; always stopping in discuss mode).

**Inline variant (`gate.inline === true`, default)**: skip delegation entirely across all three phases. Apply the chosen tier's rules yourself in the orchestrator context, verify strictly against the plan and diff with `self-verified (inline)`, write the closure proof yourself, and report `no subagents spawned (inline)`.

### 4B. Parallel Fan-Out / Batch Execution (`NOW` is a `Batch:` row — Multi-App OR Single-App Disjoint Slices)

Never form a batch unless the maintainer directs it. **Pre-batch plan requirement (`REQ-TL-9`)**: every member of the batch must have an approved plan before the batch starts (audit fix steps get generated plans approved from their accepted verdicts). **Never skip verify**: when delegation is on (`--delegate` / `workflow.inline: false`), members execute in parallel in `.worktree/<name>` worktrees and each member is verified by an agent other than its executor before its branch merges; under inline execution (`gate.inline === true`, default), members execute and are then verified sequentially on the current branch following `references/verify.md`'s inline rule.

When the maintainer directs running steps in parallel:
- **Uncommitted-tree fallback**: If the repository has uncommitted prerequisite changes on `main` and the user has **not** authorized `git commit`, you may spawn concurrent `carapace-worker` subagents in the current checkout **only when** their owned file sets (including `docs/audit/<audit>/<app>/fixes/<STEP>.json`, excluding `<completionProofs.directory>/<STEP>.json` — executor workers never write closure proofs) are strictly disjoint, shared build/test commands serialize through `fanout.mjs run --`, and neither worker touches `docs/execution-plan.md`. Otherwise, when `main` is clean (or commits are authorized), use the full `Batch:` + `.worktree/` protocol below:
- **Inline variant (`gate.inline === true`, default)**: do not create worktrees or branches and do not spawn any worker. Keep the `Batch:` row as the sole `NOW`, and run each member's `execute` then `verify` **sequentially on the current branch** in the orchestrator context (building each member's verify checklist strictly from its plan + diff and stating `self-verified (inline)`). Skip the ownership check and merge in step 5; for each member, write its own closure proof, run the checker and verification gates, mark the member `DONE`, and close the batch with step 6.

1. **Pre-batch feasibility check & coordinator steps**:
   - Verify that each worker slice in the batch has a **strictly disjoint owned path list** (`<owned-path>...`, including its assigned `docs/audit/<audit>/<app>/fixes/<STEP>.json` and `<completionProofs.directory>/<STEP>.json` files) and does not modify shared paths (`packages/*`, shared app shell/layout/router files, `docs/design-authority.md`, `tools/audit/`, root configs/lockfiles, `docs/audit/<audit>/shared/`, or shared test harnesses).
   - If leading step(s) touch shared paths or have uncommitted/interrupted work on `main`: either complete, verify, and commit them sequentially on `main` first (hybrid flow when authorized), or stop before creating worktrees and explain which step(s) must run sequentially first.
   - Confirm `git status` is clean, `.worktree/` is gitignored, and no one outside the run is working in the repository.
2. **Record the `Batch:` row in the canonical register**:
   - Insert or update the `VALIDATION` batch row as the sole `NOW` row immediately before its member rows (`QUEUED` or `DONE`, never `NOW` and never a batch):
     `| <order> | \`<BATCH-ID>\` | \`VALIDATION\` | \`NOW\` | Batch: from \`<commit>\`; <slice1> applies \`<STEP-1>\`, \`<STEP-2>\` on branch \`<branch1>\` in worktree \`.worktree/<slice1>\`, owning \`<paths1>\`; <slice2> applies \`<STEP-3>\` on branch \`<branch2>\` in worktree \`.worktree/<slice2>\`, owning \`<paths2>\`. | Maintainer direction of YYYY-MM-DD: parallel worktree batch. |`
   - Verify the register passes `check-execution-plan.mjs --root <repo>` and commit the batch record on `main` so every worktree starts from the commit holding it.
3. **Create and prepare worktrees inside `.worktree/`**:
   - Ensure `.worktree/` is listed in `.gitignore` (or `.git/info/exclude`).
   - For each worker slice in the batch:
     `git worktree add -b <branch> .worktree/<slice> <commit>`
   - Install dependencies in each worktree as the project requires (honoring `agents.packageManager` from `status.mjs --json`, or the repository's existing lockfile/instructions when unset), and copy any ignored local environment files (`cp`) without reading or printing their contents.
4. **Spawn `carapace-*` workers**:
   - Launch one `carapace-*` worker per slice concurrently via the harness's subagent tool (see `references/agents.md`; **omit `model`**). Each worker brief must state:
     - Its slice/app name, `.worktree/<slice>` path, `branch`, exact owned `paths`, and ordered member task IDs (`<STEP-ID>`) with their full register rows;
     - The committed audit `toolkit` path, settled audit principles, `agents.packageManager` (when set), `agents.extraRules` (when non-empty), and the shared-code paths it must not modify;
     - The serialized command queue: every command that installs, builds, tests, serves, or measures must run via:
       `node <carapace-skill-path>/../app-slop-audit/assets/fanout/fanout.mjs run -- <command>`
     - **Per-step executor worker obligations in the worktree (`execute` only — never writes closure proof)**:
       1. Implement strictly within its owned paths in `.worktree/<slice>` and record any `Discoveries` entries.
       2. For an `app-slop-audit` step, write `docs/audit/<audit>/<app>/fixes/<STEP>.json` with falsifiable proofs and run `node <carapace-skill-path>/../app-slop-audit/assets/checker/check-records.mjs <audit> <app>`.
       3. **Never write `<completionProofs.directory>/<STEP>.json`** and **never edit `docs/execution-plan.md`** during execution: only independent `verify <STEP>` writes the closure proof, and the coordinator marks members `DONE` on merge.
       4. Run the step's verification gates (via `fanout.mjs run --`), then commit the executed implementation on `<branch>`.
       5. Never touch unowned paths: if a step needs a shared path or maintainer decision, leave that step uncommitted/skipped, record the exact request or question in the final report, and continue with independent steps.
5. **Adversarial Review, Ownership Verification, Proof Creation, and Merge (Coordinator)**:
   - As each worker's `<background-result>` arrives, process its branch one at a time from the main checkout:
     1. **Ownership check**: Run `node <carapace-skill-path>/../app-slop-audit/assets/fanout/fanout.mjs owns <branch> <owned-path>...`
     2. **Handle refused branches**: If `owns` refuses the branch for touching an unowned path, make the needed shared change on `main`, restore the batch base commit's version of that path on the worker branch, and re-run `owns`.
     3. **Independent verification (`verify <STEP>`)**: Before merging, verify each member in a fresh read-only context using `carapace-verifier` (per `references/verify.md`), checking its commits (recording SHA-echo; if a verified branch is rebased before merge, confirm unchanged `git patch-id --stable` or re-verify), code changes, planned requirements, planned files/deviations, `Result criteria`, `Discoveries`, and `fixes/<STEP>.json`. Only on `PASS` does the **orchestrator** write `<completionProofs.directory>/<STEP>.json` (preserving the member's register row verbatim in `closedRow` and passing `check-execution-plan.mjs`).
     4. **Merge**: Merge into `main` with `git merge --no-ff <branch>`.
     5. **Coordinator records**: Write any returned shared fix entries in `docs/audit/<audit>/shared/fixes/`, add returned helpers/checks to the toolkit, set `Phase: verified` on the member's plan, and mark each closed member `DONE` in the canonical register while keeping `NOW` on the `Batch:` row.
     6. **Verify & commit**: Run `node <carapace-skill-path>/assets/status.mjs --root <repo> --check` and commit on `main`.
     7. **Cleanup worktree & branch**: Run `git worktree remove .worktree/<slice>` and `git branch -d <branch>`.
6. **Resolve Returned Questions & Close the Batch**:
   - Once all worker branches are merged and cleaned up, present any returned questions to the maintainer in plain text (one at a time) and complete held member steps.
   - Run the project's complete verification gates on `main` after the last merge.
   - Write the batch's closing proof `<completionProofs.directory>/<BATCH-ID>.json` (`taskKind: "VALIDATION"`, `outcome: "VALIDATED"`), preserving the batch row in `closedRow` and every member's `DONE` summary row in `members`.
   - In the same pass in `docs/execution-plan.md`: remove the member rows, reduce the batch row to a one-line `DONE` summary (`Completed YYYY-MM-DD; <proof-path>.`), renumber subsequent rows, and advance `NOW`.
   - Run `check-execution-plan.mjs --root <repo>` and (when closing an audit apply round) `check-records.mjs <audit> --complete`, then commit if authorized.

### 4C. Safe Human-Gated Worktree Cleanup (`/carapace clean up worktrees`)

When `status.mjs --json` reports `gitState.worktreeAudit.staleCount > 0` (or the user asks to clean up/prune worktrees):
1. **Local-only inspection**: rely on `gitState.worktreeAudit` from `status.mjs --json` (never run `git fetch`, `git pull`, or `git push`). Every linked worktree is classified into one of four buckets:
   - `active-batch` — referenced by an active `Batch:` row; **never remove** during cleanup.
   - `safe-to-prune` — clean tracked tree (`trackedDirtyCount === 0`) and locally merged into `HEAD` (`merged === true`).
   - `review-wip` — has uncommitted tracked edits (`trackedDirtyCount > 0`); inspect before any removal.
   - `review-unmerged` — has unmerged local commits (including detached HEADs not yet in `HEAD`); inspect or merge before removing.
2. **Human confirmation gate**: present the bucketed table (`path`, `branch`, `merged`, `trackedDirtyCount`, `untrackedCount`, `bucket`) in plain text with numbered options (`1. Remove only safe-to-prune worktrees ... (Recommended)`) and **stop for explicit confirmation** before running `git worktree remove` or `git branch -d`. Never delete worktrees, branches, or caches automatically.
