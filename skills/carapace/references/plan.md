# Ticket planning and plan revisions

> This reference is loaded from `skills/carapace/SKILL.md`. The root invariants and OpenCode rules still apply.

## Mode: Plan (`/carapace plan <ID>`)

Use to draft, discuss, approve, or revise the plan for a ticket. Approving a plan locks its requirements, so this workflow subsumes the older requirements-locking flow (`/carapace lock in the requirements for <ID>` routes here).

**Never reopen a `DONE` ticket**: if `<ID>` is already `DONE` in `docs/execution-plan.md`, never reopen it or rewrite its closure proof. Create a new follow-up ticket in the canonical register pointing back to `<ID>`, and plan the new ticket instead.

### 1. Research, `why` history, `architect` sketch, and craft selection

Interactive brainstorming and planning stay in the main orchestrator session. Read the canonical task row, configured `roles.design` documents, decisions in force, accepted `app-slop-audit` findings and verdicts, explicit non-goals, and the current code interfaces the work will touch. If two authorities conflict, stop and present the conflict; do not choose the convenient reading. Under delegation (`gate.inline === false`), offload heavy repo/history digging to `carapace-advisor`; under inline execution (`gate.inline === true`, the default), do the survey yourself with no subagent spawn.

- **Git-history rationale (`why`)**: when the ticket touches existing constraints, regressions, or surprising design shapes, read `git log` / commits that introduced or changed them. Cite what the record says, explicitly mark your own inferences as `inferred`, and state what the record does not answer.
- **Two-shape `architect` sketch**: whenever the ticket crosses a function, module, or schema boundary, sketch **two different shapes** (data types, signatures, ownership boundaries) and recommend the one where each state has one owner, each task has one way to do it, and callers need to know least.
- **Candor (`No is an acceptable answer`)**: a recommendation is a judgment, not sycophancy. Push back, narrow scope, or recommend rejecting an idea when it does not earn its complexity.
- **Craft playbook & reference selection**: identify which playbook in `references/craft-playbooks.md` matches the ticket (`bug-fix`, `feature`, `refactoring`, `perf/hillclimb`, `runtime/trace-forensics`, `visual-parity`, `figure-it-out`, or `prototype` for `spike-first: yes` forks). Load `references/principles.md` for architecture tradeoffs, `references/typescript-best-practices.md` for `.ts`/`.tsx` changes, and `references/technical-writing.md` for `DOCUMENTATION` tickets.
- If a plan document already exists for `<ID>`, read its prior revision and `Discoveries` evidence before drafting the next revision.

### 2. Plan document contract

Write one `design`-role plan document per ticket (recommended location `docs/plans/<ID>-design.md`, matched by `roles.design` in `.execution-plan-integrity.json` — register the design document under `roles.design` so it is a configured authority). The document is the ticket's sole requirement authority and holds its lifecycle phase (the canonical register row stays `NOW` with no new register states):

```markdown
<!-- execution-role: design -->
# <Title>

Phase: planned
Revision: 1
Approval: pending

This is the authority for <ID>. The register alone orders work.
A requirement changes only by a dated amendment here and in `docs/execution-plan.md`.

## Frozen requirements

### REQ-XXX-1 — one observable assertion
One paragraph stating the assertion and its `{ path, anchor }` source.

## Decisions

### D1. <Decision question>
1. <Option A> (Recommended): <clear reason why this option wins; if a close call, say so>.
2. <Option B>: <trade-off or reason not chosen>.

## Assumptions

- <Belief the plan relies on> — Check: <how it is verified>. [spike-first: yes|no]

## Result criteria

- <Measurable quality threshold, sample input -> expected output, or `None — functional correctness only`.>

## Expected files

- `<repo-relative path>` — <purpose>

## Verification plan

- `REQ-XXX-1`: <command, test, or falsification check that fails if the assertion is false>

## Risks

- <Risk and mitigation>

## Non-goals

- <What the work deliberately does not do>

## Discoveries

None yet.
```

**Mandatory decision rule**: every numbered decision (`D1`, `D2`, ...) must present decision-ready options with concrete tradeoffs, **exactly one** marked `(Recommended)`, and a stated reason (with claims backed by evidence or labeled `measured`, `inferred`, or `guess`). "No clear winner" is never allowed — when two options are close, still pick one and state why it was a close call.

### 3. Discussion vs. yolo approval

- **Discuss mode (`gate.yolo === false`, default or `--discuss`)**:
  - Present the plan and walk through its decisions with the maintainer in plain text (numbered options with `1. ... (Recommended)` first; never invoke modal question prompts).
  - Wait for the maintainer to approve, amend, or reject.
  - On approval, update the plan document: set `Phase: approved`, `Approval: maintainer (YYYY-MM-DD)`, and `Locked YYYY-MM-DD`, insert or update the canonical register row in `docs/execution-plan.md` following its fixed skeleton (one `# Execution Plan`, optional `## Decisions in Force` only, `<!-- ordered-queue -->` for `DONE`/`NOW`/`QUEUED` and `<!-- deferred-backlog -->` for `DEFERRED` — never `OPEN`, never extra H2 bloat sections, never local paths or session scratch), and verify with `check-execution-plan.mjs --root <repo>` and `status.mjs --json` (confirming `requirements.status === "LOCKED"` and `ticketPlan.phase === "approved"`).
- **Yolo mode (`gate.yolo === true`, via `--yolo` or `workflow.yolo: true`)**:
  - Auto-approve the plan with no exception: take every `(Recommended)` option, mark each yolo-taken decision with `[approved by yolo]`, set `Phase: approved`, `Approval: yolo (YYYY-MM-DD)`, and `Locked YYYY-MM-DD`.
  - If the plan amends previously locked requirements, record a dated amendment in the plan document and in `docs/execution-plan.md` attributed to yolo so `verify` checks against the amended requirements and the maintainer can review every yolo decision afterward.

### 4. Plan revisions (`rethink` or `amendment`)

Running `/carapace plan <ID>` on a ticket that already has a plan creates the next revision without adding any new command:
- Increment `Revision:` (`1` -> `2`, etc.) and reset `Phase: planned`.
- Preserve the prior revision's evidence of what failed and why (from `Discoveries`), and present new options with a recommendation and reason for each decision.
- Follow the same discuss-or-yolo approval rule above.

### 5. Generated plans for audit fix steps

For an `app-slop-audit` fix step whose findings are already `accepted` in `vN-verdicts.json`, generate the plan directly from the accepted findings and their `doneWhen` conditions, set `Phase: approved` and `Approval: verdict (YYYY-MM-DD)` (with `Locked YYYY-MM-DD`), and proceed straight to `execute` without asking for a second approval.

## Mode: Update Plan (`/carapace update the plan`)

Use when turning a multi-turn discussion into plan documents and canonical register rows (also triggered by `update plan`, `update the execution plan`, and `lock in what we discussed`).

1. **Plan-only boundary**: edit only `docs/execution-plan.md`, `docs/plans/<ID>-design.md`, and `.execution-plan-integrity.json` (only if `roles.design` is missing). Never edit product code, tests, or `DONE` rows/proofs, and never execute or verify tickets during `update-plan`.
2. **Grounded extraction (no placeholders, no dropped items)**: re-read referenced files and symbols on disk before writing `REQ-*` IDs, `{ path, anchor }` sources, `Expected files`, and falsifiable `Verification plan` checks. Include a 1:1 coverage check in the reply mapping every discussed item to its ticket and `REQ-*` ID (or an explicit `Non-goal` or `DEFERRED` trigger).
3. **No silent approval**: if a discussed item still has an unsettled choice, stop and ask or write that ticket as `Phase: planned` (`Approval: pending`). Set `Phase: approved`, `Approval: maintainer (YYYY-MM-DD)`, and `Locked YYYY-MM-DD` only for items explicitly confirmed in the conversation (or under `gate.yolo === true` with `[approved by yolo]` attribution).
4. **Register safety**: append new rows as `QUEUED` when `NOW` is active (never displace an active `NOW` row); promote the first new row to `NOW` only when `NOW` is `IDLE` or `NONE`. Preserve the fixed canonical skeleton (one `# Execution Plan`, optional `## Decisions in Force`, bounded register, no `OPEN`).
5. **Post-write verification**: run `check-execution-plan.mjs --root <repo>` and `status.mjs --root <repo> --check`, and report exact tickets/REQs added, anything deferred or pending, and the checker output.
