# The non-UI audit

What no screen shows: backend endpoints and services, CLIs, libraries, workers, toolkits, data stores,
security and concurrency boundaries, agent-facing and repo documentation, code structure, build and runtime
packaging, and tests. It is a first-class audit alongside the [UI audit](ui.md). A problem a user can see on
a screen belongs to the UI audit, wherever its cause lies.

## Capture

- Start from the target's real surface — server routes, CLI commands, exported library APIs, worker jobs,
  config schemas, and instruction docs — read from the code itself, so the report's coverage appendix
  accounts for every module and entry point: read and measured, or not reached and why.
- Read each module, handler, and boundary whole, and run the project's own checks (typecheck, lint, schema
  validators, and test suites).
- **HTTP and networked services**: build the app the way it ships (a production build of the commit the
  version's file records) and serve it on isolated ports the project does not use for development, with
  copies of real data at real size (never originals) and every paid or external service pointed at a refusing
  address such as `http://127.0.0.1:9`.
- **CLIs, libraries, workers, and toolkits**: do not stand up a fake HTTP server. Run direct in-process or
  CLI capture scripts against isolated copies of real-size inputs and temp directories, still pointing any
  external or paid call at a refusing address.
- Measure with scripts in the report folder's `capture/`, numbered in the order they run (prefer a single
  consolidated `01-capture.mjs` script when probing in-process modules, CLIs, or routes rather than splitting
  into many small files, and keep input sweeps fast — representative boundary and real-size cases, never
  multi-million-iteration brute-force loops), calling the target the way its callers do, and write the
  measurements each finding cites (rows returned, queries run, durations, exit codes, sizes) to `facts.jsonl`,
  from which each card takes the numbers it needs; [report.md](report.md) gives the folder's layout and names.
  No browser and no screenshot (neither during capture nor to inspect `review.html`): a non-UI finding's
  evidence is the code and the measurements, and `check-records.mjs --report` verifies the HTML report
  statically.
- Load the toolkit the config names, and prefer the project's own committed measuring tools where they
  exist. A measurement that will become a proof belongs in the project, not in the report's folder.
- Write every command in the report's capture appendix, so the next version can repeat the capture.

## What to look for

Rushed and AI-built code fails in recognisable ways. Go through every module, entry point, data path, and
repo doc with this list. It is a floor, not a ceiling: anything that can lose data or money, let the wrong
person act, hide a failure, or make the next change slow and risky is a finding, whether it is listed here or
not.

### First, the size real use reaches

Most rushed defects show only at real size, because the code was checked with three rows. Copy data as
large as the real thing, with every record and the full history, and audit at that size. Record it in the
config's standards as `realSize` so every version audits at the same size.

- Measure, do not characterise: the rows a request returns, the queries it runs, how long it takes. "4,200
  rows and 61 queries in one request, 1.9 s" is a finding; "slow" is not.
- Performance and forensics rigour: vet every performance claim (baseline, speedup, or regression) against
  the seven `benchmark-checklist` questions (named limiter, tuned release build, hardware/Amdahl limits,
  error count, 5+ alternating runs with median and range, end-to-end relevance, and proof the timed work
  actually happened). For memory leaks or idle-CPU spins, capture real CPU profiles, heap snapshots, or
  traces queried via SQLite so hot frames and retainer chains map back to exact `file:line`.
- Proof-only finding survival and 5-rung blast-radius ladder: prove runtime and breakage claims by running
  real code rather than static speculation. Target rung 4+ on the 5-rung certainty ladder (1: prose claim;
  2: cited `file:line`; 3: walked failure path; 4: runnable script or test calling the real code that fails
  loudly; 5: reproduced in the running app) and drop claims you cannot back with observed evidence.

### What generation leaves behind and comment discipline (`no-comments`)

Code generated in a hurry carries marks no one would have chosen. Each costs a user or the next change
something, so none of them is style.

- Stubs that pretend: a function that returns sample data, a TODO where a rule should be, a handler that
  answers success without doing the work.
- Code for what does not exist: options nothing sets, branches nothing reaches, configuration nothing
  reads, an interface with one implementation.
- Calls to functions, options, or flags the installed version does not have, kept quiet by a cast or a
  catch.
- Failures swallowed so a run looks fine: a catch that logs and carries on, a fallback that hides an error.
- Comments and suppressions audit (`no-comments` action protocol): apply a strict 4-item keep-list for
  comments — keep only (1) legal or licence headers, (2) public API contracts, (3) proven external or vendor
  gotchas you cannot change, and (4) issue or RFC links. For every other comment — especially narrating
  comments, `eslint-disable`, `@ts-ignore`, `@ts-expect-error`, and `"IMPORTANT / do not remove"` workaround
  sermons — trace the claim's real history with `git log` (the `why`) before deciding, then dispose of it via
  one of three actions:
  1. **Delete directly** when it merely narrates the code or guards a dead/obsolete constraint.
  2. **Reshape our-code surprises** so the code is self-evident and needs no warning comment.
  3. **Encode valid constraints** in types, runtime guards, tests, or lint rules and delete the comment.
  Treat correctness or safety suppressions as defects to fix or encode rather than hide.

### Legacy shims and dead APIs

- Hunt compatibility wrappers, deprecated CLI aliases (`--no-foo`), ignored config keys, divergent fallback
  parsers, dual-schema shims, and unmigrated callers kept around "for compatibility".
- Flag the dead surface and its remaining callers together as one defect so callers migrate and the legacy
  path deletes cleanly in one wave.

### Agent-facing and repo documentation slop (`no-prose`)

- Inventory agent-facing and repo docs (`AGENTS.md`, execution plans, design specs, rules, and playbooks).
- Classify every prose rule or claim into three buckets:
  1. **Restates code, types, or linters** -> flag for deletion; prose drifts while code moves.
  2. **Mechanically enforceable** -> convert into a type, JSON schema, lint rule, or behavior test and
     delete the replaced prose completely.
  3. **Irreducible judgment or external boundary** -> keep terse and specific.
- Flag contradictory claims across docs, duplicated live queues, stale harness names, and bloated scratch
  sections masquerading as authority.

### Writing and copy slop (`unslop`)

Audit CLI output, API error messages, READMEs, docs, and audit prose for concrete mechanical AI-writing
tells:

- Trailing `-ing` filler phrases (`highlighting...`, `ensuring...`, `underscoring...`, `showcasing...`).
- Vague attributions (`experts say`, `industry standard`, `best practices`).
- Banned AI vocabulary (`additionally`, `crucial`, `delve`, `enhance`, `foster`, `landscape`, `pivotal`,
  `showcase`, `testament`, `underscore`, `vibrant`, `seamless`, `powerful`).
- Copula dodging (`serves as`, `boasts`, `features`, `stands as`) instead of `is` or `has`.
- `"not just X, but Y"` / `"not merely X; it's Y"` constructions and forced rule-of-three lists.
- Em-dash and parenthetical crutches, and bold-label restatements (`**Clarity**: ensures clarity...`).
- Abstract metaphor nouns (`substrate`, `wedge`, `vector`, `nexus`, `primitive`, `harness`, `surface`,
  `scaffolding`, `paradigm`, `ratchet`, `north star`, `flywheel`).
- Chatbot openers/closers, decorative emojis, and generic sentences that could sit unchanged in another
  repository.

### Types and boundaries

- Optional-field bags where fields depend on each other instead of discriminated unions with a literal
  discriminant that make illegal states unrepresentable.
- Raw primitives mixed up across domains instead of verified branded primitives minted by a validating
  boundary parser or verifying type guard (never by raw `as`).
- External payloads left as `any` or raw `Record<string, unknown>` past the entry boundary instead of
  `unknown` parsed once into a named domain type (using the project's schema library where present).
- Unverified `as` casts, missing `never` exhaustiveness checks on union switches, and lying type guards
  that return `true` without checking every field they claim.

### Security, concurrency, and failure modes

Prove every claim in this section at rung 4+ (runnable script or failing test calling the real code):

- **Auth, 2FA, and session integrity**: missing authentication or authorization on endpoints/commands,
  2FA/step-up bypass paths, unrevoked or reusable sessions/tokens, or handlers trusting client-supplied
  identity, role, price, or amount.
- **Fail-open guards**: permission checks, validation hooks, regex/status parsers, or subprocess/git checks
  that swallow errors and default to allow, empty, or clean instead of failing closed.
- **Tenant and RLS isolation**: queries missing tenant/org scope predicates, bypassed row-level security,
  or shared caches, files, and worktrees leaking state across tenants or repositories.
- **Concurrency, races, and resource leaks**: TOCTOU check-then-act races, missing transactions or locks
  around read-modify-write state transitions, unbounded lock/lease retention, and leaked file handles,
  timers, or child processes.
- **HTTP boundary and trusted-proxy assumptions**: trusting spoofable `X-Forwarded-For` or
  `X-Forwarded-Host` headers without trusted-proxy validation, permissive Origin/CORS/CORP enforcement, and
  unrestricted outbound URLs (SSRF).
- **Query bounds, silent catches, and schema-vs-runtime drift**: unbounded queries/pagination and N+1 loops
  at real size, silent `catch` fallbacks masking broken invariants, one rule duplicated across schema,
  checker, runtime, or client/server, and workarounds for internal limits leaking into product rules.

### Codebase entropy: duplicated, orphaned, dead, and over-abstracted code

Measure exact counts (duplicate blocks, orphaned files/exports/dependencies, wrapper depth) rather than guessing:

- **Duplicated and diverged code**: copy-pasted helpers, parsers, validators, queries, types, formatters, or
  guards repeated across files or apps that have drifted out of sync instead of sharing one source of truth.
- **Orphaned and dead code**: unused files, unreachable branches, unused functions/classes/types/exports,
  zombie feature flags, dead scripts/hooks/manifests/assets, and unused `package.json` dependencies nothing
  imports or executes.
- **Over-engineered and pass-through slop**: single-caller wrapper classes/factories/hooks, interfaces with
  one implementation, multi-file pass-through chains that only forward arguments, and generic frameworks
  built for one call site.
- **Broken and stale wiring**: configs, scripts, docs, mocks, or tests pointing at deleted or renamed files,
  symbols, or flags.
- **Structure and boundaries**: modules doing several unrelated jobs (count lines and responsibilities),
  error handling that catches one failure kind and lets the rest crash, architectural boundaries stated only
  in prose with no lint rule, and leftovers copied from another project (name, storage keys, dependencies).

### Data integrity

- Records read or served after a later process has rewritten them.
- Test-only code or fixtures that ship.
- Two sources of truth for one fact.

### Behaviour and infrastructure

- Assets whose address carries their hash are cached for good, and changing ones are not.
- The development server and the production build behave alike.
- Reads repeated per request or per prefetch.

### Tests

- Behavior vs. implementation: flag mock-heavy tests that still pass when user-observable behaviour breaks
  or shatter on harmless internal refactors.
- What do they assert: that each rule holds and refuses what it should, or only that the code runs?
- Are they seeded at toy size?
- For each finding, which test would fail on it? When none could, its problem says so; what will prove it
  fixed is agreed in the verdict's `doneWhen`.

## The pattern behind them

After the findings, name the few causes behind most of them, each with the findings it explains. They are
usually some of these: rules copied instead of shared; fail-open trust given to inputs or subprocesses;
code made and checked at toy size; dead shims and prose left behind instead of deleted or encoded; another
project's code copied with its leftovers; code generated and never read; and nothing that could fail on any
of it.

## Not findings

- What the config's out-of-scope list or the design authority leaves out on purpose.
- Style with no cost that can be stated, to a user or to the next change. What generation leaves behind is
  not style: a stub that pretends hides a missing rule, a dead shim forks maintenance, and a swallowed
  failure hides a broken one; state its cost.
- What a principle or a rejection settled, unless there is new evidence; then it is a reopen proposal.
- What an earlier version cleared, unless what it concerned has changed.

## A finding's card

- Current is the code quoted with its path and lines, and the measurement or rung 4+ reproduction output
  that shows the problem.
- The new version is the code as it should be, as a diff where it changes code that exists. When the change
  spans many files, give the one that shows its shape and name the rest. A sentence is never the new
  version.
- Prefer durable enforcement in proposals using the four-level enforcement hierarchy (strongest first):
  1. **Architecture**: shape modules and boundaries so the bad path cannot exist.
  2. **Types**: encode the invariant in the type system or schema.
  3. **Lint or CI check**: enforce via a static rule or check whose error message names the fix.
  4. **Behavior test** (with prose or comments last, only when none of the above can hold the rule).
