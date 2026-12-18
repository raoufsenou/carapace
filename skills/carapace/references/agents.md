# Agent customization

> This reference is loaded from `skills/carapace/SKILL.md`. The root invariants and OpenCode rules still apply.

Repositories can declare their package manager, append repository-specific worker rules, and keep optional tier metadata without editing Carapace's installed OpenCode agent files. Model inheritance (`D-MODEL-INHERIT`) stays non-negotiable for all six standard `carapace-*` agents: per-tier `model` overrides are forbidden.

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
    "tiers": {
      "advisor": { "effort": "medium" },
      "light": { "effort": "low" },
      "medium": { "effort": "medium" },
      "careful": { "effort": "high" },
      "heavy": { "effort": "xhigh" },
      "fable": { "effort": "max" }
    },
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

When `"agents"` or any subfield is omitted, repositories keep backward-compatible built-in defaults (`packageManager: null`, `extraRules: []`, `panel: { challengeModels: [], enabled: false, source: "default" }`, and the default tier efforts below). Editing `"agents"` — including `agents.panel` — does **not** raise an `uncommitted-capability-change` preflight conflict (that check stays scoped to `profile` and `capabilities`).

## Tiers and schema-validated `effort`

Allowed `effort` values in `.execution-plan-integrity.json` are strictly `low`, `medium`, `high`, `xhigh`, and `max`. `"inherit"` is rejected by both schema and checker, and any `model` key inside `agents.tiers.<tier>` is rejected (`D-MODEL-INHERIT`). OpenCode does not take a per-spawn `effort` parameter, so OpenCode ignores `effort` while still validating the config block and injecting `packageManager` and `extraRules`.

| Tier | Agent | Default `effort` |
| --- | --- | --- |
| `advisor` | `carapace-advisor` | `medium` |
| `light` | `carapace-light` | `low` |
| `medium` | `carapace-medium` | `medium` |
| `careful` | `carapace-careful` | `high` |
| `heavy` | `carapace-heavy` | `xhigh` |
| `fable` | `carapace-fable` | `max` |

## What `status.mjs --json` reports

`node <carapace-skill-path>/assets/status.mjs --root <repo> --json` always returns a resolved `agents` object across uninitialized, pre-canonical, and initialized repositories:

- `agents.tiers.<tier>` — `{ effort, source }` for all six tiers (`advisor`, `light`, `medium`, `careful`, `heavy`, `fable`), where `source` is `"config"` or `"default"`.
- `agents.packageManager` — trimmed non-empty string or `null`, paired with `agents.packageManagerSource` (`"config"` or `"default"`).
- `agents.extraRules` — array of trimmed non-empty strings (`[]` when unset).
- `agents.panel` — `{ challengeModels, enabled, source }`, where `challengeModels` is an array of valid `providerID/modelID` (or `providerID/modelID#variant`) strings, `enabled` is `true` only when `challengeModels` is non-empty, and `source` is `"config"` or `"default"`.

`status.mjs --json` falls back to built-in defaults for missing or malformed `agents` entries (including `agents.panel`) so inspection never crashes, while `status.mjs --check` (`check-execution-plan.mjs`) strictly rejects invalid `agents` keys, tier names, effort values, blank `packageManager`, blank/non-string `extraRules`, unknown `agents.panel` keys, or malformed `challengeModels` entries.

## Opt-in multi-model adversarial review panel (`agents.panel.challengeModels`)

- **Strict scope**: `agents.panel.challengeModels` applies **only** to read-only adversarial proof-only review panels during `--delegate` runs in OpenCode (see `references/verify.md`). All six standard `carapace-*` agents (`carapace-advisor`, `carapace-light`, `carapace-medium`, `carapace-careful`, `carapace-heavy`, `carapace-fable`) remain strictly bound by `D-MODEL-INHERIT` and never take per-tier `model` overrides.
- **OpenCode spawn behavior**: When `gate.inline === false` (`--delegate` or `workflow.inline: false`) and `agents.panel.enabled === true`, the orchestrator may pass each configured `providerID/modelID` (or `providerID/modelID#variant`) reference in `agents.panel.challengeModels` strictly to those read-only challenger `subagent` seats.
- **Safe fallback**: Whenever `agents.panel.enabled === false` (omitted, empty, or malformed), adversarial review falls back cleanly to the inherited session model in `--delegate` mode, or runs inline as part of self-verification when `gate.inline === true`. No default vendor or model IDs are ever hardcoded inside Carapace.

## Orchestrator spawn and worker brief contract (OpenCode)

1. **Preserve `D-MODEL-INHERIT`**: Always omit `model` on every standard `carapace-*` spawn (`carapace-advisor` and all five worker tiers) via OpenCode's `subagent` tool so the child inherits the orchestrator session's live model.
2. **Background notification lifecycle**: OpenCode `subagent` calls run in the background and deliver `<background-result>` notifications when idle. Never poll or sleep waiting for a worker.
3. **Inject repo conventions into every worker brief**:
   - When `agents.packageManager` is non-null, state it in the worker brief so the worker uses that package manager exclusively. When `agents.packageManager` is `null`, follow the repository's existing lockfile or instructions rather than assuming a hardcoded package manager.
   - When `agents.extraRules` is non-empty, include every rule verbatim in the worker brief.
4. **Inline mode bypasses this contract entirely (default)**: when `status.mjs --json` reports `gate.inline: true` (the default, or forced with `--inline` over `workflow.inline: false`), spawn no `carapace-advisor` or `carapace-*` worker. Pass `--delegate` (or set `workflow.inline: false`) to opt into delegated subagent execution. In inline mode `agents.packageManager` and `agents.extraRules` still govern the orchestrator's own work, and proofs, checkers, verification gates, and the no-commit-without-authorization rule do not change.

## What stays static in `agents/carapace-*.md`

- Source defs keep `name`, `description`, and `model: inherit` frontmatter (`D-MODEL-INHERIT`) with no frontmatter `effort:` field.
- At OpenCode install time (`scripts/install.mjs`), each agent is transformed to OpenCode V2 form: `name`, `model`, and `tools` are stripped, `mode: subagent` is added, and V2 `permissions` deny `subagent` on all five workers (and deny both `edit` and `subagent` on `carapace-advisor`).
