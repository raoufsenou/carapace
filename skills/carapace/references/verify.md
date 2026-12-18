# Ticket verification and closure

> This reference is loaded from `skills/carapace/SKILL.md`. The root invariants and OpenCode rules still apply.

## Mode: Verify Ticket (`/carapace verify <ID>`)

Use to prove that an executed ticket actually delivered everything in its approved plan, and to close the ticket. **Only `verify <ID>` may write the closure proof and mark the register row `DONE`.**

Bare `/carapace verify` (with no ticket ID) is **not** this workflow — it stays the read-only repository-wide check (`status.mjs --root <repo> --check`).

### 1. Phase and discovery gates

Run `status.mjs --root <repo> --json --prompt "verify <ID>"` first.
- `verify <ID>` requires `ticketPlan.phase === "executed"`.
- `verify <ID>` **cannot pass** while any entry in the plan document's `## Discoveries` section is unclassified (missing one of `gap`, `deviation`, `amendment`, `follow-up`, `rethink`) or unresolved (`open` / `unresolved` / `pending`).
- If `preflight.hasConflict` is `true` (`verify-phase-not-executed` or `unresolved-discoveries`), stop and present the numbered resolution options.

### 2. Independence rule

- **Delegated mode (`gate.inline === false`, via `--delegate` or `workflow.inline: false`)**: run `verify <ID>` in a **fresh context** using a **different `carapace-*` worker** than the one that executed `<ID>`, so the executor never marks its own work done. Follow `D-MODEL-INHERIT` (omit `model` on all six standard `carapace-*` spawns) and inject `agents.packageManager` and `agents.extraRules`.
  - **Opt-in multi-model review panel (`agents.panel.challengeModels`)**: when `agents.panel.enabled === true` in OpenCode `--delegate` mode, you may run read-only adversarial proof-only challenger seats via OpenCode `subagent` using the configured `agents.panel.challengeModels` references strictly for those read-only challenger seats. When `agents.panel.enabled === false`, fall back cleanly to the inherited session model.
- **Inline mode (`gate.inline === true`, default or `--inline`)**: spawn no agent (ignore `agents.panel.challengeModels` and run any adversarial self-check inline). Build the verification checklist **strictly from the plan document and the actual `git diff` / source files** — never from the execution summary — and explicitly state `self-verified (inline)` in the verification report.

### 3. Verification checklist

Check every item against the real code and diff:
1. **Requirements**: verify every frozen `REQ-…` in the plan document using its planned verification method and run the falsification checks.
2. **Planned files & deviations**: compare `git diff` against `## Expected files`. Flag any changed file that has neither a plan entry nor a dated `deviation` in `## Discoveries`.
3. **Integration trace**: trace at least one real entry point through the implementation to its consumer or durable effect.
4. **Result criteria**: when `## Result criteria` specifies measurable quality thresholds or sample inputs and expected outputs, run and measure them. A passing build is not enough if the result criteria fail.
5. **Discoveries gate**: confirm every entry in `## Discoveries` has a valid class (`gap`, `deviation`, `amendment`, `follow-up`, `rethink`) and is resolved.
6. **Audit fix records (when applicable)**: verify `docs/audit/<audit>/<app>/fixes/<ID>.json` with `check-records.mjs` and delete any temporary measurement scripts outside the committed toolkit.

### 4. Handling gaps or rethink

- **Gaps found**: record each missing item as an open `gap` in `## Discoveries` and return the gap list to `execute <ID>`:
  - **Discuss mode (`gate.yolo === false`)**: stop and report the gap list.
  - **Yolo mode (`gate.yolo === true`)**: automatically re-run `execute <ID>` -> `verify <ID>` up to `workflow.maxVerifyRetries` times (default `1`). If gaps still remain after the retry budget is spent, stop and report them for maintainer review.
- **Result criteria fail or approach is not compelling (`rethink`)**: record a `rethink` entry with the observed evidence of what failed and why in `## Discoveries`, increment `Revision:`, set `Phase: planned`, and route back to `/carapace plan <ID>`:
  - **Discuss mode (`gate.yolo === false`)**: always stop.
  - **Yolo mode (`gate.yolo === true`)**: automatically re-plan up to `workflow.maxRethinks` times (default `1`), then stop.

### 5. Semantic close (only on full pass)

Only when every check passes and zero unclassified/unresolved discoveries remain:
1. Write `<completionProofs.directory>/<ID>.json` following `execution-plan-integrity/references/completion-proof.md`, reusing the exact frozen `REQ-…` IDs and `{ path, anchor }` sources from the plan document (including any dated amendments).
2. Run `node <carapace-skill-path>/../execution-plan-integrity/assets/checker/check-execution-plan.mjs --root <repo>` and the narrow repository verification gates.
3. **Atomic state advance**: update the task row to `DONE` in `docs/execution-plan.md` (`Completed YYYY-MM-DD; <proof-path>.`), advance `NOW` to the next ordered row (or `IDLE` / `NONE`), and set `Phase: verified` in the plan document in the same pass.
4. Re-run `node <carapace-skill-path>/assets/status.mjs --root <repo> --check`, commit only if authorized, and report the close summary (including `self-verified (inline)` when inline, or the verifier tier when delegated).
