# carapace

A self-contained OpenCode orchestration toolkit bundling `carapace`, `execution-plan-integrity`, `app-slop-audit`, and seven native OpenCode V2 `carapace-*` subagents (`carapace-advisor`, `carapace-challenger`, `carapace-fable`, `carapace-heavy`, `carapace-careful`, `carapace-medium`, `carapace-light`).

- **GitHub repository**: `https://github.com/raoufsenou/carapace`

## Install for OpenCode

From a local checkout, `scripts/install.mjs` installs drop-in directories under the OpenCode config home — `~/.config/opencode/skills`, `agents`, and `commands` (or `$OPENCODE_CONFIG_HOME` / `$XDG_CONFIG_HOME/opencode/...`) — and never edits `opencode.json(c)`:

```bash
node scripts/install.mjs
# Replace an existing OpenCode install that differs from this checkout:
node scripts/install.mjs --replace
```

The generated `commands/carapace.md` provides the `/carapace` slash command, and `agents/carapace-*.md` ship natively in OpenCode V2 frontmatter (`mode: subagent`, V2 `permissions` denying `subagent` on all agents and `edit` + `subagent` on read-only `carapace-advisor` and `carapace-challenger`, and no `model:` field so standard subagents inherit the orchestrator's live model). `scripts/install.mjs` validates these invariants before writing.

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
4. **Inline execution (default; `--delegate` to opt in)**: inline execution (`gate.inline: true`, no subagents) is the **default**. Pass `--delegate` (or set `"workflow": { "inline": false }` in `.execution-plan-integrity.json`) to delegate to `carapace-*` OpenCode subagents and `.worktree/<name>` parallel worktrees; pass `--inline` to force inline over a configured `workflow.inline: false` (flag > config > default `true`; last flag wins). In inline mode, `verify <ID>` builds its checklist strictly from the plan and diff and states `self-verified (inline)`.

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
  - `carapace`: OpenCode orchestrator playbook (`/carapace`) plus `skills/carapace/assets/status.mjs` (`--json`, `--check`, `--prompt`).
  - `execution-plan-integrity`: internal single-source execution register and semantic closure proof contract + checker (`skills/execution-plan-integrity/assets/checker/`, `user-invocable: false`).
  - `app-slop-audit`: internal UI and non-UI slop audit contract, record checker (`skills/app-slop-audit/assets/checker/`), worktree fan-out queue (`skills/app-slop-audit/assets/fanout/fanout.mjs`), and HTML report template (`user-invocable: false`).
- **Agents (`agents/`)** (native OpenCode V2 subagents with `mode: subagent`, no `model` field so standard spawns inherit the parent session model, and V2 `permissions` denying `subagent`, plus `edit` on read-only agents):

  | Agent | For |
  | --- | --- |
  | `carapace-advisor` | read-only repo state inspection, fan-out feasibility analysis, plain-text options menu, and copy-ready prompt generation |
  | `carapace-challenger` | read-only proof-only adversarial challenge (`interrogate` + 5-rung `blast-radius`), optionally fanned across `agents.panel.challengeModels` during `--delegate` `verify` |
  | `carapace-fable` | the hardest logic and bugs; targeted design features on request |
  | `carapace-heavy` | unfamiliar code, unclear root cause, deep per-app audits |
  | `carapace-careful` | delicate changes, multi-step worktree batches |
  | `carapace-medium` | standard feature work and scoped audit fix steps |
  | `carapace-light` | mechanical edits, config/lint rules, builds, tests |
