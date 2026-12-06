<!-- execution-role: design -->
# Inline Execution Design Authority

Locked 2026-11-29 from the maintainer's direction for `D-INLINE-EXECUTION`.
This is the authority for `INLINE-EXECUTION`. The register alone orders work.
A requirement changes only by a dated amendment here and in `docs/execution-plan.md`.

The maintainer asked for the opposite of delegation: `/carapace run TICKET-NAME --inline`
must make the orchestrator perform the work in its own context, with no `carapace-*`
subagent spawn. The flag applies to any delegatable command (`run`, a `Batch:` row,
multi-app `audit`, and `advise` / `prompt` fan-out analysis), not just a single step.

## Amendments

**2026-12-06 — inline becomes the default (maintainer direction, `D-TICKET-LIFECYCLE`).**
REQ-INLINE-1's "absence always means `false`" and the non-goal that delegation stays the
default are superseded by REQ-TL-13 in `docs/ticket-lifecycle-design.md`: inline resolves
flag > `workflow.inline` > default `true`, and delegation becomes the opt-in through
`--delegate` or `workflow.inline: false`, while `--inline` stays to force inline. REQ-INLINE-2 (the mode changes only who
executes) and REQ-INLINE-3's inline behaviors stay in force. The `INLINE-EXECUTION` closure
proof remains history; `TICKET-LIFECYCLE` records the supersession when it closes.

## Frozen requirements

### REQ-INLINE-1 — `--inline` is a deterministic, machine-visible execution-mode flag
`skills/carapace/assets/config.mjs` accepts `--inline` as its own CLI argument and documents it in `USAGE`; `skills/carapace/assets/prompt.mjs` detects the same token inside the `--prompt` text the skill builds from `$ARGUMENTS` and ignores it while parsing the command; `skills/carapace/assets/core.mjs` exposes the result as `gate.inline` in every `status.mjs --json` state; `skills/carapace/assets/status.mjs` passes the parsed flag through. Absence always means `false`. Verification: unit and CLI assertions in `skills/carapace/assets/status.test.mjs`, including a standalone-token boundary test that rejects `--inline-mode` and `--inline=true`.

### REQ-INLINE-2 — The flag changes only who executes
`--inline` never weakens preflight conflicts, requirements briefs, closure proofs, checkers, verification gates, audit records, or the no-commit-without-authorization rule. A request with the flag produces the same `preflight` object as the identical request without it. Verification: `status.test.mjs` asserts `preflight` parity for `run NY-1 --inline`, bare `NY-1 --inline`, and their unflagged forms.

### REQ-INLINE-3 — The playbooks define inline behavior for every delegatable path
`skills/carapace/SKILL.md`, `skills/carapace/references/run.md`, `skills/carapace/references/audit.md`, and `skills/carapace/references/agents.md` state that `gate.inline === true` spawns no advisor and no worker in any harness: single steps are executed and proven by the orchestrator, batches run sequentially on the current branch with no worktrees or `fanout.mjs owns`, multi-app audits run serially in one context, and copy-ready prompts are written by the orchestrator. The fan-out verdict is still reported but is informational. `README.md` documents the user-facing flag. Verification: assertions in `skills/carapace/references.test.mjs`.

### REQ-INLINE-4 — Full repository verification stays green
The change passes the complete verification floor (`node scripts/verify.mjs`), the execution-plan checker, skill validation, and the live-tools guard. Verification: observed passing runs of all four commands.

## Non-goals

- Removing or changing the default delegated path; delegation stays the behavior without `--inline`.
- New harness-specific install transforms: the flag is playbook text plus `status.mjs` plumbing, so the existing agy/OpenCode installers pick it up automatically.
- Bypassing `execution-plan-integrity` or `app-slop-audit` proofs, checkers, or verification gates under the pretext of inline execution.
- Committing or managing worktrees without the maintainer's explicit authorization.
