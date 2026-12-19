# Read-only help and prompt router (`/carapace help`)

> This reference is loaded from `skills/carapace/SKILL.md`. The root invariants and OpenCode rules still apply.

## Mode: Help (`/carapace help [question]`)

`/carapace help` is the **sole** documented help action (no separate slash commands). It is **strictly read-only**: inspect live repository state, explain which existing Carapace workflow or internal craft playbook fits the user's goal, and hand back one copy-ready `/carapace ...` prompt without editing files, creating worktrees, or starting execution.

### 1. Inspect live state

Run:

```bash
node <carapace-skill-path>/assets/status.mjs --root <repo> --json
```

Read `initialized`, `now`, `stage`, `ticketPlan`, `auditState`, `interruptedSteps`, `lifecycleMigration`, `gitState`, and `gate` so the answer matches this repository right now rather than generic docs.

### 2. Map the user's goal to the smallest existing path

| User intent | Carapace route | Internal reference loaded when run |
|---|---|---|
| Onboard repo or fix lifecycle migration | `/carapace setup` or `/carapace migrate` | `references/setup.md` |
| Deepen a vague request or learn domain terms before planning | `/carapace sharpen <idea>` or `/carapace reframe <idea>` | `references/sharpen.md` |
| Plan, revise, or approve a ticket | `/carapace plan <ID>` | `references/plan.md`, `references/craft-playbooks.md` |
| Capture a multi-turn discussion into plan docs and queued tickets | `/carapace update the plan` or `/carapace lock in what we discussed` | `references/plan.md` |
| Implement an approved ticket | `/carapace execute <ID>` | `references/execute.md`, `references/craft-playbooks.md`, `references/principles.md` |
| Independently verify and close an executed ticket | `/carapace verify <ID>` | `references/verify.md` |
| Run repo-wide plan/proof integrity check | `/carapace verify` | `status.mjs --check` |
| Chain `plan -> execute -> verify` (or `--yolo` / `--delegate`) | `/carapace run <ID>` | `references/run.md` |
| Audit UI or backend/data/code, reconcile, or decide verdicts | `/carapace audit [ui\|non-ui]` / `/carapace decide` | `references/audit.md`, `references/decide.md` |
| Show what was built as an interactive user flow | `/carapace show flow <scope or ID>` | `references/journey.md` |
| Strip AI writing slop from docs, READMEs, CLI copy, or prose | `/carapace unslop <target>` or `/carapace clean prose <target>` | `references/technical-writing.md` |
| Standalone adversarial challenge or blast-radius check | `/carapace challenge <scope>` or `/carapace what could this break` | `references/verify.md` |
| Stop cleanly without committing or pick up a prior session | `/carapace pause safely` | `references/execute.md` |
| Inspect or prune stale `.worktree/` worktrees (human-gated) | `/carapace clean up worktrees` | `references/run.md` |

### 3. Response format

Keep the answer concise and direct:
1. **Current repo state** in one line (`NOW`, phase/migration/audit blockers if any, and active mode flags).
2. **Recommended workflow** and which internal craft playbook or reference it will apply (naming `bug-fix`, `feature`, `refactoring`, `perf/hillclimb`, `runtime/trace-forensics`, `visual-parity`, `figure-it-out`, or `prototype` when relevant).
3. **Copy-ready prompt**: exactly one concrete `/carapace ...` command the user can run next. Never mutate files or execute the command on a `help` call.
