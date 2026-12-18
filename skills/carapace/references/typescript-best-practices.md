# TypeScript best practices

> Load when planning, editing, or verifying `.ts` or `.tsx` files. Grounded in `Type System Discipline` and `Boundary Discipline`.

| Rule | Concrete standard |
|---|---|
| **Discriminated unions** | Model state variants with a literal discriminant (e.g. `kind` or `status`) so impossible states cannot be represented. Reject optional-field bags where fields depend on each other. |
| **Verified branded types** | Brand distinct primitives (`string & { readonly __brand: "UserId" }`) when mixups cause bugs. Mint brands only through a verifying type guard or boundary parser (`input is UserId`), never via raw `as`. |
| **Constructive modeling** | Shape types so illegal values cannot be constructed (`readonly [T, ...T[]]` for non-empty lists, `{ startMs, durationMs }` for ranges) instead of relying on comments or repeated runtime checks. |
| **Simplest total type** | Keep `T[]` while operations remain total; strengthen to `NonEmpty<T>` only where the looser type would force `!`, a cast, or an unreachable throw. |
| **`unknown` over `any`** | Treat every external or untyped input as `unknown`. Never leak `any` or raw `Record<string, unknown>` past the boundary. |
| **Boundary schema parsing** | Parse external payloads once where data crosses in (using the repo's schema library such as Zod/Valibot/TypeBox when present) and infer domain types from the schema (`z.infer<typeof ...>`). |
| **No unverified `as` casts** | Every `as` cast bypasses the compiler. Narrow in priority order: discriminant `switch` > `in` > `typeof`/`instanceof` > verifying type guard (`isX`/`hasX`) > `as` only after proof. Never write a lying type guard that returns `true` without checking every claimed field. |
| **`satisfies` over `as`** | Use `satisfies` to validate object shapes against a contract while preserving exact literal and key inference. |
| **`never` exhaustiveness** | Put `const _exhaustive: never = value` in `switch` default arms so adding a union variant fails typecheck immediately. |
| **Schema-derived types** | Derive variants with `Pick`, `Omit`, `Parameters`, `ReturnType`, `Awaited`, and `typeof` before duplicating an interface by hand. |
| **Object arguments** | Prefer named options objects over long positional parameter lists except on hot paths (tokenizers, parsers, per-frame loops). |
| **Real tests & structured logs** | Run real modules and test primitives instead of mock-heavy shells; mock only boundaries you cannot run locally. Use structured diagnostics rather than `console.log` in shipped code. |
