# Prompt deepening and domain reframing (`sharpen` / `reframe`)

> Strictly **read-only**. Triggered via plain English (`/carapace sharpen <rough idea>` or `/carapace reframe <rough idea>`) before planning fuzzy work. Mutates no files and starts no execution.

## Mode A: Sharpen (`/carapace sharpen <rough idea>`)

Make the user's request **deeper, not bigger**, then rewrite it into a concrete prompt ready for `/carapace plan` or `/carapace run`.

Before rewriting, answer four specific questions grounded in the current repository:
1. **Expert gap**: what a strong practitioner in this domain would check or design here that the rough prompt does not ask for yet.
2. **Rawest source**: the rawest files, specs, traces, or contracts to start from instead of summarized second-hand assumptions.
3. **Specific methods and tools**: the exact verification methods, harnesses, or craft playbooks (`references/craft-playbooks.md`) that fit the task.
4. **External proof**: what objective check — other than the agent or user eyeballing it — proves the result is right.

Then output a single rewritten `/carapace ...` prompt that:
- asks to prototype (`spike-first: yes`) any choice an experiment can settle and recommend an option from observed output;
- leaves genuine product or preference choices for the maintainer to decide.

## Mode B: Reframe (`/carapace reframe <rough idea>`)

Teach the maintainer the exact domain vocabulary for what they are building, grounded in their own files and description.

If the description could map to multiple distinct problems, first list the 2–3 candidate problems with the distinguishing term and signal for each, pick the best fit, and explain why. Then provide:
1. **8–12 ranked domain terms**: ordered by how much each changes the design. For each: plain one-sentence meaning, which part of the user's request it names, one real system/paper/project using that term (cite only verified sources; cut any unverified link), and what concrete instruction it unlocks.
2. **2–3 neighboring fields**: fields that solved the same problem shape under different names, what carries over, and where the analogy breaks.
3. **Blind spots**: important constraints or edge cases the rough description omitted.
4. **Rewritten description**: the user's goal rewritten cleanly with the sharper terminology, ready to feed into `/carapace plan`.
