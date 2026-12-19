# Agent customization

> This reference is loaded from `skills/carapace/SKILL.md`. The root invariants and OpenCode rules still apply.

Repositories can declare their package manager, append repository-specific worker rules, and opt into a multi-model adversarial review panel without editing Carapace's installed OpenCode agent files. Model inheritance (`D-MODEL-INHERIT`) stays non-negotiable for all standard `carapace-*` agents (`carapace-advisor`, `carapace-worker`, `carapace-verifier`, and `carapace-challenger` when `agents.panel.enabled === false`): per-agent `model` overrides are forbidden.

## Where the config lives

Add an optional `"agents"` object to the repository's `.execution-plan-integrity.json` (JSONC is supported). The published JSON Schema at `skills/execution-plan-integrity/assets/execution-plan-integrity.schema.json` and `check-execution-plan.mjs` validate this block identically. No separate config file is created.

```jsonc
{
  "schema": 2,
  "canonical": "docs/execution-plan.md",
  "completionProofs": { "directory": "docs/execution-proofs" },
  "requiredGlobs": ["docs/**/*plan*.md"],
  "roles": { "design": ["docs/**/*design*.md"] },
  "agents": {
    "packageManager": "pnpm",
    "extraRules": [
      "Never run live install scripts against user home directories; temp-dir tests only."
    ],
    "panel": {
      "challengeModels": [
        "anthropic/claude-opus-4-6",
        "google-ai-plan/gemini-4-neon#high"
      ]
    }
  }
}
```

When `"agents"` or any subfield is omitted, repositories use built-in defaults (`packageManager: null`, `extraRules: []`, `panel: { challengeModels: [], enabled: false, source: "default" }`). Unknown keys inside `"agents"` (including removed legacy `tiers`) are rejected by both schema and checker. Editing `"agents"` — including `agents.panel` — does **not** raise an `uncommitted-capability-change` preflight conflict (that check stays scoped to `profile` and `capabilities`).

## What `status.mjs --json` reports

`node <carapace-skill-path>/assets/status.mjs --root <repo> --json` always returns a resolved `agents` object across uninitialized, pre-canonical, and initialized repositories:

- `agents.packageManager` — trimmed non-empty string or `null`, paired with `agents.packageManagerSource` (`"config"` or `"default"`).
- `agents.extraRules` — array of trimmed non-empty strings (`[]` when unset).
- `agents.panel` — `{ challengeModels, enabled, source }`, where `challengeModels` is an array of unique valid `providerID/modelID` (or `providerID/modelID#variant`) strings, `enabled` is `true` only when `challengeModels` is non-empty, and `source` is `"config"` or `"default"`.

`status.mjs --json` falls back to built-in defaults for missing or malformed `agents` entries (including `agents.panel`) so inspection never crashes, while `status.mjs --check` (`check-execution-plan.mjs`) strictly rejects unknown `agents` keys, blank `packageManager`, blank/non-string `extraRules`, unknown `agents.panel` keys, or malformed/duplicate `challengeModels` entries.

## Opt-in multi-model adversarial review panel (`agents.panel.challengeModels`)

- **Strict scope**: `agents.panel.challengeModels` applies **only** to read-only adversarial proof-only review panels (`carapace-challenger`) during `--delegate` runs in OpenCode (see `references/verify.md`). All standard `carapace-*` agents (`carapace-advisor`, `carapace-worker`, `carapace-verifier`, and `carapace-challenger` when `agents.panel.enabled === false`) remain strictly bound by `D-MODEL-INHERIT` and never take per-agent `model` overrides.
- **OpenCode spawn behavior**: When `gate.inline === false` (`--delegate` or `workflow.inline: false`) and `agents.panel.enabled === true`, spawn `carapace-challenger` (read-only: `edit` and `subagent` denied, `Bash` allowed for tests and repros) via OpenCode `subagent` with each configured `providerID/modelID` (or `providerID/modelID#variant`) reference in `agents.panel.challengeModels` strictly for those challenger seats. Duplicate or malformed entries cause `status.mjs --json` to fall back to disabled and `status.mjs --check` to reject the config.
- **Safe fallback**: Whenever `agents.panel.enabled === false` (omitted, empty, duplicate, or malformed), `carapace-challenger` inherits the session model in `--delegate` mode (with `model` omitted), or adversarial verification runs inline when `gate.inline === true`. No default vendor or model IDs are ever hardcoded inside Carapace.

## Orchestrator spawn and worker brief contract (OpenCode)

1. **Preserve `D-MODEL-INHERIT`**: Always omit `model` on every standard `carapace-*` spawn (`carapace-advisor`, `carapace-worker`, `carapace-verifier`, and `carapace-challenger` when `agents.panel.enabled === false`) via OpenCode's `subagent` tool so the child inherits the orchestrator session's live model.
2. **Background notification lifecycle**: OpenCode `subagent` calls run in the background and deliver `<background-result>` notifications when idle. Never poll or sleep waiting for a worker.
3. **Inject repo conventions into every worker brief**:
   - When `agents.packageManager` is non-null, state it in the worker brief so the worker uses that package manager exclusively. When `agents.packageManager` is `null`, follow the repository's existing lockfile or instructions rather than assuming a hardcoded package manager.
   - When `agents.extraRules` is non-empty, include every rule verbatim in the worker brief.
4. **Inline mode bypasses this contract entirely (default)**: when `status.mjs --json` reports `gate.inline: true` (the default, or forced with `--inline` over `workflow.inline: false`), spawn no `carapace-advisor`, `carapace-worker`, `carapace-verifier`, or `carapace-challenger`. Pass `--delegate` (or set `workflow.inline: false`) to opt into delegated subagent execution. In inline mode `agents.packageManager` and `agents.extraRules` still govern the orchestrator's own work, and proofs, checkers, verification gates, and the no-commit-without-authorization rule do not change.

## What stays static in `agents/carapace-*.md`

- All four source agent definitions (`carapace-advisor`, `carapace-worker`, `carapace-verifier`, `carapace-challenger`) are authored natively in OpenCode V2 frontmatter: `description`, `mode: subagent`, and V2 `permissions` denying `subagent` on all 4 agents (plus `edit` on read-only `carapace-advisor`, `carapace-verifier`, and `carapace-challenger`), with no `name:`, `model:`, `tools:`, or `effort:` frontmatter fields so OpenCode inherits the parent session model natively.
- `carapace-verifier` is strictly read-only (`edit: deny`, `subagent: deny`): it checks frozen `REQ-*`, `Expected files`/deviations, integration traces, `Result criteria`, comment keep-list, and `Discoveries` against the real `git diff`, returning `PASS` or `GAPS` with structured closure-proof evidence so the **orchestrator** writes `<completionProofs.directory>/<ID>.json` and closes the ticket atomically.
- `scripts/install.mjs` validates these native OpenCode V2 invariants (including `edit: deny` on all 3 read-only agents) before installing without rewriting agent prose.
