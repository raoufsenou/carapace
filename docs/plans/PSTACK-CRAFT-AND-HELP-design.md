<!-- execution-role: design -->
# Pstack Craft Playbooks, Principles, Verification Rigor, and `/carapace help`

Phase: verified
Revision: 1
Approval: maintainer (2026-12-18)
Locked 2026-12-18

This is the authority for `PSTACK-CRAFT-AND-HELP`. The register alone orders work.
A requirement changes only by a dated amendment here and in `docs/execution-plan.md`.

## Frozen requirements

### REQ-PCH-1 — Add read-only `/carapace help [question]` router without exploding commands
`skills/carapace/SKILL.md` and `skills/carapace/references/help.md` add `/carapace help [question]` as the sole new documented action (no separate slash commands). It is strictly read-only, inspects live repo state via `status.mjs --json`, explains which existing Carapace workflow or internal craft playbook fits the user's goal, and hands back one copy-ready `/carapace ...` prompt without mutating files or starting work. Source: `{ path: "docs/plans/PSTACK-CRAFT-AND-HELP-design.md", anchor: "REQ-PCH-1" }`.

### REQ-PCH-2 — Add task-shaped craft playbooks, curated principles, TS discipline, and technical writing
Add focused on-demand references under `skills/carapace/references/`:
- `craft-playbooks.md`: Bug fix (scientific binary-search repro + optional failing-test-first TDD), Feature (`architect` two-shape sketch + seam decomposition), Refactoring (characterization pin + behavior-preserving moves + reader-load check), Perf issue & Hillclimb (7 perf mantras + frozen harness + `benchmark-checklist` 7 vetting questions), Runtime & Trace Forensics (live CPU/heap/CDP capture and SQLite-queried profiling artifacts), Visual parity (frozen pixel-diff baseline + anti-shortcut clauses), Figure-it-out (large cross-cutting migrations with baseline-first harness and `VERIFIED / NOT VERIFIED / INCONCLUSIVE` verdicts), and Prototype (isolated scratch-dir throwaway sketches for empirical/visual forks).
- `principles.md`: Distilled non-overlapping engineering principles (`Laziness Protocol`, `Foundational Thinking`, `Redesign from First Principles`, `Attack the Premise`, `Subtract Before You Add`, `Minimize Reader Load`, `Model the Domain`, `Boundary Discipline`, `Type System Discipline`, `Make Operations Idempotent`, `Migrate Callers Then Delete Legacy APIs`, `Fix Root Causes`, `Test Behavior Not Implementation`, `Encode Lessons in Structure`).
- `typescript-best-practices.md`: Concrete TS rules (discriminated unions, verified branded types, constructive modeling, `unknown` over `any`, no `as` casts, `satisfies`, `never` exhaustiveness, boundary schema parsing, schema-derived types).
- `technical-writing.md`: Diátaxis mode separation + concise developer style + unslopped, evidence-labeled prose rules for `DOCUMENTATION` tickets, PR briefings, and reports.
- `sharpen.md`: Read-only prompt deepening (`sharpen`) & domain-term reframing (`reframe`) triggered via plain English (`/carapace sharpen <rough idea>`) before planning fuzzy work.
Source: `{ path: "docs/plans/PSTACK-CRAFT-AND-HELP-design.md", anchor: "REQ-PCH-2" }`.

### REQ-PCH-3 — Upgrade `plan.md`, `execute.md`, `verify.md`, `run.md`, `setup.md`, and `decide.md`
Wire the ported craft mechanics directly into Carapace's existing lifecycle without adding new mandatory commands:
- `plan.md`: `architect` two-shape sketch for boundary-crossing tickets, `why` git-history citation (marking inferences), candor (`No is an acceptable answer`), decision-ready options, and craft-playbook selection.
- `execute.md`: Auto-follow the ticket's craft playbook, scratch-dir `prototype` mechanics for `spike-first: yes`, `Attack the Premise` rule after 2 failed fixes sharing one premise, uncommitted-safe pause checkpoint + cold-start session pickup without redoing verified work (never auto-committing `wip:`), and concise goal restatement.
- `verify.md`: Proof-only adversarial challenge (`interrogate` — only findings proven by an actual run survive; uses `agents.panel.challengeModels` when delegated & configured), 5-rung `blast-radius` certainty ladder proving "the one fact it's safe because of" (target rung 4+), `benchmark-checklist` vetting when `Result criteria` includes perf metrics, comment/lint-suppression keep-list check, SHA-echo & `git patch-id` rebase survival check, and fresh subagents by default on retries.
- `setup.md`: Optional project-local verification harness & user-POV feature map bootstrap (`Launch`, `Doctor`, `Drive`, `Evidence`, `Cleanup`, proven end-to-end once without cleanup deleting proof artifacts).
- `decide.md` & `SKILL.md`: Plain-text numbered menus, decision-ready summaries, evidence-or-label claims (`measured`, `inferred`, `guess`), and unslopped close replies.
Source: `{ path: "docs/plans/PSTACK-CRAFT-AND-HELP-design.md", anchor: "REQ-PCH-3" }`.

### REQ-PCH-4 — Add `worker.md` scope-bar discipline to `agents/carapace-*.md`
Update `agents/carapace-{fable,heavy,careful,medium,light}.md` with two concise scope rules adapted from pstack's `worker.md`: (1) the bar in the brief is the whole bar — add no extra check, gate, or review round above it; (2) hold or block only for a failing check at this head or a real user-facing bug, reporting pre-existing base problems in one line without derailing the ticket. Source: `{ path: "docs/plans/PSTACK-CRAFT-AND-HELP-design.md", anchor: "REQ-PCH-4" }`.

## Decisions

### D1. Keeping commands minimal while porting pstack depth
1. Add only `/carapace help` as a new documented action and wire every other capability automatically into `plan`/`execute`/`verify`/`setup` or plain-English dispatch (Recommended): prevents command-memorization fatigue while giving full access to pstack's engineering rigor.
2. Expose each pstack skill (`sharpen`, `challenge`, `pause`, `harness`, `pr`, etc.) as its own documented subcommand: forces users to memorize a large command table and contradicts Carapace's single-entry UX.

### D2. Organizing the new reference material
1. Split into concise, one-level-deep on-demand references (`help.md`, `craft-playbooks.md`, `principles.md`, `typescript-best-practices.md`, `technical-writing.md`, `sharpen.md`) loaded only when relevant (Recommended): keeps `SKILL.md` short and avoids bloating routine context windows (honoring `Guard the Context Window` and `no-prose`).
2. Inline all playbooks and principles into `skills/carapace/SKILL.md`: blows up every turn's base prompt size.

## Assumptions

- `scripts/install.mjs` installs all files inside `skills/carapace/references/` recursively without needing an explicit allowlist update — Check: inspect `SKILL_PARTS` and `collect()` in `scripts/install.mjs`. [spike-first: no]

## Result criteria

- `skills/carapace/SKILL.md` stays concise (<= 160 lines) while routing cleanly to all new on-demand references.
- Every new reference file is linked from `SKILL.md` or its parent phase reference and verified by `skills/carapace/references.test.mjs`.
- `node scripts/verify.mjs` passes with zero errors.

## Expected files

- `skills/carapace/SKILL.md` — Add `/carapace help` dispatch, plain-English routing notes, unslopped close rules
- `skills/carapace/references/help.md` — Read-only help & prompt-generator guide
- `skills/carapace/references/craft-playbooks.md` — Task-shaped craft playbooks + `benchmark-checklist`
- `skills/carapace/references/principles.md` — Curated non-overlapping engineering principles
- `skills/carapace/references/typescript-best-practices.md` — Concrete TypeScript rules
- `skills/carapace/references/technical-writing.md` — Diátaxis + concise technical writing standard
- `skills/carapace/references/sharpen.md` — Prompt deepening & domain reframing guide
- `skills/carapace/references/{plan,execute,verify,run,setup,decide}.md` — Integrate craft, proof-only challenge, blast-radius, pause/pickup, harness bootstrap
- `agents/carapace-{fable,heavy,careful,medium,light}.md` — Add `worker.md` scope-bar rules
- `skills/carapace/references.test.mjs` — Contract tests covering all new references and rules

## Verification plan

- `REQ-PCH-1`: `skills/carapace/references.test.mjs` asserting `/carapace help` read-only contract and `references/help.md` wiring.
- `REQ-PCH-2`: `skills/carapace/references.test.mjs` asserting presence and required sections of `craft-playbooks.md`, `principles.md`, `typescript-best-practices.md`, `technical-writing.md`, and `sharpen.md`.
- `REQ-PCH-3`: `skills/carapace/references.test.mjs` asserting `architect`, `why`, candor, `prototype`, `Attack the Premise`, uncommitted pause/pickup, `interrogate`, 5-rung `blast-radius`, `benchmark-checklist`, `git patch-id`, and `setup` verification harness rules across the phase references.
- `REQ-PCH-4`: `skills/carapace/references.test.mjs` and `scripts/install.test.mjs` asserting `worker.md` scope rules survive OpenCode agent transformation.

## Risks

- Over-long prose in references could dilute agent adherence — Mitigation: keep every reference tight, imperative, and non-duplicative (no repeating what checkers already enforce).

## Non-goals

- Adding standalone slash commands beyond `/carapace` (no `/poteto-mode`, `/sharpen`, `/how`, `/why`, `/teach`, `/bro`, `/babysit`, `/shipping`, `/reflect`, `/no-prose`, `/make-bot-ui`).
- Adding a `comment-sicko` persona subagent or Cursor-only automations (`benny`).
- Porting TLA+ / Lean 4 formal verification or `statechart`.

## Discoveries

- **2026-12-18 (`deviation`, recorded)**: Updated `scripts/install.test.mjs` (already listed in `## Verification plan` for `REQ-PCH-4`, though omitted from `## Expected files`) to assert both `worker.md` scope-bar rules survive OpenCode V2 agent transformation.
