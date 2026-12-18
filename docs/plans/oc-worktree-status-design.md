<!-- execution-role: design -->
# Local-Only Worktree Audit, Safe Cleanup, and Help / Plain-English Routing in `status.mjs`

Phase: verified
Revision: 1
Approval: maintainer (2026-12-18)
Locked 2026-12-18

This is the authority for `OC-WORKTREE-AUDIT-STATUS`. The register alone orders work.
A requirement changes only by a dated amendment here and in `docs/execution-plan.md`.

## Frozen requirements

### REQ-WAS-1 — Local-only worktree auditor in `skills/carapace/assets/git.mjs`
Add a zero-dependency Node ESM worktree audit function in `skills/carapace/assets/git.mjs` that inspects every non-main linked worktree from `git worktree list --porcelain` without ever running `git fetch`, `git pull`, or `git push`. For each linked worktree, it classifies: `path`, `branch`, `inActiveBatch` (cross-referenced against active `Batch:` rows), `merged` (local check against `HEAD` / base ref), `trackedDirtyCount` (`wip`), `untrackedCount` (`scratch`), and suggested `bucket` (`active-batch`, `safe-to-prune`, `review-wip`, or `review-unmerged`). Source: `{ path: "docs/plans/oc-worktree-status-design.md", anchor: "REQ-WAS-1" }`.

### REQ-WAS-2 — Surface stale worktree cleanup and paused checkpoints in `status.mjs` & bare `/carapace` menu
`skills/carapace/assets/core.mjs` and `skills/carapace/assets/prompt.mjs` expose `gitState.worktreeAudit` in `status.mjs --json`. Whenever non-active linked worktrees exist (e.g. `safe-to-prune`, `review-wip`, or `review-unmerged`), bare `/carapace` surfaces a human-gated cleanup option (`Clean up stale worktrees`) in its plain-text numbered menu without ever deleting worktrees automatically. Source: `{ path: "docs/plans/oc-worktree-status-design.md", anchor: "REQ-WAS-2" }`.

### REQ-WAS-3 — Deterministic action routing for `help` and plain-English triggers in `prompt.mjs`
`skills/carapace/assets/prompt.mjs` recognizes:
- `help` / `help <question>` -> `action.kind = "help"` (read-only; never blocked by mutating preflight conflicts such as `uncommitted-capability-change`, active `NOW`, or undecided audits).
- Plain-English cleanup (`clean up worktrees`, `prune worktrees`, `worktree cleanup`) -> `action.kind = "cleanup"`.
- Plain-English pause (`pause`, `pause safely`) -> `action.kind = "pause"`.
- Plain-English sharpen/reframe (`sharpen ...`, `reframe ...`) -> `action.kind = "sharpen"` (read-only).
- Plain-English standalone challenge/blast-radius (`challenge ...`, `blast radius ...`, `what could this break ...`) -> `action.kind = "challenge"` (read-only).
Read-only actions (`help`, `sharpen`, `challenge`, bare `verify`) never raise mutating preflight conflicts. Source: `{ path: "docs/plans/oc-worktree-status-design.md", anchor: "REQ-WAS-3" }`.

### REQ-WAS-4 — Full temp-repo unit tests and root verification pass
`skills/carapace/assets/status.test.mjs` covers the worktree auditor against real temporary git repositories (clean merged worktree -> `safe-to-prune`, dirty tracked worktree -> `review-wip`, unmerged clean worktree -> `review-unmerged`, active `Batch:` worktree -> `active-batch`, confirming zero network/fetch calls), menu surfacing, and all new `action.kind` routes + read-only conflict exemptions. `node scripts/verify.mjs` passes completely. Source: `{ path: "docs/plans/oc-worktree-status-design.md", anchor: "REQ-WAS-4" }`.

## Decisions

### D1. Implementing worktree audit in Node ESM vs porting `worktree-audit.sh`
1. Implement local-only audit directly in `skills/carapace/assets/git.mjs` using zero-dependency Node ESM (Recommended): integrates natively into `status.mjs --json` and bare `/carapace`, requires no `bash`/`jq`, never calls `git fetch`, and works across platforms.
2. Copy `resources/pstack/skills/poteto-mode/scripts/worktree-audit.sh`: depends on `jq`, Cursor transcript paths, and automatic `git fetch origin` (violating Carapace invariants).

### D2. Preflight behavior for read-only actions (`help`, `sharpen`, `challenge`)
1. Exempt `help`, `sharpen`, and `challenge` from mutating preflight conflicts just like bare `verify` (Recommended): users specifically run `help`, `sharpen`, or `challenge` when a repo is mid-flight or dirty and should never be blocked from read-only inspection.
2. Apply mutating conflict checks to all prompts: blocks `/carapace help` right when the user needs it most (e.g. during an active conflict or interrupted step).

## Assumptions

- `git branch --merged HEAD` or `git merge-base --is-ancestor <branch> HEAD` accurately detects local merge status in temporary git test repos without any remote configured — Check: verify in a temp git repo test in `status.test.mjs`. [spike-first: yes]

## Result criteria

- `status.mjs --root <repo> --json` reports accurate `gitState.worktreeAudit` classifications on real temp git repos with linked `.worktree/` worktrees.
- `/carapace help`, `/carapace sharpen ...`, and `/carapace what could this break` resolve to their exact read-only `action.kind` with `preflight.hasConflict === false` even when `NOW` is active or dirty.
- `node scripts/verify.mjs` passes all suites with zero regressions.

## Expected files

- `skills/carapace/assets/git.mjs` — Local-only `auditWorktrees()` classifier
- `skills/carapace/assets/core.mjs` — Wire `worktreeAudit` into `gitState`
- `skills/carapace/assets/prompt.mjs` — Route `help`, `cleanup`, `pause`, `sharpen`, `challenge`, read-only exemptions, and stale-worktree menu option
- `skills/carapace/assets/status.test.mjs` — Temp-repo worktree audit tests, routing tests, and conflict-exemption tests
- `skills/carapace/references/run.md` — Document safe human-gated worktree cleanup rules

## Verification plan

- `REQ-WAS-1`: `skills/carapace/assets/status.test.mjs` real temp-git-repo fixture tests for all 4 worktree buckets (`active-batch`, `safe-to-prune`, `review-wip`, `review-unmerged`).
- `REQ-WAS-2`: `skills/carapace/assets/status.test.mjs` assertions that stale worktrees surface in `options` without auto-deletion.
- `REQ-WAS-3`: `skills/carapace/assets/status.test.mjs` assertions for `help`, `cleanup`, `pause`, `sharpen`, and `challenge` routing and read-only preflight exemptions.
- `REQ-WAS-4`: `node scripts/verify.mjs` exits `0`.

## Risks

- False-positive `safe-to-prune` classification on a detached HEAD or active batch worktree could mislead cleanup — Mitigation: treat detached HEADs with unmerged commits or any path matching an active `Batch:` row conservatively (`active-batch` or `review-unmerged`), and require explicit maintainer confirmation before removing any worktree.

## Non-goals

- Automatic deletion of worktrees, branches, Xcode simulators, or OS/package caches.
- Running `git fetch`, `gh pr list`, or scanning harness chat transcripts.

## Discoveries

- **2026-12-18 (`deviation`, recorded)**: Added a contract test in `skills/carapace/references.test.mjs` alongside `skills/carapace/references/run.md` to assert that `worktreeAudit`, all four buckets, the no-`git fetch` rule, and explicit confirmation gating stay documented.
