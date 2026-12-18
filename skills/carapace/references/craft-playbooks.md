# Task-shaped craft playbooks

> This reference is loaded on demand during `plan`, `execute`, and `verify`. Select the playbook that matches the ticket's shape; do not run playbooks that do not apply.

## 1. Bug fix

Be scientific. Every shipped line must trace to runtime evidence; belt-and-suspenders edits that "might help" do not ship.
1. **Reproduce first**: trigger the failure on the real surface (test, CLI, or app harness) before editing code.
2. **Binary-search the cause**: form candidate hypotheses (using `git log` / `why` for regression history), split the problem space with runtime evidence or temporary instrumentation, and eliminate until one root mechanism survives.
3. **Shape the fix**: if the fix crosses a function or module boundary, sketch two shapes (`architect`) before coding.
4. **Failing-test-first TDD (optional)**: when a cheap local test path exists, land or verify the failing regression test before the fix; skip TDD when the repro is expensive or integration-heavy.
5. **Prove on the same surface**: re-run the exact failing repro and confirm it now passes. Remove temporary instrumentation.

## 2. Feature

1. **Name the data shape first** and trace every touched boundary.
2. **Architect two shapes**: for any boundary-crossing feature, sketch two distinct designs (types, signatures, module boundaries) and pick the one where each state has one owner and callers need to know least.
3. **Decompose along seams**: keep shared foundations sequential and isolate independent slices so work stays verifiable in small units.
4. **Verify end-to-end**: run the real entry point through to its consumer or observable effect, not just isolated mocks.

## 3. Refactoring

1. **Characterization pin first**: write or confirm a behavior-level test/snapshot proving current observable behavior before moving code.
2. **Subtract before adding**: remove dead paths and migrate callers + delete legacy APIs in one wave rather than leaving compatibility shims.
3. **Behavior-preserving moves**: make small verified steps, keeping the characterization pin green after each move.
4. **Reader-load check**: confirm the result reduces indirection, collapses one-caller wrappers, and shrinks mutable scope.

## 4. Perf issue & Hillclimb

Tie every performance claim to a vetted measurement; never estimate speedups from reading code.

### Seven performance mantras (try in order, cheapest first)
1. **Don't do it**: delete work whose result nothing uses.
2. **Do it, but don't do it again**: cache or memoize invariant work.
3. **Do it less**: reduce frequency, batch size, or iteration count.
4. **Do it later**: defer off the critical path.
5. **Do it when they're not looking**: precompute or warm asynchronously.
6. **Do it concurrently**: parallelize independent work.
7. **Do it cheaper**: optimize the algorithm, data layout, or hot loop.

Stop as soon as an earlier mantra meets `Result criteria`.

### Hillclimb loop (sustained metric improvement)
1. **Ground workload & freeze harness**: pick one realistic workload, one metric, direction, and a stop predicate. Vet the harness with `benchmark-checklist` below, make it print error and work counts, record the baseline and regression gate, then freeze the harness.
2. **One hypothesis per iteration**: change one thing, run the frozen harness + regression gate, keep only if the metric moves past run-to-run noise with tests green, otherwise revert in full. Log attempts in a gitignored `decision.tsv`.
3. **Push past the first plateau**: after consecutive rejects, pivot mantra category or re-read the profile; never sacrifice correctness or simplicity for noise-level gains.

### `benchmark-checklist` (7 vetting questions)
Vet every baseline and every reported speedup or regression against these seven questions before trusting or reporting the number:
1. **Why not double?** Name the actual limiter from a separate profile run (CPU, I/O, syscall, lock, or load generator).
2. **Was it tuned?** Compare release/production builds, flags, caches, and data sizes fairly on both sides.
3. **Did it break limits?** Sanity-check against hardware and Amdahl's Law ceilings; impossible gains mean a cache hit, no-op, or bug.
4. **Did it error?** Count failures and verify output correctness; fast errors are not speedups.
5. **Does it reproduce?** Run at least 5 alternating iterations (`A, B, A, B, ...`) and report median and range; gaps inside noise are inconclusive.
6. **Does it matter?** Measure the end-to-end user path alongside any micro-benchmark and report its share of total time.
7. **Did it even happen?** Confirm timed work actually executed (awaited promises, consumed iterators, non-eliminated results, bytes written).

Mark the verdict `inconclusive` whenever the limiter is unknown, a side ran untuned, or questions 4 and 7 were skipped.

## 5. Runtime & Trace Forensics

Deliver a cited diagnosis from real artifacts, not guesses from source.
- **Runtime forensics (live process)**: capture a live CPU profile, heap snapshot, or CDP trace on the running process; inject lightweight instrumentation only to prove the mechanism; map hot frames or GC retainer chains back to exact `file:line` and symbol.
- **Trace forensics (existing artifact)**: load existing `.cpuprofile`, `.heapsnapshot`, or `.json.gz` captures into SQLite (one row per sample/frame/node) so queries find the hot call tree or retainer chain deterministically. Diff paired before/after captures when available; otherwise mark the finding as the strongest artifact-supported hypothesis.

## 6. Visual parity

Pixel-exact equivalence is verified by image diff against a frozen baseline, never by eye.
1. **Freeze baseline first**: capture screenshots of the current component/screen across its states before migrating. No baseline, no parity claim.
2. **Anti-shortcut clauses**: never edit the baseline, weaken the harness, or distort component structure to force a diff to pass. If the baseline itself looks wrong, stop and ask the maintainer.
3. **Migrate one unit at a time**: shared primitives first, then individual components; nonzero pixel diff fails until investigated and resolved.

## 7. Figure-it-out (large cross-cutting migrations)

Use when a ticket spans a large migration or multi-part change that fits no narrower playbook:
1. **Frame**: state a falsifiable definition of done, quantified scope, and rigor level (higher for one-way doors and high blast radius).
2. **Baseline-first harness**: build the verification harness and capture the pre-change baseline before touching target code.
3. **Verifiable units**: sequence riskiest unknowns first; verify each unit against the real artifact before starting the next.
4. **Honest verdicts**: classify every check as `VERIFIED`, `NOT VERIFIED`, or `INCONCLUSIVE`. `INCONCLUSIVE` is never a pass.

## 8. Prototype (throwaway spikes)

Use for `spike-first: yes` assumptions or empirical/visual design forks that an experiment can settle cheaply.
1. **State the decision**: every prototype exists to answer one concrete behavioral, timing, or layout question.
2. **Isolate in a scratch directory**: build throwaway code outside production source (no abstractions, no production framework bloat). Put competing variants behind one simple switcher when comparing options.
3. **Observe on the real surface**: record the observed output, timing, or screenshots.
4. **Discard and report**: state plainly that the prototype is throwaway, present tradeoffs and one recommendation, then build the chosen direction cleanly under `Feature`.
