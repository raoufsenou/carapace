<!-- execution-role: design -->
# Rebuild `app-slop-audit` as a First-Class UI + Backend/Data/Code Audit Engine

Phase: verified
Revision: 1
Approval: maintainer (2026-12-18)
Locked 2026-12-18

This is the authority for `OC-AUDIT-SKILL-REBUILD`. The register alone orders work.
A requirement changes only by a dated amendment here and in `docs/execution-plan.md`.

## Frozen requirements

### REQ-ASR-1 — Make `ui` and `non-ui` equal first-class audits supporting HTTP services, CLIs, libraries, workers, and monorepos
Rewrite `skills/app-slop-audit/SKILL.md`, `skills/app-slop-audit/references/non-ui.md`, and `skills/carapace/references/audit.md` so `ui` and `non-ui` are equal first-class audits (removing *"The skill is for the UI... The non-UI audit, only when the request asks for it"* and stale `CLAUDE.md` references). Keep `review.html` + `check-records.mjs --report` unchanged for both audits. Make production-build + isolated-port serving conditional in `non-ui.md` (required only when the target actually serves HTTP/network endpoints; CLIs, libraries, workers, and toolkits run direct in-process / CLI capture scripts without fake server setup) while preserving the strict zero-browser rule for `non-ui`. Source: `{ path: "docs/plans/OC-SLOP-SKILL-REBUILD-design.md", anchor: "REQ-ASR-1" }`.

### REQ-ASR-2 — Integrate the full `pstack/unslop` mechanical writing checklist across `ui.md`, `non-ui.md`, and `report.md`
Replace the tiny buzzword excerpt with concrete `unslop` rules covering UI copy, CLI output, API error messages, READMEs, docs, and audit reports: trailing `-ing` filler phrases, vague attributions, banned AI vocabulary (`crucial`, `delve`, `enhance`, `foster`, `landscape`, `pivotal`, `showcase`, `testament`, `underscore`, `vibrant`, `seamless`, `powerful`), `"serves as"/"boasts"/"features"`, `"not just X, but Y"`, forced rule-of-three, em-dash/parenthetical crutches, bold-label restatements, abstract metaphor nouns (`substrate`, `wedge`, `vector`, `nexus`, `primitive`, `harness`, `surface`, `scaffolding`, `paradigm`, `ratchet`, `north star`, `flywheel`), chatbot openers/closers, decorative emojis, and generic sentences that could sit unchanged in another repository. Source: `{ path: "docs/plans/OC-SLOP-SKILL-REBUILD-design.md", anchor: "REQ-ASR-2" }`.

### REQ-ASR-3 — Integrate `pstack/no-prose`, full `pstack/no-comments` action flow, and legacy-shim / dead-API hunting into `non-ui.md` and `fixing.md`
Add three dedicated high-signal audit categories to `skills/app-slop-audit/references/non-ui.md` (and matching remediation rules in `fixing.md`):
- **`no-prose` (agent-facing & repo documentation slop)**: audit `AGENTS.md`, plans, specs, and rules for prose that restates code, types, or linters, or rules that should be converted into types, schemas, lints, or tests and deleted completely.
- **`no-comments` action protocol**: pair the 4-item comment keep-list with the full disposition flow — trace `IMPORTANT`/`do not remove` constraint comments with `git log`, then either delete dead/narrating comments directly, reshape our-code surprises so the comment is unnecessary, or encode valid constraints as a type, runtime guard, test, or lint and delete the comment.
- **Legacy shims & dead APIs**: explicitly hunt compatibility wrappers, dead CLI aliases, ignored config fields, divergent fallback parsers, and unmigrated callers so callers migrate and legacy paths are deleted in one wave. Source: `{ path: "docs/plans/OC-SLOP-SKILL-REBUILD-design.md", anchor: "REQ-ASR-3" }`.

### REQ-ASR-4 — Upgrade `non-ui.md` backend, data, security, concurrency, and failure-mode rigor
Replace the thin 3-bullet "Rules and trust" section in `skills/app-slop-audit/references/non-ui.md` with concrete failure-mode checks proven on real codebases: auth/2FA/session bypasses, fail-open permission/status/validation guards, tenant/RLS isolation gaps, race conditions, missing locks and resource/lease leaks, trusted-proxy header (`X-Forwarded-For`) spoofing and Origin/CORS/CORP enforcement, unbounded queries/pagination and N+1 traps, silent catch fallbacks hiding errors, and schema-vs-runtime contract drift — all backed by proof-only rung 4+ reproduction. Source: `{ path: "docs/plans/OC-SLOP-SKILL-REBUILD-design.md", anchor: "REQ-ASR-4" }`.

### REQ-ASR-5 — Contract test coverage and full verification floor pass
Add explicit contract assertions in `skills/carapace/references.test.mjs` covering `REQ-ASR-1`..`REQ-ASR-4` (equal `ui`/`non-ui` framing, non-HTTP CLI/library capture support, zero-browser `non-ui` rule, `review.html` preserved, `unslop` rules, `no-prose`, `no-comments` trace/reshape/encode flow, legacy-shim hunting, security/concurrency/fail-closed checks) and confirm `node scripts/verify.mjs` passes with zero regressions while leaving `skills/app-slop-audit/scripts/install.mjs` and `agents/openai.yaml` untouched. Source: `{ path: "docs/plans/OC-SLOP-SKILL-REBUILD-design.md", anchor: "REQ-ASR-5" }`.

## Decisions

### D1. Report format for `non-ui` audits
1. Keep `review.html` (with `check-records.mjs --report`) for both `ui` and `non-ui` audits (Recommended): keeps one uniform report viewer and static checker contract across both audits.
2. Switch `non-ui` to plain Markdown: diverges from `check-records.mjs --report` and `review.html` tooling.

### D2. Standalone sub-skill installers and `openai.yaml`
1. Leave `skills/app-slop-audit/scripts/install.mjs` and `agents/openai.yaml` untouched for now (Recommended): defers sub-skill installer updates to a dedicated future pass.
2. Delete them now: outside maintainer direction for this pass.

## Assumptions

- Keeping `review.html` means `skills/app-slop-audit/assets/checker/records.mjs` and `check-records.mjs` require no breaking schema change; all upgrades land cleanly in `SKILL.md` and `references/{non-ui,ui,fixing,report}.md` plus `skills/carapace/references/audit.md` — Check: run `node --test skills/app-slop-audit/assets/checker/records.test.mjs skills/carapace/references.test.mjs`. [spike-first: no]

## Result criteria

- `skills/app-slop-audit/SKILL.md` treats `ui` and `non-ui` as equal peers with zero `CLAUDE.md` mentions and preserves `review.html` + `check-records.mjs --report`.
- `skills/app-slop-audit/references/non-ui.md` covers non-HTTP CLI/library/worker targets, zero-browser capture, full `unslop`, `no-prose`, full `no-comments` action flow, legacy-shim/dead-API hunting, and concrete backend security/concurrency/fail-closed checks.
- `skills/app-slop-audit/references/ui.md`, `fixing.md`, and `skills/carapace/references/audit.md` align with the rebuilt rules.
- `node scripts/verify.mjs` exits `0`.

## Expected files

- `skills/app-slop-audit/SKILL.md` — Equal `ui`/`non-ui` framing, remove `CLAUDE.md`
- `skills/app-slop-audit/references/non-ui.md` — First-class backend/data/code/CLI/library audit with `unslop`, `no-prose`, `no-comments` flow, legacy-shim hunting, and security/concurrency/fail-closed checks
- `skills/app-slop-audit/references/ui.md` — Full `unslop` copy checklist
- `skills/app-slop-audit/references/fixing.md` — Align `no-comments` encode-then-delete and legacy-shim deletion rules
- `skills/carapace/references/audit.md` — Align non-HTTP `non-ui` capture note and equal audit framing
- `skills/carapace/references.test.mjs` — Contract assertions for `REQ-ASR-1`..`REQ-ASR-5`

## Verification plan

- `REQ-ASR-1`..`REQ-ASR-5`: `node --test skills/carapace/references.test.mjs skills/app-slop-audit/assets/checker/records.test.mjs` and `node scripts/verify.mjs` exit `0`.

## Risks

- Overloading `non-ui.md` with unfocused prose could violate `no-prose` itself — Mitigation: write terse, high-signal, scannable audit checklists using concrete failure modes and mechanisms, not essays.

## Non-goals

- Changing `review.html` report format or `check-records.mjs` JSON record schema.
- Touching `skills/app-slop-audit/scripts/install.mjs` or `agents/openai.yaml`.
- Running live `scripts/install.mjs` or committing without authorization.

## Discoveries

None yet.
