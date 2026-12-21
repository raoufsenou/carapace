# Ticket execution

> This reference is loaded from `skills/carapace/SKILL.md`. The root invariants and harness rules still apply.

## Mode: Execute (`/carapace execute <ID>`)

Use to implement a ticket against its approved plan. `execute <ID>` **never** writes the closure proof or marks the register row `DONE`; only `verify <ID>` closes a ticket.

### 1. Phase gate

Run `status.mjs --root <repo> --json --prompt "execute <ID>"` first.
- `execute <ID>` requires `ticketPlan.phase === "approved"` (or `phase === "executed"` when reworking open `gap` entries returned by `verify`). Legacy `Locked` design docs without a `Phase:` line are **not** pre-approved — migrate them via `/carapace migrate` and approve via `/carapace plan <ID>` first.
- If `preflight.hasConflict` is `true` (for example `execute-phase-not-approved`), stop before editing files and present the conflict options.

### 2. Goal restatement and spike-first `prototype` check

1. **Restate the goal concisely** at kickoff (and at the top of any delegated worker brief): state the ticket's goal and the smallest change that meets it before editing files.
2. **Spike-first `prototype` check**: inspect `## Assumptions` in the plan document. For any risky, cheap-to-test assumption marked `spike-first: yes` (or an empirical/visual fork), run a throwaway `prototype` in an isolated scratch directory outside production source (`references/craft-playbooks.md` §8) to confirm or falsify it before building on top of it. Discard the throwaway spike once observed; if it falsifies the assumption, log a `rethink` or `amendment` discovery immediately instead of continuing blindly.

### 3. Implement against the plan and craft playbook

- **Auto-follow the matching craft playbook**: apply the ticket's playbook from `references/craft-playbooks.md` (`bug-fix`, `feature`, `refactoring`, `perf/hillclimb`, `runtime/trace-forensics`, `visual-parity`, or `figure-it-out`), plus `references/principles.md` (and `references/typescript-best-practices.md` for `.ts`/`.tsx` files or `references/technical-writing.md` for `DOCUMENTATION` tickets).
- **`Attack the Premise` rule**: if **two failed fixes sharing the same premise** fail the same check or test, stop writing another fix. Write the underlying premise down and test it directly before making a third attempt.
- **Inline execution (`gate.inline === true`, default or `--inline`)**: spawn no `carapace-*` agent. Apply the appropriate tier's discipline yourself in the orchestrator context, honoring `agents.packageManager` (when set) and `agents.extraRules` (when non-empty).
- **Delegated execution (`gate.inline === false`, via `--delegate` or `workflow.inline: false`)**: spawn the chosen `carapace-*` worker via the harness's subagent tool (`D-MODEL-INHERIT`: omit `model` on every standard spawn; inject `agents.packageManager` and `agents.extraRules`; see `references/agents.md`). Instruct the worker not to edit `docs/execution-plan.md` and not to mark the ticket `DONE`. Use **fresh subagents by default** on retries or fix rounds rather than carrying stale failed context.

### 4. Deviations and the discovery classification rule

Whenever something unexpected surfaces during `execute`, record it in `## Discoveries` in the ticket's plan document and route it by the **two-question rule**:

1. **Is the ticket already `DONE`?** If yes, never reopen it — add a new follow-up ticket in `docs/execution-plan.md` pointing back to the closed ticket.
2. **If not `DONE`, can the ticket's "done when" condition be honestly met without addressing this?** Classify every discovery as exactly one of:
   - **`gap`**: the plan covered it, the code missed it -> fix it in `execute` and mark the discovery `resolved`.
   - **`deviation`**: same goal, different route (different approach, unplanned file, or dropped detail) -> record a dated `deviation` entry in `Discoveries` with the reason, mark `recorded`, and continue. Never depart from the plan silently.
   - **`amendment`**: the requirements were incomplete or wrong and the ticket cannot honestly be done without changing them -> route to `/carapace plan <ID>` to amend the requirements and re-approve (auto-approved in yolo).
   - **`follow-up`**: related work, but this ticket is honestly done without it -> add a new `QUEUED` ticket in `docs/execution-plan.md` pointing back to `<ID>`, mark the discovery `queued: <NEW-ID>` (resolved), and continue.
   - **`rethink`**: the approach worked as built, but the results are not compelling -> record the evidence of what failed and why in `Discoveries`, increment `Revision:`, set `Phase: planned`, and route to `/carapace plan <ID>` with new options (in yolo, auto-replan up to `workflow.maxRethinks` times, default `1`, then stop; without yolo, always stop).

### 5. Uncommitted-safe pause and cold-start session pickup

- **Pause safely (`/carapace pause` or `/carapace pause safely`)**: stop at a safe atomic boundary, cancel any nested subagents, and take no irreversible action. **Never auto-commit `wip:`** unless the user explicitly authorized a commit. Leave the working tree intact, record any in-flight discovery in the plan doc's `## Discoveries` if helpful, and report concisely: (1) where the ticket stands (`NOW`, phase, branch/worktree), (2) what is on disk vs. remaining (file paths only, no diff dumps), (3) what is already verified vs. unverified, and (4) the exact first `/carapace ...` command to resume.
- **Cold-start session pickup**: when resuming a paused or interrupted session, read `status.mjs --json`, `git status`, `git diff`, `git log`, `docs/plans/<ID>-design.md`, and any existing proof or fix records first. Treat verified on-disk work and the prior trail as authoritative input — **do not redo verified work** from scratch; pick up at the exact pending step and verify inherited claims against the real artifact in `verify <ID>`.

### 6. Hand off to verify

When implementation, narrow tests, and any `Discoveries` entries are complete:
- Set `Phase: executed` in the ticket's plan document.
- Do **not** write `<completionProofs.directory>/<ID>.json` and do **not** mark `<ID>` `DONE` in `docs/execution-plan.md`.
- If invoked directly as `/carapace execute <ID>`, stop and report `Next → /carapace verify <ID>`. If invoked inside `/carapace run <ID>`, proceed immediately to `references/verify.md`.
