<!-- execution-role: design -->
# Ticket Lifecycle Design Authority

Locked 2026-12-06 from the maintainer's direction for `D-TICKET-LIFECYCLE`.
This is the authority for `TICKET-LIFECYCLE`. The register alone orders work.
A requirement changes only by a dated amendment here and in `docs/execution-plan.md`.

The maintainer asked to split a ticket's delivery into three explicit phases —
`/carapace plan <ID>`, `/carapace execute <ID>`, `/carapace verify <ID>` — with yolo
opt-in (flag or configuration) instead of default. Without yolo, Carapace stops after
the plan to discuss that ticket with the maintainer. The plan always presents every
decision as options with one recommendation and its reason; in yolo mode the plan is
auto-approved with no exception.

## Amendments

**2026-12-06 — inline becomes the default and is configurable (maintainer direction).**
Added REQ-TL-13. Refined the same day: delegation is requested with `--delegate` (not
`--no-inline`), `--inline` stays to force inline over a configured delegated default, and
yolo is enabled only by `--yolo` or `workflow.yolo: true` (REQ-TL-5). Also refined the same day:
the flag that forces yolo off is named `--discuss`, and `--no-yolo` remains an undocumented
alias with identical behavior (REQ-TL-5). REQ-TL-8 and REQ-TL-9 now describe verification under both execution
modes, and the non-goals no longer protect the delegated default. This supersedes the
`D-INLINE-EXECUTION` rule that delegation is the default and that a missing `--inline`
flag always means `false` (REQ-INLINE-1); see the matching amendment in
`docs/inline-execution-design.md`.

**2026-12-06 — discoveries, plan revisions, assumptions, and result criteria (maintainer direction).**
Added REQ-TL-14 and REQ-TL-15, and updated REQ-TL-2, REQ-TL-5, REQ-TL-7, and REQ-TL-8.
Every plan document now records `Revision:`, `Assumptions` (spike-first for cheap risky
beliefs), `Result criteria`, and `Discoveries`. Any finding during `execute` or `verify`
is classified by the two-question rule (never reopen `DONE`; otherwise apply the
"done when" test into `gap`, `deviation`, `amendment`, `follow-up`, or `rethink`), and
`verify` cannot pass while any discovery is unclassified or unresolved. In yolo mode, a
`rethink` re-plans automatically up to `workflow.maxRethinks` times (default `1`), then
stops.

## Frozen requirements

### REQ-TL-1 — Three phase commands, and `verify` keeps its repo-wide meaning
`skills/carapace/assets/prompt.mjs` routes `plan <ID>`, `execute <ID>`, and `verify <ID>` as distinct actions, and `status.mjs --json` exposes the recognized action and ticket ID. Bare `/carapace verify` (no ticket ID) keeps its current read-only repository-wide check behavior. `run <ID>` remains as the chained shorthand (REQ-TL-6). Verification: `skills/carapace/assets/status.test.mjs` assertions for each form, including `verify` with and without an ID.

### REQ-TL-2 — `plan <ID>` writes one plan document whose decisions each carry a recommendation and a reason
`plan <ID>` produces a single `design`-role plan document for the ticket (recommended location `docs/plans/<ID>-design.md`, matched by the existing `roles.design` glob) that is the ticket's requirement authority. It contains: frozen `REQ-…` requirements with `{ path, anchor }` sources; numbered decisions, each listing its options with **exactly one** marked `(Recommended)` and a stated reason (a tie still picks one and says it was close); `Assumptions` (each belief with how it is checked, flagging cheap risky ones for an early spike per REQ-TL-15); `Result criteria` (measurable quality thresholds or explicit `None — functional correctness only` per REQ-TL-15); the files expected to change; the verification method for each requirement; risks; non-goals; a `Discoveries` section (REQ-TL-14); a `Revision:` line (starting at `1`, incremented when `plan <ID>` is re-run on an existing plan); a `Phase:` line; and an `Approval:` line. Approving the plan locks its requirements, so the plan flow subsumes the separate requirements-locking flow (the old "lock in the requirements" phrasing routes to `plan`). Verification: `references.test.mjs` asserts the playbook's plan-document contract; `status.test.mjs` asserts `requirements` resolves `LOCKED` from an approved plan document and that a decision without exactly one recommendation is reported.

### REQ-TL-3 — The phase lives in the plan document; the register is unchanged
The ticket phase (`planned`, `approved`, `executed`, `verified`) is recorded only in the plan document's `Phase:` line. The canonical register keeps the ticket row as `NOW` throughout; no new register states are added and the `execution-plan-integrity` register semantics are untouched. `status.mjs --json` reads the phase and exposes it for the requested ticket. Verification: `status.test.mjs` fixtures for each phase; `check-execution-plan.mjs` passes unchanged register-state rules.

### REQ-TL-4 — Phase gates
`execute <ID>` raises a preflight conflict unless the plan phase is `approved` (or `executed` with open verify gaps being reworked). `verify <ID>` raises a preflight conflict unless the phase is `executed`. Only `verify <ID>` may write the closure proof and mark the register row `DONE`; `execute` never does. Each conflict offers numbered resolution options with `(Recommended)` first. Verification: `status.test.mjs` conflict assertions for out-of-order invocations.

### REQ-TL-5 — Yolo is opt-in, resolved flag > configuration > default off
Yolo is never on unless the maintainer passes `--yolo` or sets `workflow.yolo: true`. It resolves from the flag (`--yolo` turns it on; `--discuss` forces it off over a configured `true`, so the run stops after the plan for discussion; when both appear, the last one wins), else `.execution-plan-integrity.json` `workflow.yolo`, else `false`. `--no-yolo` is accepted as an undocumented alias of `--discuss` with identical behavior; `SKILL.md`, the references, `README.md`, the `status.mjs` usage text, and suggested commands show only `--discuss`. Each flag is accepted as its own argument or as a standalone token inside `--prompt` and is stripped from the task text. `workflow.maxVerifyRetries` (integer ≥ 0, default `1`) and `workflow.maxRethinks` (integer ≥ 0, default `1`) sit in the same optional block. The published schema, `check-execution-plan.mjs`, and `artifact.mjs` validate the `workflow` block identically. `status.mjs --json` exposes `gate.yolo` and its source (`flag`, `config`, or `default`). Verification: `status.test.mjs` precedence matrix, `--discuss` / `--no-yolo` parity, and standalone-token boundaries rejecting forms such as `--discuss-all` and `--discuss=true`; checker/schema tests rejecting malformed `workflow` values.

### REQ-TL-6 — Without yolo the run stops at the plan; with yolo the plan is auto-approved and the chain runs
Without yolo, `plan <ID>` presents the plan and stops for the maintainer, walking decisions one at a time; `run <ID>` performs the plan phase and stops when the plan is not yet approved. With yolo, the plan is auto-approved with no exception — every recommended option is taken, `Approval:` records `yolo` with the date, each yolo-taken decision is marked as such, and any change to previously locked requirements is recorded as a dated amendment attributed to yolo — and `plan → execute → verify` runs in one invocation. Preflight conflicts still stop in both modes. Verification: `references.test.mjs` playbook assertions; `status.test.mjs` asserts `requirements-not-locked` blocks without yolo and warns with yolo.

### REQ-TL-7 — Execute respects the plan, tests risky assumptions first, and records deviations and discoveries
`execute <ID>` implements against the approved plan. Before full implementation, it runs a small experiment for any risky, cheap-to-test assumption flagged in `Assumptions` (REQ-TL-15). Any departure (different approach, unplanned file, dropped item) is recorded as a dated deviation entry in the plan document before the work is accepted, and any other finding is logged and classified in `Discoveries` per REQ-TL-14. Verification: `references.test.mjs` asserts the spike-first, deviation, and discovery rules in the execute playbook.

### REQ-TL-8 — Verify is independent and proves the plan was delivered
When delegation is on (REQ-TL-13), `verify <ID>` runs in a fresh context by a different agent than the one that executed. Under inline execution (the default), it spawns no agent, builds its checklist only from the plan document and the actual diff (never from the execution summary), and states in its report that it self-verified. It checks every planned requirement, planned file, planned verification method, and `Result criteria` (REQ-TL-15) against the actual code and diff, runs the falsification checks, flags changed files with no plan entry or recorded deviation, and refuses to pass while any entry in `Discoveries` is unclassified or unresolved (REQ-TL-14). On success it writes the closure proof reusing the plan's REQ ids and sources, marks the row `DONE`, and sets `Phase: verified`. On gaps it returns a gap list to `execute`: with yolo it re-executes automatically up to `workflow.maxVerifyRetries` times, then stops; without yolo it always stops. On a `rethink` discovery it follows REQ-TL-14 (auto-replanning up to `workflow.maxRethinks` times in yolo, then stopping; always stopping without yolo). Verification: `references.test.mjs` playbook assertions; `status.test.mjs` asserts `workflow.maxVerifyRetries`, `workflow.maxRethinks`, and unresolved-discovery blocking.

### REQ-TL-9 — Audit fix steps and batches use generated plans and never skip verify
For an `app-slop-audit` fix step, the plan is generated from the accepted verdict and its `doneWhen`, and is marked approved by that verdict, so it proceeds to execute without a second approval. For a `Batch:`, every member is planned before the batch starts, when delegation is on, members execute in parallel as today and each member is verified by an agent other than its executor before its branch merges; under inline execution, members execute and are then verified sequentially on the current branch, following REQ-TL-8's inline rule. Verification: `references.test.mjs` assertions in `run.md` / `decide.md`.

### REQ-TL-10 — Menu and next-step follow the phase
The bare `/carapace` options and the `Next →` recommendation follow the ticket phase: `/carapace plan <ID>` when no approved plan exists, `/carapace execute <ID>` when approved, `/carapace verify <ID>` when executed. Verification: `status.test.mjs` next-command assertions per phase.

### REQ-TL-11 — Playbooks and README document the lifecycle
`skills/carapace/SKILL.md` documents the three phases and the yolo resolution; new `skills/carapace/references/plan.md`, `execute.md`, and `verify.md` hold the phase workflows; `references/run.md` describes `run` as the chain; `references/requirements.md` is folded into the plan flow; `README.md` documents the user-facing commands, the default-off yolo, and `workflow` configuration. Verification: `skills/carapace/references.test.mjs`.

### REQ-TL-12 — Full repository verification stays green, with no live install
The change passes `node scripts/verify.mjs`, the execution-plan checker, skill validation, and the live-tools guard. Installer behavior is exercised only in temporary directories; nothing is installed or updated in the maintainer's harness homes. Verification: observed passing runs of all four commands.

### REQ-TL-13 — Inline execution is the default, resolved flag > configuration > default on
Inline mode resolves from the flag — `--delegate` turns delegation on, `--inline` forces inline over a configured `workflow.inline: false`, and when both appear the last one wins; each is accepted as its own argument or as a standalone token inside `--prompt` and is stripped from the task text — else `.execution-plan-integrity.json` `workflow.inline`, else `true`. The published schema, `check-execution-plan.mjs`, and `artifact.mjs` validate `workflow.inline` as a boolean in the same `workflow` block as REQ-TL-5. `status.mjs --json` exposes `gate.inline` and its source (`flag`, `config`, or `default`), and preflight stays identical whichever value is set (REQ-INLINE-2 still holds). `skills/carapace/SKILL.md`, the references, and `README.md` describe inline as the default and delegation as the opt-in (`--delegate` or `workflow.inline: false`). Verification: `status.test.mjs` precedence matrix including last-flag-wins and standalone-token boundaries for `--delegate` and `--inline` (rejecting forms such as `--delegate-all` and `--delegate=true`); checker/schema tests rejecting a non-boolean `workflow.inline`; `references.test.mjs` playbook assertions.

### REQ-TL-14 — Discovery classification, plan revisions, and never reopening `DONE` tickets
Every discovery made during `execute <ID>` or `verify <ID>` is recorded in the plan document's `Discoveries` section and routed by a two-question rule:
1. If the ticket is already `DONE`, never reopen it; always create a new follow-up ticket in the canonical register pointing back to the closed ticket.
2. If the ticket is not `DONE`, apply the "done when" test — if calling the ticket done without addressing it would be dishonest, it stays on this ticket; otherwise it becomes a new ticket — classifying each discovery as exactly one of: `gap` (plan covered it, code missed it; `execute` fixes it), `deviation` (same goal, different route; dated deviation entry in the plan), `amendment` (requirements were incomplete or wrong; re-plan and amend requirements, auto-approved in yolo), `follow-up` (related, ticket is honestly done without it; add a new `QUEUED` ticket pointing back and continue), or `rethink` (approach worked as built but results are not compelling; record evidence of what failed and why, increment `Revision:`, set `Phase: planned`, and re-plan with new options).
Running `plan <ID>` on a ticket with an existing plan creates the next revision carrying forward prior revision evidence; no new slash commands are added. `verify <ID>` cannot pass while any discovery is unclassified or unresolved. In yolo mode, `gap`, `deviation`, `follow-up`, and `amendment` proceed automatically, while `rethink` auto-replans up to `workflow.maxRethinks` times (default `1`) and then stops for the maintainer; without yolo, `rethink` always stops. Verification: `references.test.mjs` asserts the two-question rule, five classes, revision flow, and `Discoveries` gate; `status.test.mjs` asserts unclassified/unresolved discoveries in a plan document are surfaced and block `verify` closure.

### REQ-TL-15 — Plan assumptions and measurable result criteria
Every plan document includes an `Assumptions` section listing the beliefs the plan relies on and how each will be checked, flagging risky, cheap-to-test assumptions so `execute <ID>` validates them with a small experiment before full implementation. Every plan document also includes a `Result criteria` section stating what "good enough" looks like when result quality matters (measurable thresholds, sample inputs and expected outputs, or explicit `None — functional correctness only` when not applicable), and `verify <ID>` measures the implementation against those criteria before closing. Verification: `references.test.mjs` asserts `Assumptions` (including early-experiment execution) and `Result criteria` across `plan.md`, `execute.md`, and `verify.md`.

## Non-goals

- New register states or any change to `execution-plan-integrity` register semantics.
- Removing the `--inline`, `--yolo`, `--discuss`, or `--no-yolo` (alias) flags; all keep working as explicit overrides.
- Removing delegation: the `carapace-*` tiers and the delegated path stay available through `--delegate` or `workflow.inline: false`.
- Installing, replacing, or updating the installed Carapace copy on the maintainer's machine.
- Committing, branching, or managing worktrees without the maintainer's explicit authorization.
- Changing `D-MODEL-INHERIT` or the delegation tiers.
- Adding new slash commands for re-planning or follow-up tickets; `plan <ID>` handles plan revisions and phases queue follow-up tickets directly.
