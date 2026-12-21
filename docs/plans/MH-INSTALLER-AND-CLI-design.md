<!-- execution-role: design -->
# Multi-Harness Installer (`opencode`, `claude`, `codex`, `agy`), Explicit Scope, Help, and Smart Logging

Phase: verified
Revision: 1
Approval: maintainer (2026-12-21)
Locked 2026-12-21

This is the authority for `MH-INSTALLER-AND-CLI`. The register alone orders work.
A requirement changes only by a dated amendment here and in `docs/execution-plan.md`.

## Frozen requirements

### REQ-MH-1 — Explicit `--target` and `--scope` CLI contract with zero silent defaults
`scripts/install.mjs` must require both `--target` (`-t`) and `--scope` (`-s`) on every install or dry-run invocation — zero silent default target or scope:
1. `--target <list>` accepts `opencode`, `claude`, `codex`, `agy`, or `all` (comma-separated lists allowed, deduplicated in canonical order; aliases `claude-code` -> `claude` and `antigravity` -> `agy`). Reject combining `all` with other targets if ambiguous, or empty/unknown/duplicate-flag entries.
2. `--scope <scope>` accepts strictly `global` or `project`.
3. `--project-dir <path>` is optional when `--scope project` (defaults to `process.cwd()`, resolved to an absolute path) and rejected when `--scope global`.
4. Optional flags: `--replace`, `--dry-run`, `-q` / `--quiet`, `-h` / `--help`.
5. Reject missing `--target`, missing `--scope`, missing flag values, unknown flags, duplicate scalar flags, or positional args with exit code `2`, naming what is missing or invalid, one copy-pasteable example command, and a pointer to `--help`. Source: `{ path: "docs/plans/MH-INSTALLER-AND-CLI-design.md", anchor: "REQ-MH-1" }`.

### REQ-MH-2 — Proper `--help` / `-h` output and exit code `0`
Running `node scripts/install.mjs --help` or `-h` exits `0` without touching disk and prints a clear, structured help screen covering:
1. Usage synopsis and one-line purpose statement (drop-in only; never edits harness config files).
2. Required flags (`-t`/`--target` with aliases and `all`, `-s`/`--scope`).
3. Optional flags (`--project-dir`, `--replace`, `--dry-run`, `-q`/`--quiet`, `-h`/`--help`).
4. Target × Scope destination path table and supported env overrides (`OPENCODE_CONFIG_HOME`, `XDG_CONFIG_HOME`, `CLAUDE_CONFIG_DIR`, `CODEX_HOME`).
5. Exit codes (`0` success or `--help`, `1` preflight or write error, `2` CLI usage error).
6. Concrete copy-paste examples for global, project, multi-target, `--dry-run`, and `--replace`. Source: `{ path: "docs/plans/MH-INSTALLER-AND-CLI-design.md", anchor: "REQ-MH-2" }`.

### REQ-MH-3 — Drop-in target × scope emitters and sibling skill bundling
Keep `scripts/install.mjs` zero-dependency Node and strictly drop-in only (never reads, edits, or creates `opencode.json(c)`, `settings.json`, or `config.toml`). For every requested target × scope, copy all three sibling skills (`carapace`, `execution-plan-integrity`, `app-slop-audit`) identically under `<targetRoot>/skills/` (excluding dotfiles) so relative checker paths (`../execution-plan-integrity/...`, `../app-slop-audit/...`) always resolve:
1. **`opencode`** — global `$OPENCODE_CONFIG_HOME` / `$XDG_CONFIG_HOME/opencode` / `~/.config/opencode`, project `<projectDir>/.opencode/`. Emits 3 skills + `agents/*.md` in OpenCode V2 frontmatter (`description`, `mode: subagent`, V2 `permissions` denying `subagent` on all 4 and `edit` on read-only `carapace-advisor`, `carapace-verifier`, `carapace-challenger`; no `name:`, `model:`, `tools:`, or `effort:`) + `commands/carapace.md` loading `@carapace` with `$ARGUMENTS`.
2. **`claude`** — global `$CLAUDE_CONFIG_DIR` / `~/.claude`, project `<projectDir>/.claude/`. Emits 3 skills + `agents/*.md` with `name`, `description`, `model: inherit`, and `disallowedTools: Agent` on `carapace-worker` / `disallowedTools: Agent, Edit, Write, MultiEdit, NotebookEdit` on read-only agents (explicitly keeping `Bash` allowed so `carapace-verifier` and `carapace-challenger` can run tests and `git diff`). No `commands/` wrapper needed.
3. **`codex`** — global `$CODEX_HOME` / `~/.codex`, project `<projectDir>/.codex/`. Emits 3 skills + `agents/*.toml` with safely escaped TOML fields `name`, `description`, and `developer_instructions` (omitting `model` so subagents inherit the session model). Never edits `config.toml`; emits a 1-line conditional hint on `installed`/`replaced` reminding the user to keep `[agents] max_depth = 1` in `config.toml`.
4. **`agy`** — global `~/.gemini/config`, project `<projectDir>/.agents/`. Emits 3 skills + `agents/*.md` with `name`, `description`, `model: inherit`, `inheritCustomizations: true`, and tool restrictions blocking `invoke_subagent` on all 4 agents and `edit_file`/`write_file` on read-only agents while keeping `run_command` allowed. Exact live `agy` wire names are validated before closing `MH-HARNESS-SMOKE`.
5. Validate every canonical source agent before emitting (frontmatter block, non-empty `description`, `mode: subagent`, `subagent: deny`, `edit: deny` on `READ_ONLY_AGENTS`, no forbidden legacy `name:`/`model:`/`tools:`/`effort:` or `mcp__carapace__step` in source frontmatter/body) and fail closed before touching disk. Source: `{ path: "docs/plans/MH-INSTALLER-AND-CLI-design.md", anchor: "REQ-MH-3" }`.

### REQ-MH-4 — All-or-nothing preflight, atomic staging/rollback, copy independence, and `--dry-run`
1. Preflight **every** requested target, skill folder, agent file, and command wrapper before writing any file anywhere. If any single target conflicts without `--replace`, has a non-directory/non-file blocker, sits over the checkout (`realpath` containment), or has leftover `.install-` staging dirs, abort with exit `1` and zero disk mutations across all targets.
2. Reuse atomic skill-folder staging with rollback (`writeSkillFolder`) and atomic single-file writes (`writeFileAtomic`). Installed copies must contain real files (no symlinks pointing back to the checkout).
3. `--dry-run` runs the full preflight and emits the planned-change log without creating directories or writing/removing any file on disk. Source: `{ path: "docs/plans/MH-INSTALLER-AND-CLI-design.md", anchor: "REQ-MH-4" }`.

### REQ-MH-5 — Smart grouped logging and clean exit codes
1. Emit one compact summary line per target/scope rather than one line per unchanged file:
   - Clean: `[<target>] <scope> (<displayPath>): up to date (<S> skills, <A> agents[, <C> command])`
   - Updated: `[<target>] <scope> (<displayPath>): <action> <changedNames>[; <N> up to date]` (include change tags like `(added)`, `(changed)`, `(removed)` only for affected items; do not dump full unchanged lists).
2. Prefix planned-change lines with `[dry-run]` when `--dry-run` is set, showing only what would change (or `would make no changes`).
3. Print one final rollup line across all targets (`Done: ...`).
4. Under `-q` / `--quiet`, suppress per-target lines and conditional hints; print only errors (on stderr) and the final summary line (on stdout).
5. On missing-`--replace` conflict, print only the conflicting target(s), destination path(s), changed/added/removed entries, and the exact rerun command preserving `--target`, `--scope`, and `--project-dir` (when set) plus `--replace`.
6. Use consistent exit codes: `0` success or `--help`, `1` preflight or write failure, `2` CLI usage error. Source: `{ path: "docs/plans/MH-INSTALLER-AND-CLI-design.md", anchor: "REQ-MH-5" }`.

### REQ-MH-6 — Comprehensive temp-dir installer test suite
Update `scripts/install.test.mjs` so automated tests cover (strictly in temp dirs — never touching real `~/.config/opencode`, `~/.claude`, `~/.codex`, or `~/.gemini/config`):
1. `commandPlan` and CLI exit codes: missing `--target`/`--scope`, invalid target/scope, `--project-dir` rejected with `global`, comma-separated lists and aliases (`claude-code`, `antigravity`), `all`, duplicate flags, unknown flags, and `--help`/`-h` exit `0` content checks.
2. All 4 targets × both scopes (`global` with env overrides / injected home and `project` with `--project-dir`): exact destination paths, sibling skill bundling, copy independence, idempotent second run (`up to date`), and `--replace` gating.
3. Emitter invariants for all 4 targets: no hardcoded model overrides on standard agents (`model: inherit` on `claude`/`agy`, omitted on `opencode`/`codex`), no re-delegation, read-only cannot edit while keeping shell/command tool access (`Bash` / `run_command`) for `carapace-verifier` and `carapace-challenger`, and valid TOML escaping (quotes, backslashes, multiline strings) for `codex`.
4. All-or-nothing cross-target preflight refusal (conflict on target #2 prevents writes to target #1), checkout-inside-destination refusal, and interrupted-install leftover refusal.
5. `--dry-run` creates zero files/dirs; `--quiet` omits per-target lines and Codex hint; Codex hint appears on `installed`/`replaced` and is suppressed on `up to date`; grouped log format and conflict rerun command preservation. Source: `{ path: "docs/plans/MH-INSTALLER-AND-CLI-design.md", anchor: "REQ-MH-6" }`.

## Decisions

### D1. CLI default target and scope
1. Require both `--target` and `--scope` explicitly (Recommended): prevents accidental writes to the wrong harness or polluting a user's global home directory vs. current repo, matching maintainer direction 2026-12-21.
2. Default to `--target opencode --scope global`: convenient for single-harness users but silently writes outside the current repo when someone expects project scope or another harness.

### D2. Installer architecture (`scripts/install.mjs` vs. `npx skills` hybrid)
1. Own the full drop-in installer in zero-dependency `scripts/install.mjs` using a `TARGETS` map (Recommended): keeps skills, agents, OpenCode commands, preflight, atomic rollback, `--dry-run`, `--help`, and smart logs under one roof with zero external npm dependency and deterministic temp-dir tests.
2. Hybrid `npx skills` + thin agent emitter: adds an external package dependency, splits installation across two tools, and still leaves agent transforms, OpenCode `commands/`, sibling-skill guarantees, and `agy` global-path drift to custom code.

### D3. Read-only agent tool restrictions on Claude Code and Antigravity
1. Block write/edit and re-delegation tools explicitly (`disallowedTools` on Claude, equivalent blocklist on `agy`) while keeping shell/command execution allowed (Recommended): `carapace-verifier` and `carapace-challenger` must run tests, repros, and `git diff`; blocking `Bash`/`run_command` would break verification.
2. Use strict `plan` mode / read-only file-view allowlist with no shell execution: breaks test and falsification execution inside `carapace-verifier` and `carapace-challenger`.

### D4. Codex `config.toml` handling
1. Never mutate `config.toml`; print a conditional 1-line hint on `installed`/`replaced` for `[agents] max_depth = 1` (Recommended): preserves the drop-in-only invariant (`REQ-OC-2` generalized) and avoids corrupting user TOML comments/formatting.
2. Auto-merge `[agents] max_depth = 1` into `config.toml`: risks mangling user configs and violates drop-in-only safety.

## Assumptions

- `scripts/install.mjs` currently enforces native OpenCode V2 validation on `agents/carapace-*.md`; stripping the source frontmatter and re-emitting target frontmatter/TOML works cleanly without breaking `MH-INSTALLER-AND-CLI` before `MH-HARNESS-NEUTRAL-DOCS` edits the bodies — Check: inspect `scripts/install.mjs` lines 105–148 and verify via `node --test scripts/install.test.mjs`. [spike-first: no]
- Existing `skills/carapace/references.test.mjs` does not fail when `scripts/install.mjs` gains `--target`/`--scope` emitters (only checked line 430 and 628 for zero legacy leaks) — Check: inspect `skills/carapace/references.test.mjs` lines 425–450 and 620–650 during `execute`, and run `node scripts/verify.mjs`. [spike-first: no]
- Exact Antigravity custom-agent frontmatter field names (`disallowedTools` / `tools` / `inheritCustomizations` / `model: inherit`) and Codex `.toml` schema match current live CLIs — Check: confirm against official docs/live CLI during `MH-HARNESS-SMOKE`. [spike-first: yes]

## Result criteria

- `node scripts/install.mjs --help` exits `0` and prints full usage, target × scope paths, env overrides, exit codes, and examples.
- Missing `--target` or `--scope` exits `2` with actionable error and example.
- Temp-dir installs succeed for all 4 targets × both scopes (`global`, `project`), second run reports `up to date`, `--dry-run` touches zero files, `--quiet` emits only final summary/errors, and cross-target preflight fails atomically before any write.
- Zero writes occur to real user home directories during automated checks.
- `node scripts/verify.mjs` exits `0`.

## Expected files

- `scripts/install.mjs` — Multi-harness `TARGETS` map, explicit `--target`/`--scope`/`--project-dir`/`--dry-run`/`--quiet`/`--help`, per-target agent emitters, all-or-nothing preflight, smart grouped logs
- `scripts/install.test.mjs` — Temp-dir tests for all 4 targets × both scopes, CLI contract, `--help`, `--dry-run`, `--quiet`, smart logs, cross-target preflight, TOML escaping, emitter invariants

## Verification plan

- `REQ-MH-1`, `REQ-MH-2`, `REQ-MH-5`: `node --test scripts/install.test.mjs` and `node scripts/install.mjs --help` (exit `0`) plus missing-flag invocation (exit `2`).
- `REQ-MH-3`, `REQ-MH-4`, `REQ-MH-6`: `node --test scripts/install.test.mjs` passes all 4 targets × both scopes, atomic cross-target refusal, `--dry-run`, `--quiet`, TOML escaping, and emitter invariant checks strictly in temp dirs.
- Full repo floor: `node scripts/verify.mjs` exits `0`.

## Risks

- `skills/carapace/references.test.mjs` reads `scripts/install.mjs` and asserts no forbidden legacy leaks (e.g. `carapace-fable`, `carapace-heavy`, `carapace:*`) — Mitigation: keep `scripts/install.mjs` free of legacy tier/namespace strings and run `node scripts/verify.mjs`.
- `agy` or `codex` custom-agent frontmatter/TOML fields could drift from published docs — Mitigation: isolate per-target formatting inside `TARGETS.<name>.emitAgent` and validate in `MH-HARNESS-SMOKE`.
- Cross-target symlink or partial-write bugs when installing `--target all` — Mitigation: preflight every target/item before the first write and test target-#2 conflict leaving target-#1 untouched.

## Non-goals

- Using the external `skills` npm package (`npx skills`) or adding any npm runtime dependency.
- Editing harness config files (`opencode.json(c)`, `settings.json`, `config.toml`).
- Changing `agents/carapace-*.md` bodies, `SKILL.md`, `references/`, or `README.md` (owned by `MH-HARNESS-NEUTRAL-DOCS`).
- Running live `scripts/install.mjs --replace` against real user home directories in automated tests.
- Modifying standalone sub-skill installers (`skills/execution-plan-integrity/scripts/install.mjs`, `skills/app-slop-audit/scripts/install.mjs`) or committing without authorization.

## Discoveries

- **deviation (2026-12-21, recorded)**: Updated the obsolete assertion `assert.equal(installSrc.includes('--target'), false)` in `skills/carapace/references.test.mjs` (line 432, from `OC-NATIVE-CLEANUP`) to assert `true` per `D-MULTI-HARNESS-INSTALL` / `REQ-MH-1`, so `node scripts/verify.mjs` passes. Unlisted in `Expected files` (kept scoped to that single line; broader reference test migration remains in `MH-HARNESS-NEUTRAL-DOCS`).
