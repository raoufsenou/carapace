# Technical writing standard

> Load for `DOCUMENTATION` tickets, READMEs, RFCs, PR briefings, audit reports, and user-facing close replies.

## 1. Pick one Diátaxis mode per document

Never mix modes in the same document; split and link instead.
- **Tutorial (learning by doing)**: guided sequence with a visible result at each step; keep explanation to one clause plus a link.
- **How-to (steps to a goal)**: assume competence, use direct commands, allow forks, and name the guide by the task.
- **Reference (lookup facts)**: dry, complete, exact, mirroring the structure of the thing described; no opinions.
- **Explanation (understanding and why)**: one bounded topic covering context, design decisions, constraints, and alternatives.

## 2. Concise developer style

- Write so a tired engineer understands on the first read; cut every word that does no work.
- Name real symbols, file paths, flags, and commands instead of vague descriptions.
- Use active voice, present tense, short plain words (`use`, not `utilize`), and sentence-case headings.
- Put the warning or condition before the step it guards. One instruction or thought per sentence.
- Keep modifiers (`only`, `not`) next to the word they modify, and ensure every `it` or `this` has one clear antecedent.
- Use numbered lists for sequences, bullets for unordered sets, and code font for code/paths/flags.

## 3. Unslopped, evidence-labeled prose (`unslop`)

Apply this mechanical checklist when writing or cleaning (`unslop` / `clean prose`) docs, READMEs, CLI copy, API errors, RFCs, or audit reports:

- Cut trailing `-ing` filler phrases (`highlighting...`, `ensuring...`, `underscoring...`, `showcasing...`).
- Cut vague attributions (`experts say`, `industry standard`, `best practices`).
- Cut banned AI vocabulary (`additionally`, `crucial`, `delve`, `enhance`, `foster`, `landscape`, `pivotal`, `showcase`, `testament`, `underscore`, `vibrant`, `seamless`, `powerful`, `leverage`).
- Cut copula dodging (`serves as`, `boasts`, `features`, `stands as`) — use `is` or `has`.
- Cut `"not just X, but Y"` / `"not merely X; it's Y"` constructions and forced rule-of-three lists.
- Cut em-dash and parenthetical crutches and bold-label restatements (`**Clarity**: ensures clarity...`).
- Cut abstract metaphor nouns (`substrate`, `wedge`, `vector`, `nexus`, `primitive`, `harness`, `surface`, `scaffolding`, `paradigm`, `ratchet`, `north star`, `flywheel`).
- Cut chatbot openers/closers (`"I hope this helps"`, `"Let me know if..."`), decorative emojis, and generic sentences that could be copied unchanged into another repository.
- State what changed and how it works rather than how it feels.
- Label every claim that is not directly verified by an observed run as **`measured`**, **`inferred`**, or **`guess`**.
- Keep PR briefings short and scannable (under ~40 lines): `Why`, `What changed`, `Scope`, `Tradeoffs`, `Blast Radius`, `Verification` — link long logs or tables rather than pasting raw dumps.
- Never make a count or tree claim you did not verify at the current head.
