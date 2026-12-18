<!-- execution-role: design -->
# OpenCode-First Installer, Verify Floor, and Playbook Cleanup

Phase: verified
Revision: 1
Approval: maintainer (2026-12-18)
Locked 2026-12-18

This is the authority for `OC-FIRST-INSTALL-CLEANUP`. The register alone orders work.
A requirement changes only by a dated amendment here and in `docs/execution-plan.md`.

## Frozen requirements

### REQ-OFC-1 — OpenCode is the default and primary install target in `scripts/install.mjs`
`scripts/install.mjs` sets OpenCode (`opencode`) as the default install target (installing drop-in `skills/`, transformed V2 `agents/`, and `commands/carapace.md` under `$OPENCODE_CONFIG_HOME` / `$XDG_CONFIG_HOME/opencode` / `~/.config/opencode` without writing `opencode.json(c)`). Removed Claude-plugin manifest assumptions (`.claude-plugin/plugin.json`) must not break default installation or installer tests. Source: `{ path: "docs/plans/OC-FIRST-INSTALL-CLEANUP-design.md", anchor: "REQ-OFC-1" }`.

### REQ-OFC-2 — Root verification floor passes cleanly without Claude plugin dependencies
`scripts/verify.mjs` and `scripts/verify.test.mjs` drop the Claude-only `claude plugin test .` step (and any check requiring `.claude-plugin/plugin.json`) while keeping all Node JS test suites, `execution-plan-integrity/scripts/validate.mjs`, and `check-execution-plan.mjs --root .` enforced. Source: `{ path: "docs/plans/OC-FIRST-INSTALL-CLEANUP-design.md", anchor: "REQ-OFC-2" }`.

### REQ-OFC-3 — Strip non-OpenCode harness clutter from Carapace playbooks and agents
`skills/carapace/SKILL.md`, `skills/carapace/references/*.md`, and `agents/carapace-*.md` remove Claude-only (`mcp__carapace__progress`, `mcp__carapace__step`, broken-present fallback, Claude-only `effort` spawn prose, foreground `Agent` tool rules), Codex (`update_plan`), Cursor (`TodoWrite`), and Antigravity (`agy` / `run_workflow`) branching, replacing them with native OpenCode delegation (`subagent` background spawns + `<background-result>` review) and the `status.mjs` footer rule. Source: `{ path: "docs/plans/OC-FIRST-INSTALL-CLEANUP-design.md", anchor: "REQ-OFC-3" }`.

### REQ-OFC-4 — Plain-text numbered menus (never modal `question` prompts) and `.worktree/` paths
Carapace interactive flows in OpenCode (bare `/carapace` menu, preflight conflicts, `plan <ID>` decisions, and `decide` verdicts) present concise plain-text numbered options with `1. ... (Recommended)` first and wait for a normal text reply — never instructing use of the modal `question` tool. Delegated parallel worktrees use `.worktree/<name>` inside the repository (gitignored) with named branches instead of sibling directories outside the repo. Source: `{ path: "docs/plans/OC-FIRST-INSTALL-CLEANUP-design.md", anchor: "REQ-OFC-4" }`.

### REQ-OFC-5 — Closure proof cleanly supersedes deleted Claude-manifest evidence
When verified and closed, `OC-FIRST-INSTALL-CLEANUP`'s closure proof lists `"supersedes": ["OC-DOCS"]` (and any other prior proof whose sole broken evidence is removed Claude-only artifacts) so `check-execution-plan.mjs --root .` passes cleanly on the OpenCode-only branch without rewriting historical `DONE` proofs. Source: `{ path: "docs/plans/OC-FIRST-INSTALL-CLEANUP-design.md", anchor: "REQ-OFC-5" }`.

## Decisions

### D1. Handling legacy non-OpenCode targets in `scripts/install.mjs`
1. Make `opencode` the default and sole active target on this OpenCode-only branch, removing broken Claude manifest install code and dead Codex/Cursor/agy install branches (Recommended): matches the maintainer's decision to optimize strictly for OpenCode on this branch and removes dead code that fails without `.claude-plugin/plugin.json`.
2. Keep Claude/Codex/Cursor/agy code paths gated behind `--target` flags: leaves dead code paths that cannot pass without `.claude-plugin/plugin.json` and doubles test/maintenance burden.

### D2. Handling the `hooks/` directory from the prior Claude plugin
1. Remove Claude-only `claude-plugin-test` from `scripts/verify.mjs` and leave `hooks/` untouched unless needed so `RW-HOOKS-INSTALL` proof stays intact without churn (Recommended): minimal diff, zero broken historical proofs beyond `.claude-plugin/plugin.json` which the maintainer already removed.
2. Delete `hooks/` and `types/` immediately and supersede `RW-HOOKS-INSTALL`: larger deletion scope with extra proof supersession work.

## Assumptions

- `scripts/install.test.mjs` and `skills/carapace/references.test.mjs` currently assert Claude/Codex/Cursor/agy behavior and will need updating to assert the OpenCode-only contract — Check: run `node --test scripts/install.test.mjs skills/carapace/references.test.mjs`. [spike-first: yes]
- `check-execution-plan.mjs` accepts `"supersedes": ["OC-DOCS"]` on a new `DONE` proof to clear missing `.claude-plugin/plugin.json` evidence from `OC-DOCS` — Check: run `check-execution-plan.mjs --root .` during verification. [spike-first: no]

## Result criteria

- `node scripts/install.mjs` (in a temp dir via `OPENCODE_CONFIG_HOME`) installs `skills/`, OpenCode V2 `agents/`, and `commands/carapace.md` with zero Claude/Codex/Cursor/agy references.
- `node scripts/verify.mjs` exits `0` with all JS tests, skill validation, and `check-execution-plan.mjs --root .` passing.
- `skills/carapace/SKILL.md` contains zero references to `mcp__carapace__progress`, `mcp__carapace__step`, `TodoWrite`, `update_plan`, `agy`, or the modal `question` tool.

## Expected files

- `scripts/install.mjs` — OpenCode-default installer and V2 agent transform
- `scripts/install.test.mjs` — Temp-dir installer tests for OpenCode
- `scripts/verify.mjs` — OpenCode-first root verification floor
- `scripts/verify.test.mjs` — Verification floor unit tests
- `skills/carapace/SKILL.md` — OpenCode-native root playbook
- `skills/carapace/references/{run,audit,setup,plan,execute,verify,decide,agents}.md` — Strip multi-harness clutter, align `.worktree/`, plain-text menus
- `skills/carapace/references.test.mjs` — Updated reference contract assertions
- `agents/carapace-*.md` — Strip Claude-only progress reporting and align OpenCode delegation rules
- `README.md` — Update install and command docs for OpenCode-only branch

## Verification plan

- `REQ-OFC-1`: `node --test scripts/install.test.mjs` proving default target is `opencode` in a temp directory with independent copy verification.
- `REQ-OFC-2`: `node scripts/verify.mjs` and `node --test scripts/verify.test.mjs` exit `0`.
- `REQ-OFC-3`: `node --test skills/carapace/references.test.mjs` plus grep confirming absence of Claude/Codex/Cursor/agy tool names in `skills/carapace/SKILL.md`.
- `REQ-OFC-4`: `skills/carapace/references.test.mjs` asserting plain-text numbered menus (no `question` tool directive) and `.worktree/` path convention.
- `REQ-OFC-5`: `node skills/execution-plan-integrity/assets/checker/check-execution-plan.mjs --root .` exits `0` after closure proof with `"supersedes": ["OC-DOCS"]`.

## Risks

- Updating `agents/carapace-*.md` can break `OPENCODE_BODY_REPLACEMENTS` strict-match checks in `scripts/install.mjs` — Mitigation: synchronize `OPENCODE_BODY_REPLACEMENTS` (or make source agents native OpenCode-clean) and verify with `scripts/install.test.mjs`.

## Non-goals

- Running live `scripts/install.mjs --replace` against the maintainer's real `~/.config/opencode` directory.
- Reintroducing Claude HUD, Codex, Cursor, or Antigravity CLI support on this branch.
- Committing, pushing, or modifying git remotes without explicit maintainer authorization.

## Discoveries

None yet.
