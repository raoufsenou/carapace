# Ticket execution

> This reference is loaded from `skills/carapace/SKILL.md`. The root invariants and harness rules still apply.

## Mode: Execute (`/carapace execute <ID>`)

Use to implement a ticket against its approved plan. `execute <ID>` **never** writes the closure proof or marks the register row `DONE`; only `verify <ID>` closes a ticket.

### 1. Phase gate

Run `status.mjs --root <repo> --json --prompt "execute <ID>"` first.
- `execute <ID>` requires `ticketPlan.phase === "approved"` (or `phase === "executed"` when reworking open `gap` entries returned by `verify`). Legacy `Locked` design docs without a `Phase:` line are **not** pre-approved — migrate them via `/carapace migrate` and approve via `/carapace plan <ID>` first.
- If `preflight.hasConflict` is `true` (for example `execute-phase-not-approved`), stop before editing files and present the conflict options.

### 2. Spike-first check on risky assumptions

Before full implementation, inspect `## Assumptions` in the plan document. For any risky, cheap-to-test assumption marked `spike-first: yes`, run a small experiment first to confirm or falsify it before building on top of it. If the experiment falsifies the assumption, log a `rethink` or `amendment` discovery immediately instead of continuing blindly.

### 3. Implement against the plan

- **Inline execution (`gate.inline === true`, default or `--inline`)**: spawn no `carapace-*` agent. Apply the appropriate tier's discipline yourself in the orchestrator context, honoring `agents.packageManager` (when set) and `agents.extraRules` (when non-empty).
- **Delegated execution (`gate.inline === false`, via `--delegate` or `workflow.inline: false`)**: spawn the chosen `carapace-*` worker using the harness's delegation rules (`D-MODEL-INHERIT`: omit `model` on every spawn; pass `agents.tiers.<tier>.effort` in Claude Code only; inject `agents.packageManager` and `agents.extraRules` across Claude Code, Codex, Cursor, and OpenCode, and agy). Instruct the worker not to edit `docs/execution-plan.md` and not to mark the ticket `DONE`.

### 4. Deviations and the discovery classification rule

Whenever something unexpected surfaces during `execute`, record it in `## Discoveries` in the ticket's plan document and route it by the **two-question rule**:

1. **Is the ticket already `DONE`?** If yes, never reopen it — add a new follow-up ticket in `docs/execution-plan.md` pointing back to the closed ticket.
2. **If not `DONE`, can the ticket's "done when" condition be honestly met without addressing this?** Classify every discovery as exactly one of:
   - **`gap`**: the plan covered it, the code missed it -> fix it in `execute` and mark the discovery `resolved`.
   - **`deviation`**: same goal, different route (different approach, unplanned file, or dropped detail) -> record a dated `deviation` entry in `Discoveries` with the reason, mark `recorded`, and continue. Never depart from the plan silently.
   - **`amendment`**: the requirements were incomplete or wrong and the ticket cannot honestly be done without changing them -> route to `/carapace plan <ID>` to amend the requirements and re-approve (auto-approved in yolo).
   - **`follow-up`**: related work, but this ticket is honestly done without it -> add a new `QUEUED` ticket in `docs/execution-plan.md` pointing back to `<ID>`, mark the discovery `queued: <NEW-ID>` (resolved), and continue.
   - **`rethink`**: the approach worked as built, but the results are not compelling -> record the evidence of what failed and why in `Discoveries`, increment `Revision:`, set `Phase: planned`, and route to `/carapace plan <ID>` with new options (in yolo, auto-replan up to `workflow.maxRethinks` times, default `1`, then stop; without yolo, always stop).

### 5. Hand off to verify

When implementation, narrow tests, and any `Discoveries` entries are complete:
- Set `Phase: executed` in the ticket's plan document.
- Do **not** write `<completionProofs.directory>/<ID>.json` and do **not** mark `<ID>` `DONE` in `docs/execution-plan.md`.
- If invoked directly as `/carapace execute <ID>`, stop and report `Next → /carapace verify <ID>`. If invoked inside `/carapace run <ID>`, proceed immediately to `references/verify.md`.
