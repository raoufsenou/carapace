<!-- execution-role: design -->
# Add Plain-English `/carapace update the plan` Workflow

Phase: verified
Revision: 1
Approval: maintainer (2026-12-19)
Locked 2026-12-19

This is the authority for `OC-PLAN-UPDATE-WORKFLOW`. The register alone orders work.
A requirement changes only by a dated amendment here and in `docs/execution-plan.md`.

## Frozen requirements

### REQ-PU-1 — Route plain-English `update the plan` prompts with targeted preflight exemptions
Extend `skills/carapace/assets/prompt.mjs` (`parsePromptAction` and `evaluatePromptConflicts`) so phrases asking to lock a multi-turn discussion into the plan (including `update the plan`, `update plan`, `update the execution plan`, and `lock in what we discussed`) parse to `action.kind = 'update-plan'` (`taskId: null`):
1. Exempt `update-plan` from `active-now-task` (new rows are appended as `QUEUED` after `NOW`) and `undecided-audit-findings` (planning tickets does not apply fixes or start an audit).
2. Keep `uninitialized-git-subdirectory`, `legacy-canonical-path`, `unmigrated-queue`, `lifecycle-migration-needed`, `uncommitted-capability-change`, and `interrupted-step` active for `update-plan` so it never writes into an unmigrated or inconsistent register.
3. Preserve existing routing for `plan <ID>`, `lock in the requirements for <ID>`, `execute`, `verify`, `run`, `audit`, `decide`, `help`, `journey`, `unslop`, `sharpen`, `challenge`, `pause`, and `cleanup`. Source: `{ path: "docs/plans/OC-PLAN-UPDATE-WORKFLOW-design.md", anchor: "REQ-PU-1" }`.

### REQ-PU-2 — Define the anti-shortcut `Update Plan` contract in `skills/carapace/references/plan.md`
Add a compact `## Mode: Update Plan (/carapace update the plan)` section to `skills/carapace/references/plan.md` enforcing five verifiable rules:
1. **Plan-only boundary**: edit only `docs/execution-plan.md`, `docs/plans/<ID>-design.md`, and `.execution-plan-integrity.json` (only if `roles.design` is missing). Never edit product code, tests, or `DONE` rows/proofs, and never execute or verify tickets during `update-plan`.
2. **Grounded extraction (no placeholders, no dropped items)**: re-read referenced files and symbols on disk before writing `REQ-*` IDs, `{ path, anchor }` sources, `Expected files`, and falsifiable `Verification plan` checks. Include a 1:1 coverage check in the reply mapping every discussed item to its ticket and `REQ-*` ID (or an explicit `Non-goal` or `DEFERRED` trigger).
3. **No silent approval**: if a discussed item still has an unsettled choice, stop and ask or write that ticket as `Phase: planned` (`Approval: pending`). Set `Phase: approved`, `Approval: maintainer (YYYY-MM-DD)`, and `Locked YYYY-MM-DD` only for items explicitly confirmed in the conversation (or under `gate.yolo === true` with `[approved by yolo]` attribution).
4. **Register safety**: append new rows as `QUEUED` when `NOW` is active (never displace an active `NOW` row); promote the first new row to `NOW` only when `NOW` is `IDLE` or `NONE`. Preserve the fixed canonical skeleton (one `# Execution Plan`, optional `## Decisions in Force`, bounded register, no `OPEN`).
5. **Post-write verification**: run `check-execution-plan.mjs --root <repo>` and `status.mjs --root <repo> --check`, and report exact tickets/REQs added, anything deferred or pending, and the checker output. Source: `{ path: "docs/plans/OC-PLAN-UPDATE-WORKFLOW-design.md", anchor: "REQ-PU-2" }`.

### REQ-PU-3 — Wire `SKILL.md` and `help.md` without adding a slash command or reference file
Update `skills/carapace/SKILL.md` (keeping it `<= 160` lines) to list the plain-English `update the plan` / `lock in what we discussed` trigger routing to `references/plan.md`, and add one intent row to `skills/carapace/references/help.md`. Add zero standalone slash commands and zero new reference files. Source: `{ path: "docs/plans/OC-PLAN-UPDATE-WORKFLOW-design.md", anchor: "REQ-PU-3" }`.

### REQ-PU-4 — Add unit and contract tests covering `update-plan`
Add tests in `skills/carapace/assets/status.test.mjs` proving `parsePromptAction` returns `action.kind === 'update-plan'` for all target phrases, `evaluatePromptConflicts` exempts `update-plan` from `active-now-task` and `undecided-audit-findings`, and still blocks `update-plan` on `lifecycle-migration-needed` and `uninitialized-git-subdirectory`. Add contract tests in `skills/carapace/references.test.mjs` verifying the new `plan.md` section, `SKILL.md` trigger and line budget, and `help.md` row. Source: `{ path: "docs/plans/OC-PLAN-UPDATE-WORKFLOW-design.md", anchor: "REQ-PU-4" }`.

## Decisions

### D1. Packaging of `/carapace update the plan`
1. Fold into `skills/carapace/references/plan.md` plus a plain-English trigger in `prompt.mjs` (Recommended): matches `D-OPENCODE-PSTACK-ADOPTION`'s zero-new-slash-command rule and keeps plan-authoring rules in one home.
2. Add a separate `references/update-plan.md` file or new slash command: splits plan-contract guidance across two files and expands the documented command surface unnecessarily.

### D2. Approval behavior when items in a discussion are unsettled
1. Mark `Phase: approved` only for explicitly confirmed items; stop or leave unsettled items `Phase: planned` with `Approval: pending` (Recommended): enforces honest approval without blocking capture of already-settled tickets.
2. Auto-approve the whole batch under discuss mode: silently assumes maintainer consent on unresolved choices.

## Assumptions

- `skills/carapace/assets/prompt.mjs` currently parses `"update the plan"`, `"update plan"`, `"update the execution plan"`, and `"lock in what we discussed"` as `{ kind: 'prompt', taskId: null }` — Check: observed via `readCarapaceStatus` on 2026-12-19. [spike-first: no]
- `skills/carapace/SKILL.md` is 130 lines and has headroom under the 160-line cap — Check: verified via `wc -l` and `references.test.mjs`. [spike-first: no]

## Result criteria

- `status.mjs --json --prompt "update the plan"` returns `action: { kind: "update-plan", taskId: null }` with `preflight.hasConflict: false` when `NOW` is active and no migration/git/interrupted conflict exists.
- `status.mjs --json --prompt "update the plan"` still returns `lifecycle-migration-needed` on an unmigrated repo and `uninitialized-git-subdirectory` in an uninitialized subdirectory.
- `skills/carapace/references/plan.md` documents all five `REQ-PU-2` rules without profanity or vague prose.
- `node scripts/verify.mjs` exits `0`.

## Expected files

- `skills/carapace/assets/prompt.mjs` — Parse `update-plan` and apply targeted preflight exemptions
- `skills/carapace/references/plan.md` — Add `## Mode: Update Plan (/carapace update the plan)` section
- `skills/carapace/SKILL.md` — Add `update the plan` plain-English trigger line
- `skills/carapace/references/help.md` — Add one routing table row for `update the plan`
- `skills/carapace/assets/status.test.mjs` — Unit tests for `update-plan` routing and conflict exemptions/blocks
- `skills/carapace/references.test.mjs` — Contract tests for `plan.md`, `SKILL.md`, and `help.md`

## Verification plan

- `REQ-PU-1`, `REQ-PU-4`: `node --test skills/carapace/assets/status.test.mjs` exercises all target phrases, exemptions (`active-now-task`, `undecided-audit-findings`), and retained blocks (`lifecycle-migration-needed`, `uninitialized-git-subdirectory`).
- `REQ-PU-2`, `REQ-PU-3`, `REQ-PU-4`: `node --test skills/carapace/references.test.mjs` confirms `plan.md`, `SKILL.md` (`<= 160` lines), and `help.md` wiring.
- Full floor: `node scripts/verify.mjs` exits `0`.

## Risks

- Over-broad trigger regex matching ordinary prompts like `"update the plan viewer CSS"` — Mitigation: anchor `update-plan` to exact whole-intent phrases (`^(?:update\s+(?:the\s+)?(?:execution\s+)?plan|lock\s+in\s+(?:the\s+)?(?:requirements\s+)?(?:from\s+)?what\s+we\s+discussed)(?:\s*[.!:]|\s*$|\s+(?:with|for|from)\b)/i` or tight equivalent) and test non-matching prompts in `status.test.mjs`.

## Non-goals

- Adding a standalone slash command beyond `/carapace` or creating a new reference file.
- Allowing `update-plan` to edit product code, modify `DONE` rows/proofs, or run `execute`/`verify`.
- Running live `scripts/install.mjs --replace` or committing without authorization.

## Discoveries

None yet.
