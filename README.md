# carapace

A self-contained multi-harness orchestration toolkit for **OpenCode**, **Claude Code**, **Codex**, and **Antigravity (`agy`)**, bundling `carapace`, `execution-plan-integrity`, `app-slop-audit`, and four harness-neutral `carapace-*` subagents (`carapace-advisor`, `carapace-worker`, `carapace-verifier`, `carapace-challenger`).

- **GitHub repository**: `https://github.com/raoufsenou/carapace`

## Install

From a local checkout, `scripts/install.mjs` installs real independent drop-in copies (never symlinks) and **never edits** `opencode.json(c)`, `settings.json`, or `config.toml`. Both `--target` and `--scope` are required (zero silent defaults):

```bash
node scripts/install.mjs --target <opencode|claude|codex|agy|all> --scope <global|project> [options]

# Examples:
node scripts/install.mjs --target opencode --scope global
node scripts/install.mjs --target claude,agy --scope project --project-dir ./my-app
node scripts/install.mjs --target all --scope global --dry-run
node scripts/install.mjs --target codex --scope global --replace
node scripts/install.mjs --help
```

| Flag | Purpose |
| --- | --- |
| `-t, --target <list>` | Required: `opencode`, `claude`, `codex`, `agy`, or `all` (comma-separated lists allowed; aliases `claude-code`, `antigravity`) |
| `-s, --scope <scope>` | Required: `global` or `project` |
| `--project-dir <dir>` | Repo root for `--scope project` (default: cwd; rejected with `global`) |
| `--replace` | Replace existing files/folders that differ from this checkout |
| `--dry-run` | Run full preflight and print planned changes without writing |
| `-q, --quiet` | Errors and final summary line only (suppresses per-target lines and hints) |
| `-h, --help` | Show usage, target × scope paths, env overrides, exit codes, and examples |

| Target | Global scope | Project scope | Emitted (all 3 sibling skills under `<root>/skills/`) |
| --- | --- | --- | --- |
| `opencode` | `$OPENCODE_CONFIG_HOME` / `$XDG_CONFIG_HOME/opencode` (fallback: `~/.config/opencode/`) | `<dir>/.opencode/` | `agents/*.md` (V2 YAML, no `model:`) + `commands/carapace.md` |
| `claude` | `$CLAUDE_CONFIG_DIR` (fallback: `~/.claude/`) | `<dir>/.claude/` | `agents/*.md` (`model: inherit`, `disallowedTools`; `Bash` stays allowed on read-only) |
| `codex` | `$CODEX_HOME` (fallback: `~/.codex/`) | `<dir>/.codex/` | `agents/*.toml` (no model pin; keep `[agents] max_depth = 1` manually in `config.toml`) |
| `agy` | `~/.gemini/config/` | `<dir>/.agents/` | `agents/*.md` (`model: inherit`, `inheritCustomizations: true`, `disallowedTools`; `run_command` stays allowed on read-only) |

Live installs/replaces against your real harness homes stay manual; automated tests use temporary directories only. Exit codes: `0` success or `--help`, `1` preflight refusal or write error (zero partial writes across targets), `2` CLI usage error.

## Command Surface (One Slash Command: `/carapace`)

Users never need to memorize subcommands or `ui`/`non-ui` taxonomy flags. Routine actions are bare `/carapace`, `/carapace <prompt>`, `setup`, `migrate`, `audit`, `decide`, and the ticket lifecycle phases `plan <ID>`, `execute <ID>`, `verify <ID>` (with `run <ID>` as the chained shorthand). Bare `/carapace verify` (no ticket ID) stays the read-only repository-wide check.

```text
/carapace [<prompt or action>]
```

1. **Bare `/carapace` (no arguments) — State Snapshot & Plain-Text Options Menu**:
   - Runs `skills/carapace/assets/status.mjs --json` to inspect `.execution-plan-integrity.json`, `docs/execution-plan.md`, `docs/execution-proofs/`, `docs/audit/`, and `git` worktree state.
   - Presents a concise live state snapshot plus **plain-text numbered options** with **`(Recommended)`** on option 1 (never modal question prompts).
2. **`/carapace <prompt>` — Preflight Check -> Execute**:
   - Runs a deterministic preflight conflict check (`status.mjs --json --prompt "<prompt>"`) before mutating any file.
   - If ongoing state on disk (`interruptedSteps`, active `Batch:` worktrees, unreconciled multi-app audits, undecided audit findings, `lifecycle-migration-needed`, or an active `NOW` task) conflicts with the request, Carapace stops before editing files, explains the conflict, and offers plain-text numbered resolution options with **`(Recommended)`** first.
   - If safe, Carapace routes directly to `/carapace setup` / `/carapace migrate`, `/carapace audit`, `/carapace decide`, `/carapace plan <ID>`, `/carapace execute <ID>`, `/carapace verify <ID>`, bare `/carapace verify`, or `/carapace run <ID>`.
3. **Yolo vs. discuss (`--yolo` / `--discuss`)**: yolo is **off by default** (discuss mode). Without yolo, `plan <ID>` and `run <ID>` stop after drafting the plan so you can walk through its decisions in plain text. Enable yolo explicitly with `--yolo` or `"workflow": { "yolo": true }`; force discuss mode with `--discuss` (flag > config > default `false`; last flag wins). With yolo on, plans are auto-approved with no exception, verify gaps retry up to `workflow.maxVerifyRetries` (default `1`), and `rethink` discoveries re-plan up to `workflow.maxRethinks` (default `1`) before stopping.
4. **Inline execution (default; `--delegate` to opt in)**: inline execution (`gate.inline: true`, no subagents) is the **default**. Pass `--delegate` (or set `"workflow": { "inline": false }` in `.execution-plan-integrity.json`) to delegate to `carapace-*` subagents and `.worktree/<name>` parallel worktrees; pass `--inline` to force inline over a configured `workflow.inline: false` (flag > config > default `true`; last flag wins). In inline mode, `verify <ID>` builds its checklist strictly from the plan and diff and states `self-verified (inline)`.

## Workflow configuration

Configure optional defaults in `.execution-plan-integrity.json` (JSONC is supported; validated by the published schema and `check-execution-plan.mjs`):

```jsonc
"workflow": {
  "yolo": false,          // default false; override per run with --yolo or --discuss
  "inline": true,         // default true; override per run with --delegate or --inline
  "maxVerifyRetries": 1,  // non-negative integer; auto-retries on verify gaps in yolo mode
  "maxRethinks": 1        // non-negative integer; auto-replans on rethink discoveries in yolo mode
}
```

## Capability profiles

The plan/proof lifecycle is always on. Project-type engines are opt-in through two optional fields in `.execution-plan-integrity.json`:

```jsonc
"profile": "backend",              // docs-only | backend | frontend | fullstack | custom
"capabilities": { "nonUiAudit": false }
```

`profile` supplies defaults; `capabilities` overrides them per key (`uiAudit`, `nonUiAudit`, `fanoutWorktrees`, `devServer`, `testGates`). Absent fields mean `fullstack`. See `skills/carapace/references/capabilities.md`.

## What ships in this repository

- **Skills (`skills/`)**:
  - `carapace`: multi-harness orchestrator playbook (`/carapace`) plus `skills/carapace/assets/status.mjs` (`--json`, `--check`, `--prompt`).
  - `execution-plan-integrity`: internal single-source execution register and semantic closure proof contract + checker (`skills/execution-plan-integrity/assets/checker/`, `user-invocable: false`).
  - `app-slop-audit`: internal UI and non-UI slop audit contract, record checker (`skills/app-slop-audit/assets/checker/`), worktree fan-out queue (`skills/app-slop-audit/assets/fanout/fanout.mjs`), and HTML report template (`user-invocable: false`).
- **Agents (`agents/`)** (Orchestrator + 4 harness-neutral subagents; source files use canonical OpenCode V2 frontmatter translated per target by `scripts/install.mjs`, keeping `D-MODEL-INHERIT` and read-only edit blocks across all 4 harnesses while keeping shell verification callable):

  | Agent | For |
  | --- | --- |
  | `carapace-advisor` | read-only research/context-offload, fan-out feasibility analysis, plain-text options menu, and copy-ready prompt generation |
  | `carapace-worker` | scoped implementation, refactors, per-app audit capture, and assigned worktree batch execution (`execute` only; never writes closure proofs) |
  | `carapace-verifier` | read-only independent `verify <ID>` in a fresh context (edits/re-delegation blocked; shell tests allowed), returning `PASS`/`GAPS` and structured closure-proof evidence for the orchestrator to write |
  | `carapace-challenger` | read-only proof-only adversarial challenge (`interrogate` + 5-rung `blast-radius`), optionally fanned across `agents.panel.challengeModels` during OpenCode `--delegate` `verify` |
