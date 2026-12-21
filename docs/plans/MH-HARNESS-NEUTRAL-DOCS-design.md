<!-- execution-role: design -->
# Harness-Neutral Agent Bodies, Playbooks, README, and Reference Tests

Phase: verified
Revision: 1
Approval: maintainer (2026-12-21)
Locked 2026-12-21

This is the authority for `MH-HARNESS-NEUTRAL-DOCS`. The register alone orders work.
A requirement changes only by a dated amendment here and in `docs/execution-plan.md`.

## Frozen requirements

### REQ-MH-7 — Neutralize `agents/carapace-*.md` bodies while preserving source invariants
Update `agents/carapace-advisor.md`, `agents/carapace-worker.md`, `agents/carapace-verifier.md`, and `agents/carapace-challenger.md` so their Markdown bodies are harness-neutral across OpenCode, Claude Code, Codex, and Antigravity:
1. Replace hardcoded OpenCode-only prose ("because OpenCode subagents inherit...", "OpenCode permissions deny...", "OpenCode `model` override") with harness-neutral wording enforcing `D-MODEL-INHERIT`, no re-delegation, and read-only boundaries (`carapace-challenger` notes that `agents.panel.challengeModels` applies only in OpenCode `--delegate` panels).
2. Keep the source frontmatter valid for `scripts/install.mjs` validation (`description`, `mode: subagent`, V2 `permissions` denying `subagent`, plus `edit` on read-only agents, no `name:`/`model:`/`tools:`/`effort:`), since `scripts/install.mjs` translates frontmatter/TOML per target at install time. Source: `{ path: "docs/plans/MH-HARNESS-NEUTRAL-DOCS-design.md", anchor: "REQ-MH-7" }`.

### REQ-MH-8 — Single Harness Spawning table and harness-neutral `SKILL.md` / `references/`
Update `skills/carapace/SKILL.md` (keeping `<= 160` lines) and `skills/carapace/references/{agents,audit,decide,execute,help,plan,run,setup,verify}.md` so Carapace reads cleanly in all four harnesses without duplicating playbooks:
1. Add **one** concise Harness Spawning table in `skills/carapace/references/agents.md` mapping `opencode` (`subagent`), `claude` (`Agent`), `codex` (subagent / delegated thread), and `agy` (`invoke_subagent`) — explicitly stating every harness omits `model` overrides on standard `carapace-*` spawns (`D-MODEL-INHERIT`) and mapping background/wait behavior neutrally.
2. Replace scattered OpenCode-only delegation wording in `SKILL.md` and the 9 reference files with harness-neutral phrasing pointing to that table. Keep plain-text numbered menus (no modal UI question prompts) and `.worktree/<name>` worktree paths unchanged.
3. Explicitly scope `agents.panel.challengeModels` (`providerID/modelID[#variant]`) as OpenCode-only during `--delegate` `verify`; on `claude`, `codex`, and `agy`, `carapace-challenger` inherits the session model or runs inline.
4. Keep `SKILL.md` and references free of legacy tool/term clutter (`mcp__carapace__progress`, `mcp__carapace__step`, `TodoWrite`, `update_plan`, `ToolSearch`, `Broken-present`, `carapace-fable`/`heavy`/`careful`/`medium`/`light`, `report.mjs`, `requirements.md`). Source: `{ path: "docs/plans/MH-HARNESS-NEUTRAL-DOCS-design.md", anchor: "REQ-MH-8" }`.

### REQ-MH-9 — Update `README.md` for explicit 4-harness install
Update `README.md` to document:
1. All four supported harnesses (`opencode`, `claude`, `codex`, `agy`), the explicit `--target` and `--scope global|project` installer CLI, `--project-dir`, `--dry-run`, `--quiet`, `--replace`, and `--help`.
2. Target × scope directory path table (drop-in only; never edits harness config files) and Codex `[agents] max_depth = 1` manual note.
3. Orchestrator + 4 harness-neutral subagents (`carapace-advisor`, `carapace-worker`, `carapace-verifier`, `carapace-challenger`), noting `agents.panel.challengeModels` is OpenCode-only.
4. Manual live-install policy (automated checks use temp dirs only). Source: `{ path: "docs/plans/MH-HARNESS-NEUTRAL-DOCS-design.md", anchor: "REQ-MH-9" }`.

### REQ-MH-10 — Migrate reference and installer checkout tests, pass full verification floor
1. Update `skills/carapace/references.test.mjs` to replace OpenCode-only assertions (including the `no agy` regex and OpenCode-only delegation checks) with harness-neutral assertions verifying: the Harness Spawning table covers all 4 targets (`opencode`, `claude`, `codex`, `agy`), `D-MODEL-INHERIT` holds across all docs, `agents.panel.challengeModels` stays OpenCode-only, legacy clutter stays absent, `SKILL.md <= 160` lines, plain-text menus and `.worktree/` stay enforced, and all `OC-AGENT-ROSTER-AND-DOCS` non-regression checks stay green.
2. Update real-checkout body checks in `scripts/install.test.mjs` if any assertion matched deleted OpenCode-only body prose.
3. Confirm `node scripts/verify.mjs` exits `0`. Source: `{ path: "docs/plans/MH-HARNESS-NEUTRAL-DOCS-design.md", anchor: "REQ-MH-10" }`.

## Decisions

### D1. Single-source neutral playbooks vs. per-harness forks
1. Keep one harness-neutral `SKILL.md` + `references/` set with a single Harness Spawning table in `references/agents.md` (Recommended): avoids 4x prompt drift while giving every harness an exact spawn-tool mapping.
2. Fork `SKILL.md` or install-time rewrite every playbook per harness: multiplies maintenance and test surface with brittle string replacements (the exact pattern deleted in `OC-NATIVE-CLEANUP`).

### D2. Scope of `agents.panel.challengeModels`
1. Keep `agents.panel.challengeModels` OpenCode-only with safe fallback to session-model inheritance / inline on other harnesses (Recommended): avoids inventing fragile cross-harness model-string specs while keeping the config schema and checker untouched.
2. Generalize `challengeModels` syntax across all 4 harnesses now: widens scope with speculative vendor model IDs and risks breaking `D-MODEL-INHERIT` guarantees.

### D3. Source format of `agents/carapace-*.md`
1. Keep OpenCode V2 frontmatter in the 4 source files while neutralizing their Markdown bodies (Recommended): minimizes diff and keeps source files valid as native drop-ins while `scripts/install.mjs` owns translation for `claude`, `codex`, and `agy`.
2. Invent a new custom JSON/YAML source schema for `agents/*.md`: makes repo agent files unreadable in editors and adds a bespoke format nobody else speaks.

## Assumptions

- Updating `agents/carapace-*.md` bodies and `references/` does not alter any JSON Schema or `skills/execution-plan-integrity/scripts/artifact.mjs` checksums — Check: `skills/execution-plan-integrity/tests/skill.test.mjs` and `node scripts/verify.mjs` pass. [spike-first: no]
- `skills/carapace/assets/status.test.mjs` line 3084 error message (`Invalid OpenCode model reference in agents.panel.challengeModels`) remains accurate because `agents.panel.challengeModels` stays OpenCode-only — Check: verify during `execute` and run `status.test.mjs`. [spike-first: no]

## Result criteria

- `agents/carapace-*.md` bodies contain zero hardcoded "OpenCode subagents" / "OpenCode permissions deny" phrases (only the scoped `agents.panel.challengeModels` OpenCode note in `carapace-challenger.md`).
- `skills/carapace/SKILL.md` (`<= 160` lines) and all 9 reference files use harness-neutral wording and point to the single Harness Spawning table in `references/agents.md`.
- `README.md` accurately documents the explicit `--target` / `--scope` installer CLI and all 4 harnesses.
- `node scripts/verify.mjs` exits `0`.

## Expected files

- `agents/carapace-advisor.md` — Neutralize body prose
- `agents/carapace-worker.md` — Neutralize body prose
- `agents/carapace-verifier.md` — Neutralize body prose
- `agents/carapace-challenger.md` — Neutralize body prose (keep OpenCode-only panel note)
- `skills/carapace/SKILL.md` — Neutralize orchestration/delegation wording (keep `<= 160` lines)
- `skills/carapace/references/agents.md` — Add Harness Spawning table and neutralize wording
- `skills/carapace/references/audit.md` — Neutralize delegation wording
- `skills/carapace/references/decide.md` — Neutralize top note
- `skills/carapace/references/execute.md` — Neutralize delegation wording
- `skills/carapace/references/help.md` — Neutralize top note
- `skills/carapace/references/plan.md` — Neutralize top note
- `skills/carapace/references/run.md` — Neutralize delegation wording
- `skills/carapace/references/setup.md` — Neutralize top note
- `skills/carapace/references/verify.md` — Neutralize delegation wording (keep OpenCode-only panel note)
- `README.md` — Document explicit 4-harness CLI, path table, and roster
- `skills/carapace/references.test.mjs` — Replace OpenCode-only assertions with 4-harness neutral checks
- `scripts/install.test.mjs` — Adjust real-checkout body checks if affected

## Verification plan

- `REQ-MH-7`: `rg -n "OpenCode subagents|OpenCode permissions deny" agents/` returns zero matches, and `node --test scripts/install.test.mjs` passes.
- `REQ-MH-8`, `REQ-MH-10`: `node --test skills/carapace/references.test.mjs` passes and `SKILL.md` is `<= 160` lines.
- `REQ-MH-9`: Inspect `README.md` flags/paths against `node scripts/install.mjs --help` output for exact parity.
- Full floor: `node scripts/verify.mjs` exits `0`.

## Risks

- Over-deleting the OpenCode-only scope note on `agents.panel.challengeModels` would confuse Claude/Codex/AGY users — Mitigation: explicitly keep the OpenCode-only qualifier on `challengeModels` in `agents.md`, `verify.md`, `carapace-challenger.md`, and `README.md`.
- Pushing `SKILL.md` over the 160-line cap — Mitigation: place the Harness Spawning table in `references/agents.md` and link it from `SKILL.md`.

## Non-goals

- Changing `skills/execution-plan-integrity/assets/execution-plan-integrity.schema.json`, `check-execution-plan.mjs`, or `artifact.mjs` checksums.
- Generalizing `agents.panel.challengeModels` syntax beyond OpenCode.
- Modifying `scripts/install.mjs` emitter logic (owned by `MH-INSTALLER-AND-CLI`).
- Running live `scripts/install.mjs --replace` against user home directories or committing without authorization.

## Discoveries

None yet.
