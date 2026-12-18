# Curated engineering principles

> Loaded on demand during `plan`, `execute`, and `verify`. Apply only the principles relevant to the active ticket; do not invent extra scope to showcase principles.

1. **Laziness Protocol**: Bias toward deletion and the smallest change that solves the problem. Add no speculative abstraction, wrapper, or flag until real repetition demands it.
2. **Foundational Thinking**: Define core types, data structures, ownership, and shared state before writing control flow. Sequence scaffold and verification ahead of features.
3. **Redesign from First Principles**: When a new requirement conflicts with an old shape, reshape the design cleanly as if the requirement had been foundational instead of bolting on special-case patches.
4. **Attack the Premise**: When two or more fixes sharing the same premise fail the same gate, stop writing fixes. Write the underlying premise down and test it directly before touching code again.
5. **Subtract Before You Add**: Before layering new behavior onto tangled code, remove dead code, obsolete flags, and unused indirection first so the addition sits on a simpler base.
6. **Minimize Reader Load**: Optimize for the next engineer reading the code cold. Collapse one-caller wrappers, shrink mutable scope, eliminate hidden state, and keep control flow flat.
7. **Model the Domain**: Replace scattered conditionals and repeated shape checks with explicit domain structures (discriminated unions, state machines, tables, or typed registries).
8. **Boundary Discipline**: Validate and parse untrusted input once at system boundaries (CLI, HTTP, JSON, filesystem, env). Trust validated domain types inside pure business logic.
9. **Type System Discipline**: Make illegal states unrepresentable, brand distinct primitives where mixups hurt, and keep internal types total instead of sprinkling runtime casts.
10. **Make Operations Idempotent**: Design setup, migration, CLI, and lifecycle steps so re-running after a crash or retry converges to the same clean end state.
11. **Migrate Callers Then Delete Legacy APIs**: When replacing an internal API or contract, migrate all callers and delete the legacy path in the same wave — leave no throwaway compatibility shims behind.
12. **Fix Root Causes**: Trace failures to the first place the system went wrong and fix them there. A defensive guard is a fix only when the input state it handles is genuinely valid.
13. **Test Behavior Not Implementation**: Assert observable behavior through public contracts so tests fail when user-visible behavior breaks and keep passing across internal refactors.
14. **Encode Lessons in Structure**: Whenever a mistake or rule repeats, encode it as a type, schema rule, checker assertion, lint rule, or automated test instead of adding more prose.
