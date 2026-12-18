<!-- execution-role: design -->
# Native OpenCode V2 Agents, Dedicated Challenger, Dead-Code Cut, and Playbook Alignment

Phase: verified
Revision: 1
Approval: maintainer (2026-12-18)
Locked 2026-12-18

This is the authority for `OC-NATIVE-CLEANUP`. The register alone orders work.
A requirement changes only by a dated amendment here and in `docs/execution-plan.md`.

## Frozen requirements

### REQ-NC-1 — Delete orphaned Claude/Codex files and supersede affected historical proof
Delete the orphaned Claude Code plugin and dead guard artifacts: `hooks/` (`hooks.json`, `register.tsx`, and all `hooks/*.test.ts(x)`), `types/index.d.ts`, broken `scripts/check-live-tools-guard.mjs`, and unused `skills/carapace/agents/openai.yaml`. When `OC-NATIVE-CLEANUP` closes, its closure proof lists `"supersedes": ["RW-HOOKS-INSTALL"]` so `check-execution-plan.mjs --root .` passes without mutating historical `DONE` proofs. Source: `{ path: "docs/plans/OC-NATIVE-CLEANUP-design.md", anchor: "REQ-NC-1" }`.

### REQ-NC-2 — Author `agents/carapace-*.md` natively in OpenCode V2 format and strip leaked terminology
Per the 2026-12-18 amendment to `D-MODEL-INHERIT` (`REQ-MI-1` and `REQ-OC-4`), all source files in `agents/carapace-*.md` are authored directly in OpenCode V2 frontmatter (`description`, `mode: subagent`, and V2 `permissions` denying `subagent` on all agents plus `edit` on read-only agents) with no `name:`, `model:`, or `tools:` frontmatter fields so every standard subagent inherits the orchestrator session model natively in OpenCode. Remove all remaining Claude-era prose (`via frontmatter model: inherit`, `tools allowlist excludes Agent`, `carapace:*`) and remove all leaked `worker.md` references from `agents/carapace-*.md` and `skills/app-slop-audit/references/fixing.md`. Source: `{ path: "docs/plans/OC-NATIVE-CLEANUP-design.md", anchor: "REQ-NC-2" }`.

### REQ-NC-3 — Add dedicated read-only `agents/carapace-challenger.md` for `agents.panel.challengeModels`
Add `agents/carapace-challenger.md` as a native OpenCode V2 read-only adversarial challenger (`mode: subagent`, `permissions` denying `edit` and `subagent`, no `model:` field) whose instructions allow `Bash` strictly for running tests, repro scripts, and read-only inspection and require proof-only adversarial output (`interrogate` + 5-rung `blast-radius` certainty ladder, dropping unproven speculation). Update `skills/carapace/references/verify.md`, `skills/carapace/references/agents.md`, `skills/carapace/SKILL.md`, and `README.md` to name `carapace-challenger` explicitly for `agents.panel.challengeModels` seats in OpenCode `--delegate` mode (and inherited-model fallback when `agents.panel.enabled === false`), while keeping `carapace-advisor` dedicated to repo state/fan-out research and all six standard `carapace-*` agents bound by `D-MODEL-INHERIT`. Source: `{ path: "docs/plans/OC-NATIVE-CLEANUP-design.md", anchor: "REQ-NC-3" }`.

### REQ-NC-4 — Simplify `scripts/install.mjs` for native OpenCode-only installation
Simplify `scripts/install.mjs` to install native OpenCode V2 agents, skills, and `commands/carapace.md` without install-time Claude-to-OpenCode rewriting: remove `OPENCODE_BODY_REPLACEMENTS`, `toOpenCodeAgent` / `toOpenCodeAgents` body mutation, dead `mcp__carapace__step` filtering, and multi-target `--target` parsing (keep `Usage: node scripts/install.mjs [--replace]`); deduplicate skill and agent preflight validation; ensure temporary `.tmp` files are removed if write/rename fails; and validate native OpenCode V2 agent invariants (valid frontmatter, no `name:`/`model:`/`tools:`/`effort:`, `mode: subagent`, `subagent` deny on all agents, `edit` deny on `carapace-advisor` and `carapace-challenger`, no `carapace:*` or `mcp__carapace__step`) before writing to disk. Source: `{ path: "docs/plans/OC-NATIVE-CLEANUP-design.md", anchor: "REQ-NC-4" }`.

### REQ-NC-5 — Fix playbook contradictions and synchronize tests & README
Update `skills/carapace/references/requirements.md` so its design-doc template includes `Phase: approved`, `Revision: 1`, `Approval:`, and `Locked YYYY-MM-DD` (producing `LOCKED` rather than `LEGACY` in `status.mjs --json`) and respects inline-by-default execution. Align `skills/carapace/references/run.md` (batch step 4B) and all five worker definitions (`agents/carapace-{fable,heavy,careful,medium,light}.md`) with `references/execute.md` and `references/verify.md` so executor workers never write `<completionProofs.directory>/<STEP>.json` — only independent `verify <STEP>` (or inline self-verification) writes the closure proof. Update `scripts/install.test.mjs`, `skills/carapace/references.test.mjs`, and `README.md` so `node scripts/verify.mjs` passes cleanly. Source: `{ path: "docs/plans/OC-NATIVE-CLEANUP-design.md", anchor: "REQ-NC-5" }`.

## Decisions

### D1. Authoring `agents/carapace-*.md` natively in OpenCode V2 vs. retaining install-time Claude transform
1. Author `agents/carapace-*.md` natively in OpenCode V2 and validate invariants in `scripts/install.mjs` (Recommended): removes brittle `OPENCODE_BODY_REPLACEMENTS` string-matching and dead Claude frontmatter on an OpenCode-only branch while preserving mechanical model inheritance and no-re-delegation guarantees.
2. Keep Claude frontmatter (`model: inherit`, `tools:`) and maintain `OPENCODE_BODY_REPLACEMENTS`: retains unnecessary translation machinery for a single install target.

### D2. Running `agents.panel.challengeModels` read-only challengers in OpenCode
1. Add a dedicated read-only `agents/carapace-challenger.md` subagent (Recommended): cleanly separates adversarial proof-only testing (`interrogate` + `blast-radius` with `Bash` repro access and denied `edit` + `subagent`) from `carapace-advisor`'s 4-section status/fan-out report contract.
2. Overload `carapace-advisor` with a second challenger mode: muddies advisor output format and conflicts with advisor's read-only status-command restriction.

### D3. Deleting `hooks/`, `types/index.d.ts`, `scripts/check-live-tools-guard.mjs`, and `skills/carapace/agents/openai.yaml`
1. Delete all four dead artifact groups in one wave and supersede `RW-HOOKS-INSTALL` in the closure proof (Recommended): eliminates ~116 KB of untested Claude plugin code, a failing guard script, and unused Codex metadata while preserving full `execution-plan-integrity` proof validity.
2. Leave `hooks/` and `types/` in the repository to avoid proof supersession: permanently retains broken and untested dead code.

## Assumptions

- `RW-HOOKS-INSTALL` is the only historical `DONE` proof whose evidence/ledger references files under `hooks/`, `types/`, `scripts/check-live-tools-guard.mjs`, or `skills/carapace/agents/openai.yaml` — Check: verified via `git grep` across `docs/execution-proofs/` and re-verified with `check-execution-plan.mjs --root .` at close. [spike-first: no]
- `skills/carapace/references/agents.md` and `skills/execution-plan-integrity` schema continue to validate `agents.tiers.<tier>.effort` for backward compatibility with existing configs (keeping `AGENT_TIERS` at the six execution tiers while documenting `carapace-challenger` under `agents.panel`) — Check: run `node --test skills/execution-plan-integrity/tests/config.test.mjs`. [spike-first: no]

## Result criteria

- `hooks/`, `types/index.d.ts`, `scripts/check-live-tools-guard.mjs`, and `skills/carapace/agents/openai.yaml` no longer exist in the repository.
- All 7 agent files in `agents/` (`carapace-advisor`, `carapace-challenger`, `carapace-fable`, `carapace-heavy`, `carapace-careful`, `carapace-medium`, `carapace-light`) are native OpenCode V2 markdown with zero Claude frontmatter, zero `carapace:*`, and zero `worker.md` strings.
- `node scripts/install.mjs` in a temp `OPENCODE_CONFIG_HOME` installs all 3 skills, all 7 native V2 agents, and `commands/carapace.md`, validates invariants before writing, cleans `.tmp` on failure, and passes `scripts/install.test.mjs`.
- `references/requirements.md`, `references/run.md`, `references/verify.md`, `references/agents.md`, `SKILL.md`, `fixing.md`, and `README.md` have zero lifecycle contradictions or leaked `worker.md` references.
- `node scripts/verify.mjs` exits `0` cleanly after closing with `"supersedes": ["RW-HOOKS-INSTALL"]`.

## Expected files

- `hooks/*` (deleted) — Remove orphaned Claude Code plugin hooks and tests
- `types/index.d.ts` (deleted) — Remove orphaned `declare module 'claude-code'` types
- `scripts/check-live-tools-guard.mjs` (deleted) — Remove broken Claude live-tools guard
- `skills/carapace/agents/openai.yaml` (deleted) — Remove unused Codex metadata
- `agents/carapace-{advisor,fable,heavy,careful,medium,light}.md` — Native OpenCode V2 format, remove `carapace:*`/`worker.md`, align batch proof rule
- `agents/carapace-challenger.md` (new) — Dedicated read-only proof-only adversarial challenger
- `scripts/install.mjs` — Simplified native OpenCode installer with deduplicated preflight, `.tmp` cleanup, and V2 frontmatter validation
- `scripts/install.test.mjs` — Updated temp-dir installer and V2 validation tests covering all 7 agents
- `skills/carapace/SKILL.md` — Reference `carapace-challenger` where panel applies
- `skills/carapace/references/{agents,verify,run,requirements}.md` — Wire `carapace-challenger`, fix batch proof rule, fix `requirements.md` template
- `skills/carapace/references.test.mjs` — Assert native V2 agents, `carapace-challenger`, zero `worker.md` leaks, updated `requirements.md` and `run.md` rules
- `skills/app-slop-audit/references/fixing.md` — Replace leaked `worker.md` wording with Carapace scope-bar wording
- `README.md` — Document native OpenCode V2 install (7 agents including `carapace-challenger`) and updated CLI usage

## Verification plan

- `REQ-NC-1`: Verify deleted paths do not exist and `node skills/execution-plan-integrity/assets/checker/check-execution-plan.mjs --root .` passes with `"supersedes": ["RW-HOOKS-INSTALL"]`.
- `REQ-NC-2`: `node --test scripts/install.test.mjs` and `node --test skills/carapace/references.test.mjs` asserting native OpenCode V2 frontmatter and absence of `model: inherit`, `carapace:*`, `mcp__carapace__step`, and `worker.md` across `agents/` and `fixing.md`.
- `REQ-NC-3`: `node --test scripts/install.test.mjs skills/carapace/references.test.mjs` confirming `carapace-challenger.md` is installed with `edit` + `subagent` deny, allows proof-only `Bash` repros, and is documented in `verify.md`, `agents.md`, `SKILL.md`, and `README.md`.
- `REQ-NC-4`: `node --test scripts/install.test.mjs` confirming simplified `--replace` CLI, native V2 validation rejection on invalid agent frontmatter, no `OPENCODE_BODY_REPLACEMENTS`, and clean temp-dir install.
- `REQ-NC-5`: `node --test skills/carapace/references.test.mjs` + `node scripts/verify.mjs` exiting `0`.

## Risks

- Changing `agents/carapace-*.md` removes `model: inherit` lines cited by earlier `DONE` proofs (`WORKER-MODEL-INHERIT`, `OC-AGENT-FRONTMATTER`) — Mitigation: `completion-proof.mjs` skips symbol checks on files touched by a later `DONE` proof's `implementationLedger` (`isPathTouchedLater`), and `check-execution-plan.mjs --root .` will verify this before closing.
- Dropping `--target` from `scripts/install.mjs` breaks any caller still passing `--target opencode` — Mitigation: README and `install.test.mjs` update in the same wave per `One-wave legacy deletion`; verify no remaining script or reference in the repo invokes `--target`.

## Non-goals

- Removing standalone `skills/execution-plan-integrity/scripts/install.mjs` or `skills/app-slop-audit/scripts/install.mjs` (independent sub-skill packages with their own validation contracts).
- Removing backward-compatible `agents.tiers.<tier>.effort` config schema validation.
- Running live `scripts/install.mjs --replace` against user home directories or committing without explicit maintainer authorization.

## Discoveries

None yet.
