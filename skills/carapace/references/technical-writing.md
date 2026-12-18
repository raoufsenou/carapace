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

## 3. Unslopped, evidence-labeled prose

- Cut AI filler and tells: no vague superlatives (`crucial`, `pivotal`, `vibrant`, `delve`, `leverage`, `landscape`), no `"not just X, but Y"`, no decorative emojis, no chatbot openers/closers (`"I hope this helps"`, `"Let me know if..."`), and no generic conclusions.
- State what changed and how it works rather than how it feels. Cut any sentence that could be copied unchanged into another repository.
- Label every claim that is not directly verified by an observed run as **`measured`**, **`inferred`**, or **`guess`**.
- Keep PR briefings short and scannable (under ~40 lines): `Why`, `What changed`, `Scope`, `Tradeoffs`, `Blast Radius`, `Verification` — link long logs or tables rather than pasting raw dumps.
- Never make a count or tree claim you did not verify at the current head.
