# Interactive UI User-Flow Review (`/carapace show flow` / `/carapace journey`)

> Loaded on demand from `skills/carapace/SKILL.md` or opted into from `references/verify.md`. All root invariants apply.

Use when the user asks to show what was built as a visual user flow (for example `/carapace show flow <scope>`, `/carapace journey <scope>`, or `/carapace show what you built for <ID>`), or when an approved ticket plan opts into a visual flow walkthrough during `verify <ID>`.

`/carapace show flow` / `/carapace journey` requires `capabilities.uiAudit` or `capabilities.devServer` enabled in `.execution-plan-integrity.json` (otherwise preflight returns `capability-disabled`, matching `prompt.mjs`).

## 1. Flow-mapping discipline (read-only)

- **Strictly read-only**: mapping a user flow never authorizes editing product code, creating accounts, sending messages, purchasing, publishing captures, or adding a new commit or merge gate.
- **Shortest complete path first**: put the primary end-to-end happy path on the main horizontal spine from entry to completion (a small change can be 2–3 screens).
- **Branches only where behavior differs**: add collapsible branches only for real behavioral forks — permissions, account state, empty data, loading, validation/error, cancellation, or retry. Every shown action needs a destination or an explicit unverified outcome.
- **Evidence honesty**: separate **observed** behavior (captured in the running app), **source-confirmed** behavior (traced in code without a live capture), and **unverified** gaps. Never fabricate, redraw, composite, or color-invert screenshots, and never invent a missing theme.

## 2. Reuse-first captures & gitignored output

- **Output directory**: write all artifacts under a dedicated gitignored folder `docs/journeys/<slug>/` (`assets/`, `spec.json`, `journey.json`, `site/`) — outside `docs/audit/` and outside `execution-plan-integrity` `requiredGlobs`. Add `docs/journeys/` to `.gitignore` once if it is not already ignored.
- **Reuse before capturing**: check for fresh current-`HEAD` screenshots first (from the active `verify <ID>` rung-5 browser pass or recent `docs/audit/ui/<app>/reports/vN/shots/`). Copy or reference fresh matching captures instead of launching redundant browser runs.
- **Capture only missing states and supported themes**: drive the real app (or real-component preview/fixture when live services are unavailable) to capture missing states. Support `light`-only, `dark`-only, or `light`+`dark` natively — capture only the theme(s) the app actually supports.
- **Server cleanup**: if you start a dev or preview server for capture, kill it immediately once screenshots finish.

## 3. Author `spec.json` and build via CLI

Never read `assets/journey/` implementation or viewer source (`cli.mjs`, `builder.mjs`, `layout.mjs`, `image.mjs`, `viewer/runtime.js`, `viewer/viewer.css`) into context. Invoke the zero-dependency CLI directly:

```bash
node <carapace-skill-path>/assets/journey/cli.mjs layout \
  docs/journeys/<slug>/spec.json \
  -o docs/journeys/<slug>/journey.json \
  --build docs/journeys/<slug>/site
```

Other supported subcommands: `layout --inspect <image> [...]`, `validate <journey.json>`, and `build <journey.json> --output <dir>`.

Concise `spec.json` shape (dimensions, SHA-256 checksums, LQIP, node `x`/`y`, branch bounds, and edge routes are auto-computed):

```json
{
  "id": "<slug>",
  "title": "Checkout flow",
  "subtitle": "Observed on <short-sha>",
  "platform": "desktop-web",
  "defaultProvenance": {
    "sourceRevision": "<git-sha>",
    "device": "Desktop 1440x900",
    "runtime": "Chromium",
    "locale": "en-US",
    "captureDate": "2026-12-18T00:00:00Z",
    "fixture": false
  },
  "screens": {
    "entry": {
      "title": "Cart",
      "variants": {
        "light": { "src": "assets/cart-light.png" }
      }
    }
  },
  "nodes": [
    { "id": "entry", "kind": "screen", "screen": "entry", "title": "Cart", "state": "2 items", "nextLabel": "Checkout" },
    { "id": "done", "kind": "text", "title": "Order confirmed", "state": "Receipt rendered" }
  ],
  "branches": [
    {
      "id": "card-declined",
      "from": "entry",
      "title": "Payment error",
      "action": "Declined card",
      "nodes": [
        { "id": "err", "kind": "text", "title": "Inline error", "state": "Input preserved; retry enabled" }
      ]
    }
  ]
}
```

- Every `variants` entry must point inside `assets/` (`.png`, `.jpg`, `.jpeg`, `.webp`), with `light`, `dark`, or both.
- Only explicit failures/refusals use `"tone": "error"` on edges; normal paths stay neutral.

## 4. Deliver concisely

- **No extra ceremony**: do **not** create a `REVIEW.md` status doc and do **not** run a per-run viewer-chrome QA checklist (Carapace tests the viewer itself).
- **Plain-text handoff**: reply with:
  1. The offline static entry path: `docs/journeys/<slug>/site/index.html` (self-contained, zero remote network requests).
  2. Verified coverage: `HEAD` SHA, themes captured, main spine + branch states observed vs. source-confirmed, and any reused captures.
  3. Concrete limitations or unverified paths (labeled `measured`, `inferred`, or `guess`).
