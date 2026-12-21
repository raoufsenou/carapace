<!-- execution-role: design -->
# Multi-Harness Live Smoke Validation (`opencode`, `claude`, `codex`, `agy`)

Phase: verified
Revision: 1
Approval: maintainer (2026-12-21)
Locked 2026-12-21

This is the authority for `MH-HARNESS-SMOKE`. The register alone orders work.
A requirement changes only by a dated amendment here and in `docs/execution-plan.md`.

## Frozen requirements

### REQ-MH-11 — Verify live `agy` and `codex` custom-agent schemas and tool restrictions
Confirm against current live CLIs/docs (and fix any mismatch in `scripts/install.mjs` + `scripts/install.test.mjs` via a recorded discovery before closing):
1. `agy` global (`~/.gemini/config`) and project (`.agents/`) custom-agent frontmatter loads cleanly with `model: inherit`, `inheritCustomizations: true`, blocks `invoke_subagent` on all 4 agents, and blocks `edit_file`/`write_file` on read-only agents while keeping `run_command` callable.
2. `codex` global (`~/.codex` / `$CODEX_HOME`) and project (`.codex/`) `agents/*.toml` loads cleanly with `name`, `description`, `developer_instructions`, and inherits the parent session model with `[agents] max_depth = 1` configured. Source: `{ path: "docs/plans/MH-HARNESS-SMOKE-design.md", anchor: "REQ-MH-11" }`.

### REQ-MH-12 — Smoke-test all 4 harnesses using isolated config/project dirs
Without mutating real user home dirs from automated tooling (use temp `OPENCODE_CONFIG_HOME` / `CLAUDE_CONFIG_DIR` / `CODEX_HOME` or temp `--project-dir` workspaces, or maintainer-run live sessions):
1. For each of `opencode`, `claude`, `codex`, and `agy`: install via `node scripts/install.mjs --target <t> --scope <global|project>`, confirm `/carapace` loads `SKILL.md`, and confirm sibling checker paths resolve (`status.mjs`, `check-execution-plan.mjs`).
2. Confirm delegated `carapace-*` subagents inherit the session model (`D-MODEL-INHERIT`), workers cannot re-delegate, and read-only agents (`carapace-advisor`, `carapace-verifier`, `carapace-challenger`) cannot edit files while `carapace-verifier`/`carapace-challenger` can still execute verification commands.
3. Confirm `node scripts/install.mjs --dry-run` produces zero writes and `node scripts/install.mjs --help` matches `README.md`. Record observed commands and outputs (never claim an untested harness passed). Source: `{ path: "docs/plans/MH-HARNESS-SMOKE-design.md", anchor: "REQ-MH-12" }`.

## Decisions

### D1. Isolated smoke dirs vs. live user home directories
1. Smoke-test in isolated env-override homes (`OPENCODE_CONFIG_HOME`, `CLAUDE_CONFIG_DIR`, `CODEX_HOME`) and temp `--project-dir` workspaces (or explicit maintainer-run sessions) (Recommended): respects the standing repo rule prohibiting automated `scripts/install.mjs --replace` against real user home directories.
2. Overwrite real `~/.config/opencode`, `~/.claude`, `~/.codex`, and `~/.gemini/config` directly during validation: violates repo safety rules and risks breaking the maintainer's active setup.

### D2. Handling an unavailable harness CLI
1. Record any harness not installed/authenticated on the validation machine explicitly as unverified / blocked and keep `MH-HARNESS-SMOKE` open until verified by the maintainer (Recommended): prevents false `DONE` claims (`execution-plan-integrity` rule).
2. Mark `DONE` based on unit tests alone: hides real schema/frontmatter drift in `agy` or `codex`.

## Assumptions

- `opencode`, `claude`, `codex`, and `agy` may or may not all be authenticated in the same execution environment; maintainer can run manual smoke checks for any harness requiring interactive auth — Check: inspect installed CLI binaries (`which opencode claude codex agy`) at kickoff. [spike-first: no]

## Result criteria

- All 4 harnesses (`opencode`, `claude`, `codex`, `agy`) have recorded smoke evidence showing `/carapace` skill load, sibling checker path resolution, model inheritance, no worker re-delegation, and read-only edit blocking (with shell verification working on `verifier`/`challenger`).
- Any schema/tool-name adjustment discovered in `scripts/install.mjs` is reflected in `scripts/install.test.mjs` and passes `node scripts/verify.mjs`.

## Expected files

- `docs/execution-proofs/MH-HARNESS-SMOKE.json` — Recorded smoke-validation closure proof (written at close)
- `scripts/install.mjs` — Only if live `agy`/`codex` schema validation uncovers a field/tool-name fix (recorded as a discovery)
- `scripts/install.test.mjs` — Matching regression test if `scripts/install.mjs` is adjusted

## Verification plan

- `REQ-MH-11`, `REQ-MH-12`: Per-harness isolated smoke transcripts/outputs recorded in `docs/execution-proofs/MH-HARNESS-SMOKE.json`, plus `node scripts/verify.mjs` exit `0`.

## Risks

- Live `agy` or `codex` frontmatter/TOML fields reject an emitted key — Mitigation: run the smoke check right after `MH-INSTALLER-AND-CLI` + `MH-HARNESS-NEUTRAL-DOCS`, fix the single target's `emitAgent`, add a regression test, and re-smoke.
- Missing auth/binary for one harness blocks closing `MH-HARNESS-SMOKE` — Mitigation: stop and ask the maintainer to run the provided isolated smoke command rather than fabricating evidence.

## Non-goals

- Running automated `scripts/install.mjs --replace` against real user home directories.
- Adding CI workflows or cloud harness runners.
- Committing without explicit authorization.

## Discoveries

- **gap (2026-12-21, resolved)**: Antigravity (`agy`) defaults `mainAgent: true` unless explicitly overridden, so emitted `agy` `agents/*.md` files must declare `mainAgent: false` and `subagent: true` to stay subagent-only. Added both fields in `scripts/install.mjs` (`TARGETS.agy.emitAgent`) and asserted them in `scripts/install.test.mjs`.
- **gap (2026-12-21, resolved)**: Live `agy 1.6.1` smoke test revealed custom subagents without an explicit `tools:` allowlist omit `run_command`, `edit_file`, and `write_file` (breaking `carapace-worker` edits and `carapace-verifier`/`carapace-challenger` shell checks). Added explicit `tools:` allowlists in `TARGETS.agy.emitAgent` (keeping `invoke_subagent` out of all 4 and `edit_file`/`write_file` out of read-only agents, while including `run_command` and `send_message`) and updated `scripts/install.test.mjs`. Re-smoke in `agy 1.6.1` confirmed `carapace-verifier` has `manage_task, read_file, run_command, search_web, send_message` (no `invoke_subagent`/`edit_file`/`write_file`; ran `git status`) and `carapace-worker` has `read_file, edit_file, write_file, run_command, search_web, send_message, manage_task` (no `invoke_subagent`).
- **gap (2026-12-21, recorded)**: Live `claude 2.1.322` smoke loaded `--agent carapace-verifier` and `--agent carapace-worker` cleanly with zero frontmatter errors, then returned `API Error: 402` from OpenCode API balance on `gemini-4-neon`. Maintainer waived the live Claude tool turn on 2026-12-21 (no active Claude subscription); recorded explicitly in `docs/execution-proofs/MH-HARNESS-SMOKE.json` under `outOfScope`.
