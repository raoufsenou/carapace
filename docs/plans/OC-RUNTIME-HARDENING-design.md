<!-- execution-role: design -->
# Runtime Hardening for `status.mjs`, Worktree Auditor, and Config Parity

Phase: verified
Revision: 1
Approval: maintainer (2026-12-18)
Locked 2026-12-18

This is the authority for `OC-RUNTIME-HARDENING`. The register alone orders work.
A requirement changes only by a dated amendment here and in `docs/execution-plan.md`.

## Frozen requirements

### REQ-RH-1 — Structured `Discoveries` and `Decisions` parsing in `skills/carapace/assets/requirements.mjs`
`parseDiscoveryEntry` parses explicit structured class and status markers (such as leading `[gap|deviation|amendment|follow-up|rethink]` / `class:` tags and explicit `(open|unresolved|pending|resolved|closed|fixed|recorded|amended|queued|re-planned|done)` or table-column status tokens) rather than matching unanchored English words inside free prose, so a resolved discovery describing an `"open file handle"` never stays stuck as `open` and an unclassified bullet mentioning `"gap"` or `"rethink"` never silently passes as classified. `parseDesignDoc` counts only genuine decision options under `## Decisions` (top-level numbered items or option bullets, excluding nested metadata sub-bullets such as `  - Reason:`). Source: `{ path: "docs/plans/OC-RUNTIME-HARDENING-design.md", anchor: "REQ-RH-1" }`.

### REQ-RH-2 — Consistent preflight routing, `action.taskId` matching, and menu commands in `skills/carapace/assets/prompt.mjs`
`/carapace pause` and `/carapace clean up worktrees` are never self-blocked by unrelated mutating preflight conflicts (`interrupted-step`, `uncommitted-capability-change`, `lifecycle-migration-needed`, `legacy-canonical-path`), and any option advertised in bare `/carapace`'s menu executes without self-blocking. `interrupted-step` and `active-batch-worktrees` check the resolved `action.taskId` in addition to explicit command text so bare `/carapace execute` targeting `NOW` is not falsely blocked. Menu `plan` options emit valid commands (no trailing space in `'/carapace plan '` and no `/carapace` menu self-loop). `evaluatePromptConflicts` reuses `status.action` when present instead of recomputing `parsePromptAction`. Source: `{ path: "docs/plans/OC-RUNTIME-HARDENING-design.md", anchor: "REQ-RH-2" }`.

### REQ-RH-3 — Fail-safe local worktree auditor in `skills/carapace/assets/git.mjs`
`auditWorktrees()` excludes `canonicalPath(root)` so invoking `status.mjs` from inside a linked worktree never classifies the current checkout as stale, fails closed to `review-wip` whenever `git status --porcelain` inside a linked worktree exits non-zero or errors, and classifies any non-active-batch linked worktree with `untrackedCount > 0` as `review-wip` (never `safe-to-prune`), updating the existing `scratch.tmp` test expectation in `skills/carapace/assets/status.test.mjs`. Source: `{ path: "docs/plans/OC-RUNTIME-HARDENING-design.md", anchor: "REQ-RH-3" }`.

### REQ-RH-4 — Remove divergent fallback audit parser in `skills/carapace/assets/audit.mjs`
`readTargetAuditSummary` in `skills/carapace/assets/audit.mjs` relies exclusively on `checkRecords` from `skills/app-slop-audit/assets/checker/records.mjs` and deletes the 138-line divergent fallback parser for simplified fixtures. Any simplified audit fixtures in `skills/carapace/assets/status.test.mjs` are upgraded to valid `app-slop-audit` record fixtures. Source: `{ path: "docs/plans/OC-RUNTIME-HARDENING-design.md", anchor: "REQ-RH-4" }`.

### REQ-RH-5 — Deduplicate runtime helpers, single-pass design-doc loading, and `agents.panel` strictness
`readCarapaceStatus` in `skills/carapace/assets/core.mjs` loads design docs once per invocation and passes the parsed list into `readTicketPlan`, `detectLegacyDesignDocs`, and `readRequirementsBrief`; passes `rawGitState` cleanly to `resolveCapabilities` (removing duplicate `appProfile` augmentation); and shares task-ID/regex/batch helpers across `prompt.mjs`, `requirements.mjs`, `audit.mjs`, and `git.mjs` instead of duplicating `escapeRegExp`, `isFallbackTaskId`, `taskIdPattern`, and `Batch:` parsers. `execution-plan-integrity.schema.json` (`uniqueItems: true`), `check-execution-plan.mjs`, and `skills/execution-plan-integrity/scripts/artifact.mjs` reject duplicate `agents.panel.challengeModels` entries, and `resolveAgents` in `skills/carapace/assets/config.mjs` falls back cleanly to `{ challengeModels: [], enabled: false, source: "default" }` whenever `challengeModels` contains any invalid or duplicate entry rather than silently keeping a partial list. Source: `{ path: "docs/plans/OC-RUNTIME-HARDENING-design.md", anchor: "REQ-RH-5" }`.

## Decisions

### D1. Classifying merged linked worktrees that contain untracked files in `auditWorktrees()`
1. Classify `untrackedCount > 0` as `review-wip` (Recommended): fail-safe against data loss because brand-new uncommitted source files are untracked and `safe-to-prune` implies safe deletion; update the existing `scratch.tmp` test in `status.test.mjs`.
2. Keep `safe-to-prune` for untracked-only worktrees and only add a warning: risks deleting unsaved user work during cleanup.

### D2. Handling the divergent fallback audit parser in `skills/carapace/assets/audit.mjs`
1. Delete the 138-line fallback parser and migrate simplified test fixtures in `status.test.mjs` to valid `app-slop-audit` records (Recommended): establishes `records.mjs` as the sole parser of audit state and eliminates silent behavioral drift on retired principles, reopens, and regressions.
2. Keep the fallback parser and patch its divergences: preserves two competing parsers for the same format.

### D3. Handling partially malformed `agents.panel.challengeModels` arrays in `resolveAgents()`
1. Fall back the whole `panel` block to `{ challengeModels: [], enabled: false, source: "default" }` when any entry is invalid or duplicated (Recommended): matches `--check` strictness and avoids silently running a half-configured review panel.
2. Silently drop invalid entries and keep the remaining valid ones: hides typos in `status.mjs --json` while `--check` rejects the same file.

## Assumptions

- Existing tests in `skills/carapace/assets/status.test.mjs` include simplified `docs/audit/` fixtures that rely on `audit.mjs`'s fallback path and will need valid `config.json` / `v<N>.json` headers — Check: delete fallback and run `node --test skills/carapace/assets/status.test.mjs`. [spike-first: yes]
- Updating `skills/execution-plan-integrity/assets/execution-plan-integrity.schema.json` and `check-execution-plan.mjs` requires updating `ARTIFACT_SHA256` in `skills/execution-plan-integrity/scripts/artifact.mjs` — Check: run `node skills/execution-plan-integrity/scripts/validate.mjs`. [spike-first: no]

## Result criteria

- Repro cases for prose `"open"` in a resolved discovery, prose `"gap"` in an unclassified discovery, nested decision sub-bullets, `/carapace pause` and `/carapace clean up worktrees` under `interrupted-step` / `uncommitted-capability-change`, bare `/carapace execute` with linked worktrees, running `status.mjs` from inside a linked worktree, untracked files in a merged worktree, and duplicate `challengeModels` all pass deterministic unit tests.
- `skills/carapace/assets/audit.mjs` contains no fallback JSON re-parser outside `checkRecords`.
- `loadDesignDocs` runs at most once per `readCarapaceStatus()` call.
- `node scripts/verify.mjs` exits `0` with all suites, skill validation, and execution-plan checks passing.

## Expected files

- `skills/carapace/assets/requirements.mjs` — Structured discovery/decision parsing, accept pre-loaded `docs`, remove duplicate helpers/batch parser
- `skills/carapace/assets/prompt.mjs` — Fix `pause`/`cleanup` conflict exemptions, `action.taskId` matching, `plan` menu commands, reuse `status.action`
- `skills/carapace/assets/git.mjs` — Exclude current `root` in `auditWorktrees()`, fail closed on git status error, bucket `untrackedCount > 0` as `review-wip`
- `skills/carapace/assets/audit.mjs` — Remove 138-line fallback parser, use shared regex helper
- `skills/carapace/assets/core.mjs` — Single `loadDesignDocs` pass, clean `gitState` handoff to `resolveCapabilities`
- `skills/carapace/assets/config.mjs` — Strict `resolveAgents` fallback on invalid/duplicate `challengeModels`
- `skills/carapace/assets/status.test.mjs` — Regression tests for all runtime fixes and canonicalized audit fixtures
- `skills/execution-plan-integrity/assets/execution-plan-integrity.schema.json` — Add `uniqueItems: true` on `agents.panel.challengeModels`
- `skills/execution-plan-integrity/assets/checker/check-execution-plan.mjs` — Reject duplicate `agents.panel.challengeModels`
- `skills/execution-plan-integrity/scripts/artifact.mjs` — Synchronize `ARTIFACT_SHA256`
- `skills/execution-plan-integrity/tests/config.test.mjs` — Duplicate `challengeModels` schema + checker parity tests

## Verification plan

- `REQ-RH-1`: `node --test skills/carapace/assets/status.test.mjs` verifying structured discovery class/status parsing (including `"open"` in resolved prose and `"gap"` in unclassified prose) and nested decision sub-bullets.
- `REQ-RH-2`: `node --test skills/carapace/assets/status.test.mjs` asserting `preflight.hasConflict === false` for `/carapace pause` and `/carapace clean up worktrees` during `interrupted-step` / `uncommitted-capability-change`, bare `/carapace execute`, and clean menu commands.
- `REQ-RH-3`: `node --test skills/carapace/assets/status.test.mjs` temp-git-repo tests running `readCarapaceStatus` from inside a linked worktree, with untracked files (`review-wip`), and simulating git status failure (`review-wip`).
- `REQ-RH-4`: `node --test skills/carapace/assets/status.test.mjs` after removing the fallback parser in `audit.mjs`.
- `REQ-RH-5`: `node --test skills/execution-plan-integrity/tests/config.test.mjs`, `node skills/execution-plan-integrity/scripts/validate.mjs`, `node --test skills/carapace/assets/status.test.mjs`, and `node scripts/verify.mjs`.

## Risks

- Tightening `parseDiscoveryEntry` could reject informal discovery bullets in existing tests or docs — Mitigation: support explicit `[class]`, `class: <kind>`, `(status)`, and pipe-table columns used by `references/plan.md`, `references/execute.md`, and existing tests.
- Removing `audit.mjs` fallback parser could expose simplified fixtures across `status.test.mjs` — Mitigation: upgrade all test fixtures to minimal valid `app-slop-audit` `config.json` + `v<N>.json` headers in the same pass.

## Non-goals

- Deleting `hooks/`, `types/`, or `scripts/check-live-tools-guard.mjs` (owned by `OC-NATIVE-CLEANUP`).
- Changing `agents/carapace-*.md`, `scripts/install.mjs`, or playbook docs (owned by `OC-NATIVE-CLEANUP`).
- Running live `scripts/install.mjs --replace` against user home directories or committing without authorization.

## Discoveries

- **2026-12-18 (`deviation`, recorded)**: Consolidated the enhanced `applies`-clause batch member extractor into `skills/carapace/assets/batch.mjs` so `requirements.mjs`, `proofs.mjs`, and `fanout.mjs` share one helper instead of duplicating `batchMembersOf`.
