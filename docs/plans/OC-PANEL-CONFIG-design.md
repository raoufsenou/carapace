<!-- execution-role: design -->
# Opt-In Multi-Model Review Panel Configuration (OpenCode)

Phase: verified
Revision: 1
Approval: maintainer (2026-12-18)
Locked 2026-12-18

This is the authority for `OC-PANEL-CONFIG`. The register alone orders work.
A requirement changes only by a dated amendment here and in `docs/execution-plan.md`.

## Frozen requirements

### REQ-OPC-1 — Preserve `D-MODEL-INHERIT` for all six standard `carapace-*` agents
All six standard agents (`carapace-advisor`, `carapace-light`, `carapace-medium`, `carapace-careful`, `carapace-heavy`, `carapace-fable`) remain strictly bound by `D-MODEL-INHERIT`: per-tier `model` keys inside `agents.tiers.<tier>` continue to be rejected by the JSON Schema and `check-execution-plan.mjs`, and standard spawns never pass a `model` override. Source: `{ path: "docs/plans/OC-PANEL-CONFIG-design.md", anchor: "REQ-OPC-1" }`.

### REQ-OPC-2 — Add optional `agents.panel` config with strict schema and checker validation
`.execution-plan-integrity.json` accepts an optional `agents.panel` object containing `challengeModels` (`string[]` of non-empty OpenCode model references in `providerID/modelID` or `providerID/modelID#variant` form; empty or omitted means disabled). The published JSON Schema (`skills/execution-plan-integrity/assets/execution-plan-integrity.schema.json`), `check-execution-plan.mjs`, and `skills/execution-plan-integrity/scripts/artifact.mjs` (`ARTIFACT_SHA256`) stay strictly synchronized and reject unknown keys, non-arrays, blank entries, or malformed model strings (missing `/` separator). Source: `{ path: "docs/plans/OC-PANEL-CONFIG-design.md", anchor: "REQ-OPC-2" }`.

### REQ-OPC-3 — Expose resolved panel config in `status.mjs --json`
`skills/carapace/assets/config.mjs` (`resolveAgents`) and `status.mjs --json` always expose `agents.panel` (`{ challengeModels: string[], enabled: boolean, source: "config" | "default" }`) across uninitialized, pre-canonical, and initialized repositories, falling back safely to `{ challengeModels: [], enabled: false, source: "default" }` when absent or malformed. Source: `{ path: "docs/plans/OC-PANEL-CONFIG-design.md", anchor: "REQ-OPC-3" }`.

### REQ-OPC-4 — Document opt-in multi-model panel behavior in `agents.md` and `verify.md`
`skills/carapace/references/agents.md` and `skills/carapace/references/verify.md` specify that `agents.panel.challengeModels` applies **only** to adversarial proof-only review panels during `--delegate` runs in OpenCode, uses OpenCode `subagent` with the configured `model` references strictly for those read-only challenger seats, and falls back cleanly to the inherited session model (or inline self-check when `--inline` is active) whenever `agents.panel.enabled` is `false`. Editing `agents.panel` does not raise an `uncommitted-capability-change` preflight conflict. Source: `{ path: "docs/plans/OC-PANEL-CONFIG-design.md", anchor: "REQ-OPC-4" }`.

## Decisions

### D1. Shape and location of the multi-model panel configuration
1. Add optional `agents.panel.challengeModels: string[]` inside `.execution-plan-integrity.json` (Recommended): keeps one single repo config file with JSON Schema + checker validation and clean separation from `agents.tiers.<tier>`, preserving the hard ban on per-tier `model` overrides.
2. Create a separate `.carapace-models.json` or `~/.config/opencode/` rule file like pstack's `setup-pstack`: introduces a second config file outside `execution-plan-integrity` validation and breaks single-config determinism.

### D2. Validation strictness for `challengeModels` strings
1. Require non-empty `providerID/modelID` (with optional `#variant` suffix, no whitespace) format matching OpenCode's `subagent` `model` parameter contract (Recommended): catches typos and Cursor-style slugs (`claude-opus-5-5-xhigh-fast`) early at checker time before a delegated run fails.
2. Accept any non-empty string: lets invalid slugs fail silently mid-verification.

## Assumptions

- Updating `execution-plan-integrity.schema.json` requires updating `ARTIFACT_SHA256` in `skills/execution-plan-integrity/scripts/artifact.mjs` and passing `skills/execution-plan-integrity/scripts/validate.mjs` — Check: run `node skills/execution-plan-integrity/scripts/validate.mjs`. [spike-first: no]

## Result criteria

- `check-execution-plan.mjs` accepts valid `agents.panel.challengeModels` (e.g. `["anthropic/claude-opus-4-6", "google-ai-plan/gemini-4-neon"]`), rejects malformed entries (missing `/`, empty strings, unknown keys inside `agents.panel`), and still rejects `agents.tiers.<tier>.model`.
- `status.mjs --json` reports `agents.panel` cleanly in all repo states.
- `node scripts/verify.mjs` passes with zero errors.

## Expected files

- `skills/execution-plan-integrity/assets/execution-plan-integrity.schema.json` — Add `agents.panel.challengeModels` schema
- `skills/execution-plan-integrity/assets/checker/check-execution-plan.mjs` — Validate `agents.panel` parity
- `skills/execution-plan-integrity/scripts/artifact.mjs` — Synchronize `ARTIFACT_SHA256`
- `skills/execution-plan-integrity/tests/config.test.mjs` — Schema & checker tests for `agents.panel`
- `skills/carapace/assets/config.mjs` — Resolve `agents.panel` in `resolveAgents`
- `skills/carapace/assets/status.test.mjs` — Assertions for `agents.panel` resolution and default fallback
- `skills/carapace/references/{agents,verify}.md` — Document opt-in panel contract
- `skills/carapace/references.test.mjs` — Reference assertions for panel rules

## Verification plan

- `REQ-OPC-1`: `skills/execution-plan-integrity/tests/config.test.mjs` asserting `agents.tiers.<tier>.model` is still rejected.
- `REQ-OPC-2`: `node --test skills/execution-plan-integrity/tests/config.test.mjs` and `node skills/execution-plan-integrity/scripts/validate.mjs`.
- `REQ-OPC-3`: `node --test skills/carapace/assets/status.test.mjs` asserting `agents.panel` in uninitialized, default, configured, and malformed fixtures.
- `REQ-OPC-4`: `node --test skills/carapace/references.test.mjs`.

## Risks

- Schema/checker/artifact hash drift if `artifact.mjs` isn't updated in the same edit — Mitigation: run `validate.mjs` and `scripts/verify.mjs` before closing.

## Non-goals

- Hardcoding any default model IDs or vendor names inside Carapace.
- Allowing per-tier model overrides for `carapace-advisor`, `carapace-light`, `carapace-medium`, `carapace-careful`, `carapace-heavy`, or `carapace-fable`.
- Adding a `/setup-pstack`-style interactive model picker command.

## Discoveries

None yet.
