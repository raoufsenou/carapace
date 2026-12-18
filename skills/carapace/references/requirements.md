# Locking requirements (folded into `/carapace plan <ID>`)

> This reference is loaded from `skills/carapace/SKILL.md`. The root invariants and harness rules still apply.

Requirements locking is now part of **`references/plan.md`** (`/carapace plan <ID>`): approving a ticket's plan document is what locks its requirements. The older phrasing `/carapace lock in the requirements for <ID>` still routes directly to `/carapace plan <ID>`.

In discuss mode (`gate.yolo === false`, the default), `plan <ID>` always stops for the maintainer to review decisions one at a time. In yolo mode (`gate.yolo === true`), the plan — including any dated amendment to previously locked requirements — is auto-approved and attributed to yolo so the maintainer can review every yolo decision afterward.

## 1. Research before drafting

Read the canonical task boundary, the decisions and design-role documents named in `.execution-plan-integrity.json` `roles`, accepted `app-slop-audit` findings and verdicts, explicit non-goals, and the current definitions of the interfaces the work will touch. Under delegation (`gate.inline === false`), you may spawn `carapace-advisor` for the read-only survey; under inline execution (`gate.inline === true`, the default), do the survey yourself with no subagent spawn. If two authorities conflict, stop and present the conflict; do not choose the convenient reading.

## 2. Draft, then stop

Present a compact draft with:

- one stable `REQ-…` id per independently falsifiable assertion, with one-line statements;
- the authoritative source for each requirement (`{ path, anchor }`);
- explicit non-goals and compatibility decisions;
- a proposed verification that could fail if the assertion were false;
- the proposed canonical register rows (order, ID, kind, state, work boundary, evidence), with the first executable row as `NOW` and the rest `QUEUED`.

Then wait. The maintainer may approve, amend, or reject. Write nothing until approval.

## 3. On approval, write the authority and the tickets

Write a `design`-role document in the project, marked `<!-- execution-role: design -->`, following the shape the status inspector can extract:

```markdown
<!-- execution-role: design -->
# <Title>

Phase: approved
Revision: 1
Approval: maintainer (YYYY-MM-DD)
Locked YYYY-MM-DD from the maintainer's direction during <TASK-ID>.

This is the authority for <TASK-ID>. The register alone orders work.
A requirement changes only by a dated amendment here and in `docs/execution-plan.md`.

## Frozen requirements

### REQ-XXX-1 — one observable assertion
One paragraph stating the assertion.

## Decisions

### D1. <Decision question>
1. <Option A> (Recommended): <clear reason>.
2. <Option B>: <trade-off>.

## Assumptions

- <Belief the plan relies on> — Check: <how it is verified>. [spike-first: yes|no]

## Result criteria

- <Measurable quality threshold or `None — functional correctness only`.>

## Non-goals

- What the work deliberately does not do.

## Discoveries

None yet.
```

Add the dated amendment to `## Decisions in Force` in `docs/execution-plan.md` (or `docs/decisions.md` if the repo keeps decisions there) when a requirement changes. Insert the approved rows into the single bounded canonical register (`<!-- execution-register:start/end -->` in `docs/execution-plan.md`) using `<!-- ordered-queue -->` for `DONE`/`NOW`/`QUEUED` and `<!-- deferred-backlog -->` for `DEFERRED` — never `OPEN`, never extra H2 bloat sections, never a second table or parallel queue. Register the design document under `roles.design` in `.execution-plan-integrity.json` so it is a configured authority.

Run `node <carapace-skill-path>/../execution-plan-integrity/assets/checker/check-execution-plan.mjs --root <repo>` and re-run `status.mjs --json`. The new `requirements` field must report `LOCKED` with the expected REQ ids before any `run`.

## 4. Reuse at closure

The closure proof must reuse the same REQ ids and `{ path, anchor }` sources from the locked brief. Never invent a new requirement list after implementation, and never derive it from what happened to be built. If the maintainer amends a requirement, record the dated amendment before closing and cite it.
