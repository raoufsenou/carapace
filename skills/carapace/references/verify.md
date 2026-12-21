# Ticket verification and closure

> This reference is loaded from `skills/carapace/SKILL.md`. The root invariants and harness rules still apply.

## Mode: Verify Ticket (`/carapace verify <ID>`)

Use to prove that an executed ticket actually delivered everything in its approved plan, and to close the ticket. **Only `verify <ID>` may write the closure proof and mark the register row `DONE`.**

Bare `/carapace verify` (with no ticket ID) is **not** this workflow — it stays the read-only repository-wide check (`status.mjs --root <repo> --check`).

### 1. Phase and discovery gates

Run `status.mjs --root <repo> --json --prompt "verify <ID>"` first.
- `verify <ID>` requires `ticketPlan.phase === "executed"`.
- `verify <ID>` **cannot pass** while any entry in the plan document's `## Discoveries` section is unclassified (missing one of `gap`, `deviation`, `amendment`, `follow-up`, `rethink`) or unresolved (`open` / `unresolved` / `pending`).
- If `preflight.hasConflict` is `true` (`verify-phase-not-executed` or `unresolved-discoveries`), stop and present the numbered resolution options.

### 2. Independence rule

- **Delegated mode (`gate.inline === false`, via `--delegate` or `workflow.inline: false`)**: run `verify <ID>` in a **fresh context** using read-only **`carapace-verifier`** (`edit: deny`, `subagent: deny`), never the `carapace-worker` that executed `<ID>`. `carapace-verifier` returns `PASS` or `GAPS` with structured closure-proof evidence without editing files or weakening tests; the **orchestrator** writes `<completionProofs.directory>/<ID>.json`, updates `Phase: verified`, and marks the row `DONE` atomically only on `PASS`. Use **fresh subagents by default** on retries and re-verification rounds (pass the original brief, later directives, and prior findings instead of resuming stale context). Follow `D-MODEL-INHERIT` (omit `model` on standard `carapace-*` spawns) and inject `agents.packageManager` and `agents.extraRules`.
  - **Opt-in multi-model review panel (`agents.panel.challengeModels`, OpenCode-only)**: when `agents.panel.enabled === true` in OpenCode `--delegate` mode, spawn read-only `carapace-challenger` seats (`interrogate` + 5-rung `blast-radius`) via OpenCode `subagent` using the configured `agents.panel.challengeModels` references strictly for those `carapace-challenger` seats. When `agents.panel.enabled === false` (or on `claude`, `codex`, or `agy`), spawn `carapace-challenger` (or `carapace-verifier`) without a `model` override so it falls back cleanly to the inherited session model.
- **Inline mode (`gate.inline === true`, default or `--inline`)**: spawn no agent (ignore `agents.panel.challengeModels` and run any adversarial self-check inline). Build the verification checklist **strictly from the plan document and the actual `git diff` / source files** — never from the execution summary — and explicitly state `self-verified (inline)` in the verification report.

### 3. Verification checklist

Check every item against the real code and diff:
1. **Requirements**: verify every frozen `REQ-…` in the plan document using its planned verification method and run the falsification checks.
2. **Planned files & deviations**: compare `git diff` against `## Expected files`. Flag any changed file that has neither a plan entry nor a dated `deviation` in `## Discoveries`.
3. **Integration trace**: trace at least one real entry point through the implementation to its consumer or durable effect.
4. **Result criteria & `benchmark-checklist`**: when `## Result criteria` specifies measurable quality thresholds or sample inputs and expected outputs, run and measure them. Whenever `Result criteria` includes performance metrics (latency, throughput, memory, speedup, or regression), vet the baseline and post-fix numbers against all 7 `benchmark-checklist` questions in `references/craft-playbooks.md`. A passing build is not enough if the result criteria fail or remain `inconclusive`.
5. **Proof-only adversarial challenge (`interrogate`) & 5-rung `blast-radius`**:
   - **Proof-only `interrogate`** (also available standalone via `/carapace challenge <scope>`): try to break the change against its intent. **Only findings proven by an actual run** (failing test, repro script, or observed wrong output) survive; drop unproven style nitpicks and speculative risks. When delegated and `agents.panel.enabled === true`, fan out read-only `carapace-challenger` seats across `agents.panel.challengeModels` and re-run each reported command to confirm before keeping it.
   - **5-rung `blast-radius` certainty ladder** (also available standalone via `/carapace what could this break`): identify **"the one fact it's safe because of"** beyond grep (downstream callers, wire/JSON contracts, teardown/microtasks, schema consumers) and prove it as far down the ladder as is cheap, targeting **rung 4+**:
     1. Asserted in prose (worthless alone).
     2. Cited exact `file:line` or dependency source.
     3. Walked the failure path step-by-step showing it cannot trigger.
     4. Ran a script or test calling the real code that fails loudly if the safety fact is false.
     5. Reproduced end-to-end in the running app.
     State which rung each key safety fact reached; mark anything below rung 4 as unproven when a cheap run was possible.
6. **Comment & lint-suppression keep-list**: audit newly added comments and suppressions (`eslint-disable`, `@ts-ignore`, `@ts-expect-error`, `"IMPORTANT / do not remove"`). Keep comments only when they match the strict keep-list: (a) legal/license header, (b) public API contract, (c) proven external/vendor gotcha you cannot change, or (d) issue/RFC link. Flag our-code workaround comments and correctness/safety suppressions as gaps to fix or encode in structure.
7. **SHA-echo & `git patch-id` rebase survival**: record the verified `HEAD` SHA in your verification summary (SHA-echo). When a branch is rebased after verification without intent changes, compare `git diff <old-base>..<old-head> | git patch-id --stable` against `git diff <new-base>..<new-head> | git patch-id --stable`: identical patch-id confirms the diff survived rebase unchanged; any patch-id change requires fresh verification.
8. **Discoveries gate**: confirm every entry in `## Discoveries` has a valid class (`gap`, `deviation`, `amendment`, `follow-up`, `rethink`) and is resolved.
9. **Audit fix records (when applicable)**: verify `docs/audit/<audit>/<app>/fixes/<ID>.json` with `check-records.mjs` and delete any temporary measurement scripts outside the committed toolkit.
10. **Opt-in visual user-flow walkthrough (rung-5 hook)**: never run journey generation by default on `verify <ID>`. Run `references/journey.md` during `verify <ID>` **only** when the ticket's approved plan (`## Result criteria` or `## Verification plan`) requests a visual user-flow walkthrough or the user explicitly asks alongside `verify <ID>`. Reuse the same rung-5 browser pass so the app is started and walked once, exporting to gitignored `docs/journeys/<slug>/`.

### 4. Handling gaps or rethink

- **Gaps found**: record each missing item as an open `gap` in `## Discoveries` and return the gap list to `execute <ID>`:
  - **Discuss mode (`gate.yolo === false`)**: stop and report the gap list.
  - **Yolo mode (`gate.yolo === true`)**: automatically re-run `execute <ID>` -> `verify <ID>` up to `workflow.maxVerifyRetries` times (default `1`). If gaps still remain after the retry budget is spent, stop and report them for maintainer review.
- **Result criteria fail or approach is not compelling (`rethink`)**: record a `rethink` entry with the observed evidence of what failed and why in `## Discoveries`, increment `Revision:`, set `Phase: planned`, and route back to `/carapace plan <ID>`:
  - **Discuss mode (`gate.yolo === false`)**: always stop.
  - **Yolo mode (`gate.yolo === true`)**: automatically re-plan up to `workflow.maxRethinks` times (default `1`), then stop.

### 5. Semantic close (only on full pass)

Only when every check passes and zero unclassified/unresolved discoveries remain:
1. The **orchestrator** writes `<completionProofs.directory>/<ID>.json` (from `carapace-verifier`'s `PASS` evidence when delegated, or from inline verification when `gate.inline === true`) following `execution-plan-integrity/references/completion-proof.md`, reusing the exact frozen `REQ-…` IDs and `{ path, anchor }` sources from the plan document (including any dated amendments).
2. Run `node <carapace-skill-path>/../execution-plan-integrity/assets/checker/check-execution-plan.mjs --root <repo>` and the narrow repository verification gates.
3. **Atomic state advance**: update the task row to `DONE` in `docs/execution-plan.md` (`Completed YYYY-MM-DD; <proof-path>.`), advance `NOW` to the next ordered row (or `IDLE` / `NONE`), and set `Phase: verified` in the plan document in the same pass.
4. Re-run `node <carapace-skill-path>/assets/status.mjs --root <repo> --check`, commit only if authorized, and report the close summary (including `self-verified (inline)` when inline, or `carapace-verifier` when delegated).
