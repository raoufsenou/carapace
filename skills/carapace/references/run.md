# Run and batch execution

> This reference is loaded from `skills/carapace/SKILL.md`. The root invariants and harness rules still apply.

## Mode 3: Run — Chained Ticket Lifecycle (`/carapace run <ID>`)

`/carapace run <ID>` is the chained shorthand for the three-phase ticket lifecycle:

```text
plan <ID>  ──(approval)──►  execute <ID>  ──►  verify <ID>  ──►  DONE
```

- **Discuss mode (`gate.yolo === false`, default or `--discuss`)**: runs `plan <ID>` (`references/plan.md`) and **stops after the plan** to discuss decisions with the maintainer when the plan is not yet approved. Once approved, `run <ID>` (or `execute <ID>` followed by `verify <ID>`) runs `execute` -> `verify`.
- **Yolo mode (`gate.yolo === true`, via `--yolo` or `workflow.yolo: true`)**: auto-approves the plan with no exception and chains `plan <ID>` -> `execute <ID>` -> `verify <ID>` in one invocation, respecting `workflow.maxVerifyRetries` (default `1`) for verify gaps and `workflow.maxRethinks` (default `1`) for `rethink` discoveries.
- **Inline vs. delegated**: inline execution (`gate.inline === true`) is the default (`--delegate` or `workflow.inline: false` opts into `carapace-*` subagents; `--inline` forces inline). Every phase gate, discovery rule, closure proof, checker, and verification gate applies identically in both modes.

Use when the repository is already set up with `.execution-plan-integrity.json` (and optionally `docs/audit/`) and the user invokes `run <ID>`, a bare task ID, or a maintainer-directed parallel fan-out batch (`/carapace run <ID1> <ID2> … in parallel` is a form of this command, not a separate one).

### 1. Preflight and State Check

1. Read `AGENTS.md` / `CLAUDE.md`, `.execution-plan-integrity.json`, and the output of `node <carapace-skill-path>/assets/status.mjs --root <repo> --json --prompt "<$ARGUMENTS>" [--yolo] [--discuss] [--inline] [--delegate]`. `gate.inline === true` (the default) selects the inline variants below; `--delegate` (or `workflow.inline: false`) selects delegated execution. Mode flags are not task text and never relax any conflict, phase gate, or proof requirement.
2. Check `interruptedSteps`, `ticketPlan`, and `gitState`:
   - If a prior step's work, fix record, and closure proof (`<completionProofs.directory>/<TASK-ID>.json`) are already on disk or partially closed (as when a previous chat was cut off mid-close), verify the proof and gates against current files first and finish closing that step atomically before moving on.
   - If the maintainer directed forming a `Batch:` in the same pass as closing the prior step, transition the pointer directly from the closed step to the new `Batch:` row in that pass.
3. **Requirements brief & plan phase**: read `requirements` and `ticketPlan` from the same JSON and show a short brief (task ID, current phase/revision, REQ ids and statements, source and lock date, non-goals).
   - If `requirements.status` is not `LOCKED` (no approved plan yet, including `MISSING`, `AMBIGUOUS`, or a `LEGACY` design doc without a `Phase:` line): in discuss mode (`gate.yolo === false`), stop on `requirements-not-locked` and route to `references/plan.md`; in yolo mode (`gate.yolo === true`), `plan <ID>` auto-approves the plan with no exception and continues into `execute <ID>` -> `verify <ID>`.
   - For an `app-slop-audit` fix step whose findings are already `accepted` in `vN-verdicts.json`, generate the plan automatically from the accepted verdict and its `doneWhen` (`Phase: approved`, `Approval: verdict (YYYY-MM-DD)`) and proceed to `execute` -> `verify` (never skip `verify`).

### 2. Design Authority (Orchestrator Only)

- Design decisions belong to the orchestrator and the repository's configured design authority (e.g., `standards.designAuthority` in `docs/audit/<audit>/<app>/config.json` or the `design`-role document in `.execution-plan-integrity.json`).
- Workers never invent UI or contradict a settled principle in `vN-verdicts.json`.
- If an accepted `app-slop-audit` design finding settles a new principle, update the design authority first (or as the first step before app steps) as `app-slop-audit` requires.
- Only when the user explicitly asks to delegate a targeted design feature may it be assigned to `carapace-fable` with strict bounds. For charts or data visualizations, load the `dataviz` skill first.

### 3. Subagent Roles (`carapace-advisor` & `carapace-*` Workers)

**Inline exception**: when `gate.inline === true`, skip this entire section. Spawn no advisor and no worker in any harness; the orchestrator applies the chosen tier's brief and rules itself, writes its own closure proof, and reports `no subagents spawned (inline)`. No model, effort, delegation brief, or `run_workflow` applies. All conflict checks, requirements briefs, proofs, checkers, and verification gates remain mandatory.

**Model inheritance (`D-MODEL-INHERIT`) & config-driven `effort` — non-negotiable**:
- Every `carapace:*` spawn **omits any model override**: in Claude Code, omit the Agent tool `model` parameter so frontmatter `model: inherit` takes the orchestrator's live model; in OpenCode, use the `subagent` tool with no model field so the child inherits the parent session model; in Codex, Cursor, and agy, use native delegation without a model override (agy's installed `carapace-*` agents are subagents and inherit the session model). Never pass `sonnet`, `opus`, `haiku`, `fable`, `inherit`, or any other model override for a `carapace:*` spawn.
- **Config-driven `effort` (Claude Code only)**: Pass `effort` from `status.mjs --json` (`agents.tiers.<tier>.effort`) on every Claude Code `Agent` spawn across all six tiers (`advisor`, `light`, `medium`, `careful`, `heavy`, `fable`) — never guess `effort` ad-hoc. `effort` applies only in Claude Code; Codex, Cursor, and OpenCode ignore `effort` while still receiving `agents.packageManager` (when set) and `agents.extraRules` (when non-empty) in delegated worker briefs (see `references/agents.md`). agy follows the same rule.
- Only the orchestrator spawns `carapace:*` workers/advisors. Workers must not re-delegate: Claude Code workers' `tools:` allowlists exclude `Agent`; OpenCode workers carry a `subagent: deny` permission; Codex, Cursor, and agy rely on this prompt rule.
- In Claude Code, spawn workers in the **foreground** so review and close happen in the same turn. OpenCode subagents always run in the background: spawn with the `subagent` tool (`agent` ID, `description` = task title, complete `prompt`), keep working, and review the result when the child reports idle. Codex, Cursor, and agy follow their harness's delegation behavior; in agy use native subagent delegation (or a `run_workflow` script for a batch) with no model override.
- Match the subagent **role** (not model) to the nature of the task:

| Role | Agent | Default `effort` | Use for |
|------|-------|------------------|---------|
| Advisor | `carapace-advisor` | `medium` | Read-only repo state inspection, fan-out feasibility analysis (`FAN-OUT READY` / `HYBRID` / `SEQUENTIAL ONLY` / `BATCH RESUME`), and copy-ready prompt generation |
| Fable | `carapace-fable` | `max` | Hardest logic/concurrency, bugs that survived Heavy investigation, or explicitly requested targeted design features |
| Heavy | `carapace-heavy` | `xhigh` | Unfamiliar/messy code, unclear root cause, complex cross-cutting architecture |
| Careful | `carapace-careful` | `high` | Delicate refactors, invariant-heavy fixes, multi-step per-app audit `apply` branches with strict proof and ownership rules |
| Medium | `carapace-medium` | `medium` | Standard feature steps, well-scoped `app-slop-audit` screen/module fixes |
| Light | `carapace-light` | `low` | Mechanical edits, config/lint rules, boilerplate, running verification suites |

### 4A. Single-Task Execution (`NOW` is a single task row)

Follow the three phase references in order:
1. **Plan (`references/plan.md`)**: if no approved plan exists (`ticketPlan.phase` is missing or `planned`), draft the plan with options, one `(Recommended)` + reason per decision, `Assumptions`, `Result criteria`, `Expected files`, `Verification plan`, and `Discoveries`. In discuss mode (`gate.yolo === false`), stop for maintainer discussion and approval. In yolo mode (`gate.yolo === true`), auto-approve with no exception.
2. **Execute (`references/execute.md`)**: once `Phase: approved`, test any `spike-first: yes` assumptions, implement against the plan (inline by default, or delegated via `--delegate` / `workflow.inline: false` using the tier table above), record any deviations or discoveries in `## Discoveries`, and set `Phase: executed`. Never write the closure proof or mark the row `DONE` during `execute`.
3. **Verify & Close (`references/verify.md`)**: verify every planned requirement, file, falsification check, `Result criteria`, and `Discoveries` entry (using a different worker than the executor when delegated, or building the checklist strictly from the plan + diff and stating `self-verified (inline)` when inline). Only on full pass: write `<completionProofs.directory>/<TASK-ID>.json`, run `check-execution-plan.mjs --root <repo>` and narrow repo gates, mark the register row `DONE`, advance `NOW`, and set `Phase: verified`. On gaps, return to `execute` (auto-retrying up to `workflow.maxVerifyRetries` times in yolo, default `1`, then stopping; always stopping in discuss mode).

**Inline variant (`gate.inline === true`, default)**: skip delegation entirely across all three phases. Apply the chosen tier's rules yourself in the orchestrator context, verify strictly against the plan and diff with `self-verified (inline)`, write the closure proof yourself, and report `no subagents spawned (inline)`.

### 4B. Parallel Fan-Out / Batch Execution (`NOW` is a `Batch:` row — Multi-App OR Single-App Disjoint Slices)

Never form a batch unless the maintainer directs it. **Pre-batch plan requirement (`REQ-TL-9`)**: every member of the batch must have an approved plan before the batch starts (audit fix steps get generated plans approved from their accepted verdicts). **Never skip verify**: when delegation is on (`--delegate` / `workflow.inline: false`), members execute in parallel in worktrees and each member is verified by an agent other than its executor before its branch merges; under inline execution (`gate.inline === true`, default), members execute and are then verified sequentially on the current branch following `references/verify.md`'s inline rule.

When the maintainer directs running steps in parallel (either one worker per app in a multi-app repo, OR one worker per disjoint screen/module slice in a single-app repo):
- **Uncommitted-tree fallback**: If the repository has uncommitted prerequisite changes on `main` and the user has **not** authorized `git commit` (so `git worktree add` from `HEAD` would lack the uncommitted files), you may spawn concurrent `carapace-*` workers in the current checkout **only when** their owned file sets (including `docs/audit/<audit>/<app>/fixes/<STEP>.json` and `<completionProofs.directory>/<STEP>.json`) are strictly disjoint, shared build/test commands serialize through `fanout.mjs run --`, and neither worker touches `docs/execution-plan.md`. Otherwise, when `main` is clean (or commits are authorized), use the full `Batch:` + `git worktree` protocol below:
- **Inline variant (`gate.inline === true`, default)**: do not create worktrees or branches and do not spawn any worker. Still report the Fan-Out Verdict in the menu as informational, keep the `Batch:` row as the sole `NOW`, and run each member's `execute` then `verify` **sequentially on the current branch** in the orchestrator context (building each member's verify checklist strictly from its plan + diff and stating `self-verified (inline)`). Skip the ownership check and merge in step 5 (there are no branches to verify or merge); for each member, write its own closure proof, run the checker and verification gates, mark the member `DONE`, and then close the batch with step 6 exactly as written (batch proof, member rows removed, `NOW` advanced).

1. **Pre-batch feasibility check & coordinator steps**:
   - Verify that each worker slice in the batch has a **strictly disjoint owned path list** (`<owned-path>...`, including its assigned `docs/audit/<audit>/<app>/fixes/<STEP>.json` and `<completionProofs.directory>/<STEP>.json` files) and does not modify shared paths (`packages/*`, shared app shell/layout/router files like `PaperAppLayout.tsx`, `PaperStepScreen.tsx`, `router.tsx`, `docs/design-authority.md`, `tools/audit/`, root configs/lockfiles, `docs/audit/<audit>/shared/`, or shared HTML mockups/test harnesses).
   - If the user asked to fan out steps where the leading step(s) touch shared shell/foundation paths or have uncommitted/interrupted work on `main`:
     - If the user's prompt authorized running those prerequisite steps on `main` first (hybrid flow), complete, verify, and commit them sequentially on `main` before forming the `Batch:` over the remaining disjoint steps.
     - Otherwise, if a requested batch member itself requires shared-path edits that cannot be isolated to its worktree (`fanout.mjs owns` would reject it), stop before creating worktrees and explain which step(s) must run sequentially on `main` first.
   - Confirm `git status` is clean and no one outside the run is working in the repository.
2. **Record the `Batch:` row in the canonical register**:
   - In the canonical register, insert or update the `VALIDATION` batch row as the sole `NOW` row immediately before its member rows (`QUEUED` or `DONE`, never `NOW` and never a batch):
     `| <order> | \`<BATCH-ID>\` | \`VALIDATION\` | \`NOW\` | Batch: from \`<commit>\`; <slice1> applies \`<STEP-1>\`, \`<STEP-2>\` on branch \`<branch1>\` in worktree \`<worktree1>\`, owning \`<paths1>\`; <slice2> applies \`<STEP-3>\` on branch \`<branch2>\` in worktree \`<worktree2>\`, owning \`<paths2>\`. | Maintainer direction of YYYY-MM-DD: parallel worktree batch. |`
   - Verify the register passes `check-execution-plan.mjs --root <repo>` (which also verifies that `owning` paths across slices do not overlap) and commit the batch record on `main` so every worktree starts from the commit holding it.
3. **Create and prepare worktrees**:
   - For each worker slice in the batch:
     `git worktree add -b <branch> <worktree> <commit>`
   - Install dependencies in each worktree as the project requires (honoring `agents.packageManager` from `status.mjs --json`, or the repository's existing lockfile/instructions when unset), and copy any ignored local environment files (`cp`) without reading or printing their contents.
4. **Update `mcp__carapace__progress` (and `TodoWrite` if requested) & spawn `carapace-*` workers**:
   - Call `mcp__carapace__progress` with `title` (the batch ID/name), `total` (number of worker slices or batch members), `done` (already-closed members), `phase: "delegate"`, and `tasks` (one entry per worker/member, matching the delegation `description`).
   - Launch one `carapace-*` worker per slice concurrently in a single message in the **foreground** (`run_in_background` omitted or `false` — never spawn background workers and poll with `sleep` loops; **omit `model` on every spawn**; in Claude Code pass `effort` = `agents.tiers.<tier>.effort` from `status.mjs --json`, never guessed ad-hoc; Codex, Cursor, OpenCode, and agy ignore `effort`). Each worker brief must state:
     - Its slice/app name, `worktree` path, `branch`, exact owned `paths` (folders or individual files), and ordered member task IDs (`<STEP-ID>`) with their full register rows;
     - The committed audit `toolkit` path, settled audit principles, `agents.packageManager` (when set), `agents.extraRules` (when non-empty), and the shared-code paths it must not modify;
     - The serialized command queue: every command that installs, builds, tests, serves, or measures must run via:
       `node <carapace-skill-path>/../app-slop-audit/assets/fanout/fanout.mjs run -- <command>`
     - **Per-step worker obligations in the worktree**:
       1. Implement the fix/feature strictly within its owned paths in its worktree.
       2. For an `app-slop-audit` step, write `docs/audit/<audit>/<app>/fixes/<STEP>.json` with falsifiable proofs and run `node <carapace-skill-path>/../app-slop-audit/assets/checker/check-records.mjs <audit> <app>`.
       3. Write the member's semantic closure proof at `<completionProofs.directory>/<STEP>.json` preserving the member's full register row verbatim in `closedRow` and working notes in `notes` (using single literal substrings for `evidence[].symbol` and `integration[].implementation` `#symbol`, never citing `check-execution-plan.mjs` in `verification[].command`, and listing `"supersedes": ["<EARLIER-ID>"]` if the step deletes a file from an earlier `DONE` proof).
       4. Never edit the canonical execution register (`docs/execution-plan.md`): the coordinator marks members `DONE` on merge.
       5. Run the step's verification gates (via `fanout.mjs run --`) and `node <carapace-skill-path>/../execution-plan-integrity/assets/checker/check-execution-plan.mjs --root <worktree>`, then commit the step on `<branch>`.
       6. When `mcp__carapace__step` is available in its tools, report progress (`total` = its assigned step count, `done` = steps committed so far, `note` = current `<STEP-ID>`).
       7. Never ask the maintainer questions and never touch unowned paths: if a step needs a shared path or a maintainer decision, leave that step uncommitted/skipped, record the exact request or question in the final report, and continue with any remaining steps that do not depend on it.
5. **Adversarial Review, Ownership Verification, and Merge (Coordinator)**:
   - Switch `mcp__carapace__progress` `phase` to `"review"`.
   - As each worker returns, process its branch one at a time from the main checkout:
     1. **Ownership check**: Run:
        `node <carapace-skill-path>/../app-slop-audit/assets/fanout/fanout.mjs owns <branch> <owned-path>...`
        (include `docs/audit/<audit>/<app>/fixes/<STEP>.json` and `<completionProofs.directory>/<STEP>.json` for its assigned steps whenever those paths are outside an owned folder).
     2. **Handle refused branches**: If `owns` refuses the branch for touching an unowned path, make the needed shared change in a coordinator step on `main`, checkout the batch base commit's version of that unowned path on the agent's branch, and re-run `owns`. If uncommitted work remains in the worktree, finish or clean it before merging.
     3. **Independent verification (`verify <STEP>`)**: Before merging, verify each member using an agent **other than** the worker that executed it (per `references/verify.md`), checking its commits, code changes, planned requirements, planned files/deviations, `Result criteria`, `Discoveries`, `fixes/<STEP>.json` proofs, and `<completionProofs.directory>/<STEP>.json` member closure proofs.
     4. **Merge**: Merge into `main` with `git merge --no-ff <branch>`.
     5. **Coordinator records**: Write any returned shared fix entries in `docs/audit/<audit>/shared/fixes/`, add any returned helpers/checks to the toolkit, and in the canonical register mark each member closed by that branch `DONE` (reducing its row to a one-line summary with its proof's date and path), keeping the `NOW` pointer on the `Batch:` row.
     6. **Verify & commit**: Run `node <carapace-skill-path>/assets/status.mjs --root <repo> --check`, commit on `main`, and update `mcp__carapace__progress` (`done`).
     7. **Cleanup worktree & branch**: Run `git worktree remove <worktree>` and `git branch -d <branch>` (`git branch -d` proves `main` contains the branch).
6. **Resolve Returned Questions & Close the Batch**:
   - Once all worker branches are merged and cleaned up, ask the maintainer any questions the workers returned, one at a time, and complete the held member steps.
   - Run the project's complete verification gates on `main` after the last merge.
   - Write the batch's closing proof `<completionProofs.directory>/<BATCH-ID>.json` (`taskKind: "VALIDATION"`, `outcome: "VALIDATED"`):
     - Preserve the batch row (with its `Batch:` member list) verbatim in `closedRow`;
     - Preserve every member's `DONE` summary row verbatim (one line per member) in `members`;
     - Set `implementationDisposition` to `TRACKED` listing the implementation-like member IDs (or `NOT-REQUIRED` with source if none are implementation-like).
   - In the same pass in the canonical register:
     - Remove the member rows from the register;
     - Reduce the batch row to a one-line `DONE` summary (`Completed YYYY-MM-DD; <proof-path>.`);
     - Renumber all rows after the batch;
     - Advance the `NOW` pointer to the first row after the batch (or `IDLE` / `NONE`).
   - Run `check-execution-plan.mjs --root <repo>` and (when closing an audit apply round) `check-records.mjs <audit> --complete`.
   - Commit if authorized, and update `mcp__carapace__progress`.
