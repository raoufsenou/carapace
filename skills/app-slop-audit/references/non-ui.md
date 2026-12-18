# The non-UI audit

What no screen shows: the backend and its endpoints, the rules, the data, the structure of the code, the
build and how it is served, and the tests. It runs only when the request asks for it. A problem a user can
see on a screen belongs to the [UI audit](ui.md), wherever its cause lies.

## Capture

- Start from the server's routes and the code's modules, read from the code itself, so the report's
  coverage appendix accounts for every one: read and measured, or not reached and why.
- Read each module and endpoint whole, and run the project's own checks, such as its typecheck, its lint,
  and its tests.
- Build the app the way it ships, a production build of the commit the version's file records, and serve it
  on ports the project does not use for development.
- Serve copies of real data at real size, never the originals. Point every paid or external service at an
  address that refuses connections, such as `http://127.0.0.1:9`, so no call can spend money or send
  anything.
- Measure with scripts in the report folder's `capture/`, numbered in the order they run (prefer a single
  consolidated `01-capture.mjs` script when probing in-process modules or routes rather than splitting into
  many small files, and keep input sweeps fast — a few thousand representative boundary and cent cases, never
  multi-million-iteration brute-force loops), calling the app the way its clients do, and write the
  measurements each finding cites (rows returned, queries run, durations, sizes) to `facts.jsonl`, from which
  each card takes the numbers it needs; [report.md](report.md) gives the folder's layout and its names. No
  browser and no screenshot (neither during capture nor to inspect `review.html`): a non-UI finding's evidence
  is the code and the measurements, and `check-records.mjs --report` verifies the HTML report statically.
- Load the toolkit the config names, and prefer the project's own committed measuring tools where they
  exist. A measurement that will become a proof belongs in the project, not in the report's folder.
- Write every command in the report's capture appendix, so the next version can repeat the capture.

## What to look for

Rushed and AI-built code fails in recognisable ways. Go through every module, endpoint, and data path with
this list. It is a floor, not a ceiling: anything that can lose data or money, let the wrong person act, or
make the next change slow and risky is a finding, whether it is listed here or not.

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

### What generation leaves behind

Code generated in a hurry carries marks no one would have chosen. Each costs a user or the next change
something, so none of them is style.

- Stubs that pretend: a function that returns sample data, a TODO where a rule should be, a handler that
  answers success without doing the work.
- Code for what does not exist: options nothing sets, branches nothing reaches, configuration nothing
  reads, an interface with one implementation.
- Calls to functions, options, or flags the installed version does not have, kept quiet by a cast or a
  catch.
- Failures swallowed so a run looks fine: a catch that logs and carries on, a fallback that hides an error.
- Comments and suppressions audit: apply a strict keep-list for comments — keep only (1) legal or licence
  headers, (2) public API contracts, (3) proven external or vendor gotchas you cannot change, and (4) issue
  or RFC links. Audit `eslint-disable`, `@ts-ignore`, `@ts-expect-error`, and `"IMPORTANT / do not remove"`
  workaround sermons: flag our-code surprises as reshape findings and treat correctness or safety
  suppressions as defects to fix or encode rather than hide.

### Types and boundaries

- Optional-field bags where fields depend on each other instead of discriminated unions with a literal
  discriminant that make illegal states unrepresentable.
- Raw primitives mixed up across domains instead of verified branded primitives minted by a validating
  boundary parser or verifying type guard (never by raw `as`).
- External payloads left as `any` or raw `Record<string, unknown>` past the entry boundary instead of
  `unknown` parsed once into a named domain type (using the project's schema library where present).
- Unverified `as` casts, missing `never` exhaustiveness checks on union switches, and lying type guards
  that return `true` without checking every field they claim.

### Rules and trust

- One rule written in several places, or a client copying the server's rules.
- An action that trusts what the client sends: an identity, a role, a price, an amount.
- A workaround for an internal limitation leaking into the product's rules.

### Structure

- Modules doing several jobs: count their lines and responsibilities.
- A helper rewritten in every file, or the same guard pasted into every handler.
- Error handling that catches one kind of failure and lets the rest crash.
- Boundaries the architecture states but no lint rule enforces.
- Dead code: exports nothing imports.
- Leftovers copied from elsewhere: another project's name, description, storage keys, or dependencies.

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
usually some of these: rules copied instead of shared; trust given to what the client sends; code made and
checked at toy size; another project's code copied with its leftovers; code generated and never read; and
nothing that could fail on any of it.

## Not findings

- What the config's out-of-scope list or the design authority leaves out on purpose.
- Style with no cost that can be stated, to a user or to the next change. What generation leaves behind is
  not style: a stub that pretends hides a missing rule, and a swallowed failure hides a broken one; state
  its cost.
- What a principle or a rejection settled, unless there is new evidence; then it is a reopen proposal.
- What an earlier version cleared, unless what it concerned has changed.

## A finding's card

- Current is the code quoted with its path and lines, and the measurement that shows the problem.
- The new version is the code as it should be, as a diff where it changes code that exists. When the change
  spans many files, give the one that shows its shape and name the rest. A sentence is never the new
  version.
- Prefer durable enforcement in proposals using the four-level enforcement hierarchy (strongest first):
  1. **Architecture**: shape modules and boundaries so the bad path cannot exist.
  2. **Types**: encode the invariant in the type system or schema.
  3. **Lint or CI check**: enforce via a static rule or check whose error message names the fix.
  4. **Behavior test** (with prose or comments last, only when none of the above can hold the rule).
