import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import {
  CAPABILITY_KEYS,
  CAPABILITY_PROFILES,
} from '../execution-plan-integrity/assets/checker/check-execution-plan.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '../..')
const skill = readFileSync(join(here, 'SKILL.md'), 'utf8')

test('every workflow reference in SKILL.md resolves one level deep', () => {
  const refs = [...skill.matchAll(/`references\/([\w.-]+\.md)`/g)].map((match) => match[1])
  for (const expected of [
    'help.md',
    'setup.md',
    'audit.md',
    'decide.md',
    'plan.md',
    'execute.md',
    'verify.md',
    'run.md',
    'craft-playbooks.md',
    'principles.md',
    'typescript-best-practices.md',
    'technical-writing.md',
    'sharpen.md',
    'journey.md',
    'capabilities.md',
    'agents.md',
  ]) {
    assert.ok(refs.includes(expected), `SKILL.md must point to references/${expected}`)
  }
  for (const ref of refs) {
    assert.equal(ref.includes('/'), false, `reference must be one level deep: ${ref}`)
    assert.equal(existsSync(join(here, 'references', ref)), true, `missing references/${ref}`)
  }
  assert.ok(skill.split('\n').length <= 160, `SKILL.md must stay <= 160 lines (got ${skill.split('\n').length})`)
})

test('SKILL.md and references are harness-neutral: no legacy tool clutter, plain-text menus, and .worktree/ paths (REQ-MH-8)', () => {
  for (const forbidden of ['mcp__carapace__progress', 'mcp__carapace__step', 'TodoWrite', 'update_plan', 'run_workflow', 'ToolSearch', 'Broken-present']) {
    assert.equal(skill.includes(forbidden), false, `SKILL.md must not reference legacy tool/term: ${forbidden}`)
  }
  assert.match(skill, /plain-text numbered options/i)
  assert.match(skill, /Never invoke modal UI question prompts/i)
  assert.match(skill, /\.worktree\/<name>/)

  const run = readFileSync(join(here, 'references/run.md'), 'utf8')
  const setup = readFileSync(join(here, 'references/setup.md'), 'utf8')
  const plan = readFileSync(join(here, 'references/plan.md'), 'utf8')
  const decide = readFileSync(join(here, 'references/decide.md'), 'utf8')
  assert.match(run, /\.worktree\//)
  assert.match(setup, /\.worktree\//)
  assert.match(plan, /plain text/i)
  assert.match(decide, /plain text/i)
})

test('setup.md instructs proposing an initial profile from appProfile without silent writes (REQ-RW-12)', () => {
  const setup = readFileSync(join(here, 'references/setup.md'), 'utf8')
  assert.match(setup, /appProfile/)
  assert.match(setup, /suggestedProfile/)
  assert.match(setup, /propose/i)
  assert.match(setup, /never silently write/i)
  assert.match(setup, /skills\/execution-plan-integrity\/assets\/execution-plan-integrity\.schema\.json/)
  for (const profile of [...Object.keys(CAPABILITY_PROFILES), 'custom']) {
    assert.ok(setup.includes(`\`${profile}\``), `setup.md should name profile ${profile}`)
  }
})

test('capabilities.md names the published JSON Schema, all keys/profiles, drift checks, and stateless git diff conflict (REQ-RW-12, REQ-RW-13)', () => {
  const capabilities = readFileSync(join(here, 'references/capabilities.md'), 'utf8')
  const schemaRelPath = 'skills/execution-plan-integrity/assets/execution-plan-integrity.schema.json'
  assert.ok(capabilities.includes(schemaRelPath), `capabilities.md must name ${schemaRelPath}`)
  assert.equal(existsSync(join(repoRoot, schemaRelPath)), true, `missing ${schemaRelPath} on disk`)

  for (const key of CAPABILITY_KEYS) {
    assert.ok(capabilities.includes(`\`${key}\``), `capabilities.md must document capability ${key}`)
  }
  for (const profile of [...Object.keys(CAPABILITY_PROFILES), 'custom']) {
    assert.ok(capabilities.includes(`\`${profile}\``), `capabilities.md must document profile ${profile}`)
  }
  assert.match(capabilities, /drift/)
  assert.match(capabilities, /all five capabilities/i)
  assert.match(capabilities, /uncommittedChange/)
  assert.match(capabilities, /uncommitted-capability-change/)
  assert.match(capabilities, /stateless `git diff`/i)
  assert.match(capabilities, /no persisted sidecar state file/i)
})

test('agents.md, SKILL.md, run.md, and audit.md enforce D-MODEL-INHERIT and harness-neutral worker conventions (REQ-MH-8)', () => {
  const agents = readFileSync(join(here, 'references/agents.md'), 'utf8')
  const run = readFileSync(join(here, 'references/run.md'), 'utf8')
  const audit = readFileSync(join(here, 'references/audit.md'), 'utf8')
  const schemaRelPath = 'skills/execution-plan-integrity/assets/execution-plan-integrity.schema.json'

  assert.ok(agents.includes(schemaRelPath), `agents.md must name ${schemaRelPath}`)
  assert.equal(existsSync(join(repoRoot, schemaRelPath)), true, `missing ${schemaRelPath} on disk`)

  for (const agent of ['carapace-advisor', 'carapace-worker', 'carapace-verifier', 'carapace-challenger']) {
    assert.ok(agents.includes(`\`${agent}\``), `agents.md must document ${agent}`)
    assert.ok(run.includes(`\`${agent}\``), `run.md must document ${agent}`)
  }
  assert.match(agents, /agents\/carapace-\*\.md/i)
  assert.match(agents, /mode: subagent/)
  assert.match(agents, /no `name:`, `model:`, `tools:`, or `effort:`/i)
  assert.match(agents, /carapace-challenger/)
  assert.match(agents, /carapace-verifier/)

  for (const [label, doc] of [
    ['SKILL.md', skill],
    ['references/agents.md', agents],
    ['references/run.md', run],
    ['references/audit.md', audit],
  ]) {
    assert.match(doc, /omit.*`model`|never pass a model override/i, `${label} must preserve D-MODEL-INHERIT model ban`)
    assert.ok(doc.includes('agents.packageManager'), `${label} must reference agents.packageManager`)
    assert.ok(doc.includes('agents.extraRules'), `${label} must reference agents.extraRules`)
    assert.match(doc, /references\/agents\.md|Harness spawning table/i, `${label} must defer delegation mechanics to references/agents.md`)
  }

  assert.doesNotMatch(skill, /Always use `pnpm`/i, 'SKILL.md must not hardcode Always use `pnpm`')
})

test('playbooks, README, and status plumbing define inline-by-default (--delegate / --inline) and ticket lifecycle (REQ-TL-2, REQ-TL-5..REQ-TL-15)', () => {
  const agents = readFileSync(join(here, 'references/agents.md'), 'utf8')
  const plan = readFileSync(join(here, 'references/plan.md'), 'utf8')
  const execute = readFileSync(join(here, 'references/execute.md'), 'utf8')
  const verify = readFileSync(join(here, 'references/verify.md'), 'utf8')
  const run = readFileSync(join(here, 'references/run.md'), 'utf8')
  const decide = readFileSync(join(here, 'references/decide.md'), 'utf8')
  const audit = readFileSync(join(here, 'references/audit.md'), 'utf8')
  const readme = readFileSync(join(repoRoot, 'README.md'), 'utf8')
  const configSource = readFileSync(join(here, 'assets/config.mjs'), 'utf8')
  const coreSource = readFileSync(join(here, 'assets/core.mjs'), 'utf8')
  const promptSource = readFileSync(join(here, 'assets/prompt.mjs'), 'utf8')

  assert.ok(configSource.includes("if (flag === '--inline')"), 'config.mjs must parse --inline')
  assert.ok(configSource.includes("if (flag === '--delegate')"), 'config.mjs must parse --delegate')
  assert.ok(configSource.includes("flag === '--discuss'"), 'config.mjs must parse --discuss')
  assert.ok(configSource.includes('[--yolo] [--discuss] [--inline] [--delegate]'), 'status.mjs usage must advertise the four mode flags')
  assert.equal(configSource.includes('[--no-yolo]'), false, 'status.mjs usage must not advertise --no-yolo (REQ-TL-5)')
  assert.ok(coreSource.includes('inlineSource:'), 'core.mjs must expose gate.inline and gate.inlineSource')
  assert.ok(coreSource.includes('yoloSource:'), 'core.mjs must expose gate.yolo and gate.yoloSource')
  assert.ok(promptSource.includes('export function parseInlineFlag'), 'prompt.mjs must parse inline/delegate flags in prompt text')
  assert.ok(promptSource.includes('export function parseYoloFlag'), 'prompt.mjs must parse yolo/discuss flags in prompt text')
  assert.ok(promptSource.includes('export function parsePromptAction'), 'prompt.mjs must parse plan/execute/verify actions')

  for (const [label, doc] of [
    ['SKILL.md', skill],
    ['references/agents.md', agents],
    ['references/run.md', run],
    ['references/audit.md', audit],
    ['README.md', readme],
  ]) {
    assert.ok(doc.includes('--inline'), `${label} must document --inline`)
    assert.ok(doc.includes('--delegate'), `${label} must document --delegate`)
    assert.match(doc, /gate\.inline|no subagents/i, `${label} must explain how inline mode is selected`)
    assert.equal(doc.includes('--no-yolo'), false, `${label} must show --discuss, not --no-yolo (REQ-TL-5)`)
  }
  assert.ok(skill.includes('`carapace-*` agent'), 'SKILL.md must say inline spawns no carapace agent')
  assert.match(skill, /Inline execution \(`--inline` default; `--delegate` to opt in\)/)
  assert.match(run, /Inline variant/)
  assert.match(audit, /Inline variant/)
  assert.match(agents, /Inline mode bypasses this contract/)
  assert.match(readme, /Inline execution \(default; `--delegate` to opt in\)/)

  // REQ-TL-2, REQ-TL-6, REQ-TL-14, REQ-TL-15 in plan.md
  assert.match(plan, /\(Recommended\)/)
  assert.match(plan, /exactly one/i)
  assert.match(plan, /Phase: planned/)
  assert.match(plan, /Revision: 1/)
  assert.match(plan, /Approval: pending/)
  assert.match(plan, /## Assumptions/)
  assert.match(plan, /## Result criteria/)
  assert.match(plan, /## Discoveries/)
  assert.match(plan, /auto-approve.*no exception/i)
  assert.match(plan, /never reopen/i)

  // REQ-TL-7, REQ-TL-14, REQ-TL-15 in execute.md
  assert.match(execute, /spike-first/i)
  assert.match(execute, /deviation/i)
  assert.match(execute, /two-question rule/i)
  for (const cls of ['gap', 'deviation', 'amendment', 'follow-up', 'rethink']) {
    assert.ok(execute.includes(`\`${cls}\``), `execute.md must document discovery class ${cls}`)
  }
  assert.match(execute, /Phase: executed/)
  assert.match(execute, /never.*writes the closure proof|never.*marks.*DONE/i)

  // REQ-TL-8, REQ-TL-14, REQ-TL-15, REQ-AR-2 in verify.md
  assert.match(verify, /carapace-verifier/i)
  assert.match(verify, /self-verified \(inline\)/)
  assert.match(verify, /Result criteria/)
  assert.match(verify, /unclassified.*unresolved|unresolved.*unclassified/i)
  assert.match(verify, /workflow\.maxVerifyRetries/)
  assert.match(verify, /workflow\.maxRethinks/)
  assert.match(verify, /Phase: verified/)

  // REQ-TL-9 in run.md and decide.md
  assert.match(run, /never skip verify/i)
  assert.match(decide, /Approval: verdict/i)
  assert.match(decide, /Never skip `verify`/)

  // REQ-TL-11 in README.md
  assert.match(readme, /\/carapace plan <ID>/)
  assert.match(readme, /\/carapace execute <ID>/)
  assert.match(readme, /\/carapace verify <ID>/)
  assert.match(readme, /workflow\.yolo|"yolo": false/)
  assert.match(readme, /maxVerifyRetries/)
  assert.match(readme, /maxRethinks/)

  // Lifecycle migration and legacy-doc gating across playbooks and README
  const setup = readFileSync(join(here, 'references/setup.md'), 'utf8')
  assert.match(setup, /State 1D/)
  assert.match(setup, /lifecycleMigration\.needed/)
  assert.match(setup, /\/carapace migrate/)
  assert.match(setup, /Never silently set `"yolo": true`/i)
  assert.match(setup, /Never silently mark a migrated legacy doc `Phase: approved`/i)
  assert.match(skill, /lifecycle-migration-needed/)
  assert.match(skill, /\/carapace migrate/)
  assert.match(execute, /Legacy `Locked` design docs without a `Phase:` line are \*\*not\*\* pre-approved/i)
  assert.match(run, /`LEGACY` design doc/)
  assert.match(readme, /\/carapace migrate/)
  assert.match(readme, /lifecycle-migration-needed/)
})

test('agents.md and verify.md document opt-in agents.panel.challengeModels while preserving D-MODEL-INHERIT (REQ-OPC-4)', () => {
  const agents = readFileSync(join(here, 'references/agents.md'), 'utf8')
  const verify = readFileSync(join(here, 'references/verify.md'), 'utf8')

  assert.match(agents, /agents\.panel\.challengeModels/)
  assert.match(agents, /agents\.panel\.enabled/)
  assert.match(agents, /carapace-challenger/)
  assert.match(agents, /providerID\/modelID/)
  assert.match(agents, /--delegate/)
  assert.match(agents, /uncommitted-capability-change/)
  assert.match(agents, /D-MODEL-INHERIT/)

  assert.match(verify, /agents\.panel\.challengeModels/)
  assert.match(verify, /agents\.panel\.enabled/)
  assert.match(verify, /carapace-challenger/)
  assert.match(verify, /--delegate/)
  assert.match(verify, /inherited session model/i)
  assert.match(verify, /D-MODEL-INHERIT/)
})

test('PSTACK-CRAFT-AND-HELP: /carapace help, craft playbooks, principles, TS/writing/sharpen, lifecycle upgrades, and worker scope bar (REQ-PCH-1..REQ-PCH-4)', () => {
  const help = readFileSync(join(here, 'references/help.md'), 'utf8')
  const craft = readFileSync(join(here, 'references/craft-playbooks.md'), 'utf8')
  const principles = readFileSync(join(here, 'references/principles.md'), 'utf8')
  const ts = readFileSync(join(here, 'references/typescript-best-practices.md'), 'utf8')
  const writing = readFileSync(join(here, 'references/technical-writing.md'), 'utf8')
  const sharpen = readFileSync(join(here, 'references/sharpen.md'), 'utf8')
  const plan = readFileSync(join(here, 'references/plan.md'), 'utf8')
  const execute = readFileSync(join(here, 'references/execute.md'), 'utf8')
  const verify = readFileSync(join(here, 'references/verify.md'), 'utf8')
  const run = readFileSync(join(here, 'references/run.md'), 'utf8')
  const setup = readFileSync(join(here, 'references/setup.md'), 'utf8')
  const decide = readFileSync(join(here, 'references/decide.md'), 'utf8')

  // REQ-PCH-1: read-only /carapace help
  assert.match(skill, /\/carapace help/)
  assert.match(skill, /references\/help\.md/)
  assert.match(help, /strictly read-only/i)
  assert.match(help, /status\.mjs --root <repo> --json/)
  assert.match(help, /copy-ready/i)

  // REQ-PCH-2: on-demand references
  for (const heading of ['Bug fix', 'Feature', 'Refactoring', 'Perf issue & Hillclimb', 'benchmark-checklist', 'Runtime & Trace Forensics', 'Visual parity', 'Figure-it-out', 'Prototype']) {
    assert.ok(craft.includes(heading), `craft-playbooks.md must cover ${heading}`)
  }
  assert.match(craft, /VERIFIED.*NOT VERIFIED.*INCONCLUSIVE/)
  for (const principle of [
    'Laziness Protocol',
    'Foundational Thinking',
    'Redesign from First Principles',
    'Attack the Premise',
    'Subtract Before You Add',
    'Minimize Reader Load',
    'Model the Domain',
    'Boundary Discipline',
    'Type System Discipline',
    'Make Operations Idempotent',
    'Migrate Callers Then Delete Legacy APIs',
    'Fix Root Causes',
    'Test Behavior Not Implementation',
    'Encode Lessons in Structure',
  ]) {
    assert.ok(principles.includes(principle), `principles.md must include ${principle}`)
  }
  for (const token of ['Discriminated unions', 'branded types', 'Constructive modeling', '`unknown` over `any`', 'No unverified `as` casts', '`satisfies`', '`never` exhaustiveness', 'Boundary schema parsing', 'Schema-derived types']) {
    assert.ok(ts.toLowerCase().includes(token.toLowerCase()), `typescript-best-practices.md must cover ${token}`)
  }
  for (const token of ['Diátaxis', 'Tutorial', 'How-to', 'Reference', 'Explanation', 'measured', 'inferred', 'guess']) {
    assert.ok(writing.includes(token), `technical-writing.md must cover ${token}`)
  }
  assert.match(sharpen, /read-only/i)
  assert.match(sharpen, /sharpen/i)
  assert.match(sharpen, /reframe/i)

  // REQ-PCH-3: lifecycle upgrades
  assert.match(plan, /architect/i)
  assert.match(plan, /`why`/)
  assert.match(plan, /No is an acceptable answer/)
  assert.match(plan, /craft-playbooks\.md/)

  assert.match(execute, /Restate the goal/i)
  assert.match(execute, /prototype/i)
  assert.match(execute, /Attack the Premise/)
  assert.match(execute, /Never auto-commit `wip:`/i)
  assert.match(execute, /do not redo verified work/i)

  assert.match(verify, /interrogate/)
  assert.match(verify, /blast-radius/)
  assert.match(verify, /the one fact it's safe because of/i)
  assert.match(verify, /rung 4\+/)
  assert.match(verify, /benchmark-checklist/)
  assert.match(verify, /keep-list/i)
  assert.match(verify, /git patch-id/)
  assert.match(verify, /fresh subagents by default/i)

  assert.match(run, /Fresh subagents by default/i)
  assert.match(run, /git patch-id/)

  for (const section of ['`Launch`', '`Doctor`', '`Drive`', '`Evidence`', '`Cleanup`', 'preserving proof artifacts']) {
    assert.ok(setup.includes(section), `setup.md must document verification harness ${section}`)
  }

  assert.match(decide, /No is an acceptable answer/)
  assert.match(decide, /measured.*inferred.*guess/)
  assert.match(skill, /measured.*inferred.*guess/)
  assert.match(skill, /unslopped/i)

  // REQ-PCH-4, REQ-NC-2, REQ-AR-1: worker scope bar rules in consolidated carapace-worker.md (without leaked worker.md filename)
  const workerContent = readFileSync(join(repoRoot, 'agents', 'carapace-worker.md'), 'utf8')
  assert.match(workerContent, /The bar in the brief is the whole bar/i, 'carapace-worker.md must include scope bar rule')
  assert.match(workerContent, /report pre-existing base problems in one line/i, 'carapace-worker.md must include base-problem rule')
  assert.equal(workerContent.includes('worker.md'), false, 'carapace-worker.md must not leak pstack worker.md filename')
})

test('PSTACK-APP-SLOP-AUDIT: upgraded non-ui.md, ui.md, and fixing.md preserve zero-browser rule and align .worktree/ paths (REQ-ASA-1..REQ-ASA-4)', () => {
  const nonUi = readFileSync(join(repoRoot, 'skills/app-slop-audit/references/non-ui.md'), 'utf8')
  const ui = readFileSync(join(repoRoot, 'skills/app-slop-audit/references/ui.md'), 'utf8')
  const fixing = readFileSync(join(repoRoot, 'skills/app-slop-audit/references/fixing.md'), 'utf8')

  // REQ-ASA-1 + Risk guard (zero-browser rule preserved)
  assert.match(nonUi, /No\s+browser and no screenshot/i)
  for (const token of [
    'discriminated unions',
    'verified branded primitives',
    'Record<string, unknown>',
    'never` exhaustiveness',
    'lying type guards',
    'keep-list',
    'eslint-disable',
    '@ts-ignore',
    '@ts-expect-error',
    'IMPORTANT / do not remove',
    'four-level enforcement hierarchy',
    'Behavior vs. implementation',
    'benchmark-checklist',
    'SQLite',
    '5-rung blast-radius',
    'rung 4+',
  ]) {
    assert.ok(nonUi.toLowerCase().includes(token.toLowerCase()), `non-ui.md must cover ${token}`)
  }

  // REQ-ASA-2
  for (const token of [
    'AI-writing copy tells',
    'not just X, but Y',
    'decorative emojis',
    'visual parity baselines',
    'anti-shortcut clauses',
    'Sub-features',
    'How to get to it',
    'Driving it',
    'Gotchas',
  ]) {
    assert.ok(ui.toLowerCase().includes(token.toLowerCase()), `ui.md must cover ${token}`)
  }

  // REQ-ASA-3 & REQ-NC-2
  for (const token of [
    'Characterization pin',
    'One-wave legacy deletion',
    'Attack the Premise',
    'worker scope-bar discipline',
    'git patch-id',
    '.worktree/<audit>-apply-<app>',
  ]) {
    assert.ok(fixing.includes(token), `fixing.md must cover ${token}`)
  }
  assert.equal(fixing.includes('worker.md'), false, 'fixing.md must not leak pstack worker.md filename')
  assert.equal(fixing.includes('../<project>-<audit>-apply/<app>'), false, 'fixing.md must replace old ../<project>-<audit>-apply path')
})

test('OC-WORKTREE-AUDIT-STATUS: run.md documents local-only worktreeAudit buckets and human-gated cleanup (REQ-WAS-2)', () => {
  const run = readFileSync(join(here, 'references/run.md'), 'utf8')
  for (const token of ['worktreeAudit', 'active-batch', 'safe-to-prune', 'review-wip', 'review-unmerged', 'never run `git fetch`', 'explicit confirmation']) {
    assert.ok(run.toLowerCase().includes(token.toLowerCase()), `run.md must document ${token}`)
  }
})

test('OC-NATIVE-CLEANUP: dead Claude/Codex artifacts removed, carapace-challenger wired, and requirements/batch contradictions resolved (REQ-NC-1..REQ-NC-5)', () => {
  // REQ-NC-1: orphaned artifacts deleted
  for (const removed of ['hooks', 'types/index.d.ts', 'scripts/check-live-tools-guard.mjs', 'skills/carapace/agents/openai.yaml']) {
    assert.equal(existsSync(join(repoRoot, removed)), false, `${removed} must be deleted`)
  }

  // REQ-NC-3: dedicated read-only carapace-challenger exists and is documented
  const challengerPath = join(repoRoot, 'agents/carapace-challenger.md')
  assert.equal(existsSync(challengerPath), true, 'agents/carapace-challenger.md must exist')
  const challenger = readFileSync(challengerPath, 'utf8')
  assert.match(challenger, /^mode: subagent$/m)
  assert.match(challenger, /action: edit/)
  assert.match(challenger, /action: subagent/)
  assert.match(challenger, /interrogate/)
  assert.match(challenger, /blast-radius/)
  assert.match(skill, /carapace-challenger/)
  const readme = readFileSync(join(repoRoot, 'README.md'), 'utf8')
  assert.match(readme, /carapace-challenger/)

  // REQ-NC-4 & REQ-MH-1: install.mjs keeps OPENCODE_BODY_REPLACEMENTS removed (now supports explicit --target/--scope per D-MULTI-HARNESS-INSTALL)
  const installSrc = readFileSync(join(repoRoot, 'scripts/install.mjs'), 'utf8')
  assert.equal(installSrc.includes('OPENCODE_BODY_REPLACEMENTS'), false)
  assert.equal(installSrc.includes('--target'), true)

  // REQ-NC-5 & REQ-AR-3..4: deleted requirements.md folded into plan.md; run.md forbids executor workers writing closure proofs
  assert.equal(existsSync(join(here, 'references/requirements.md')), false, 'requirements.md must be deleted (REQ-AR-4)')
  const planRef = readFileSync(join(here, 'references/plan.md'), 'utf8')
  assert.match(planRef, /lock in the requirements for <ID>/i, 'plan.md must keep legacy redirect note')
  const run = readFileSync(join(here, 'references/run.md'), 'utf8')
  assert.match(run, /Never write `<completionProofs\.directory>\/<STEP>\.json`/, 'run.md batch executor must not write closure proof')
  assert.match(run, /carapace-challenger/)
  assert.match(run, /carapace-verifier/)
})

test('OC-PLAN-GRAMMAR-LOCK: OPEN state, agents.tiers, and --no-yolo removed; fixed skeleton and dividers documented (REQ-PGL-1..REQ-PGL-4)', () => {
  const contract = readFileSync(join(repoRoot, 'skills/execution-plan-integrity/references/contract.md'), 'utf8')
  const setup = readFileSync(join(here, 'references/setup.md'), 'utf8')
  const configSrc = readFileSync(join(here, 'assets/config.mjs'), 'utf8')
  const promptSrc = readFileSync(join(here, 'assets/prompt.mjs'), 'utf8')
  const rootConfig = JSON.parse(readFileSync(join(repoRoot, '.execution-plan-integrity.json'), 'utf8'))

  // REQ-PGL-1: OPEN state absent from live contracts and setup
  assert.equal(contract.includes('`OPEN`'), false, 'contract.md must not document removed OPEN state')
  assert.equal(skill.includes('`OPEN`'), false, 'SKILL.md must not document removed OPEN state')

  // REQ-PGL-2 & REQ-PGL-3: canonical skeleton, divider comments, and DONE word cap
  for (const [label, doc] of [['contract.md', contract], ['setup.md', setup]]) {
    assert.ok(doc.includes('<!-- ordered-queue -->'), `${label} must document <!-- ordered-queue -->`)
    assert.ok(doc.includes('<!-- deferred-backlog -->'), `${label} must document <!-- deferred-backlog -->`)
    assert.match(doc, /Decisions in Force/)
  }

  // REQ-PGL-4: dead agents.tiers and --no-yolo deleted
  assert.equal('tiers' in (rootConfig.agents ?? {}), false, '.execution-plan-integrity.json must not contain removed agents.tiers')
  assert.equal(configSrc.includes('--no-yolo'), false, 'config.mjs must not contain removed --no-yolo')
  assert.equal(promptSrc.includes('--no-yolo'), false, 'prompt.mjs must not contain removed --no-yolo')
})

test('OC-AUDIT-SKILL-REBUILD: equal ui/non-ui framing, non-HTTP capture, unslop, no-prose, no-comments action flow, legacy shims, and backend security/concurrency rigor (REQ-ASR-1..REQ-ASR-5)', () => {
  const auditSkill = readFileSync(join(repoRoot, 'skills/app-slop-audit/SKILL.md'), 'utf8')
  const nonUi = readFileSync(join(repoRoot, 'skills/app-slop-audit/references/non-ui.md'), 'utf8')
  const ui = readFileSync(join(repoRoot, 'skills/app-slop-audit/references/ui.md'), 'utf8')
  const report = readFileSync(join(repoRoot, 'skills/app-slop-audit/references/report.md'), 'utf8')
  const fixing = readFileSync(join(repoRoot, 'skills/app-slop-audit/references/fixing.md'), 'utf8')
  const carapaceAudit = readFileSync(join(here, 'references/audit.md'), 'utf8')

  // REQ-ASR-1: equal ui/non-ui framing, no CLAUDE.md, conditional non-HTTP capture, review.html + zero-browser preserved
  assert.match(auditSkill, /two equal first-class audits/i)
  assert.equal(auditSkill.includes('The skill is for the UI.'), false)
  assert.equal(auditSkill.includes('CLAUDE.md'), false, 'app-slop-audit SKILL.md must not reference CLAUDE.md')
  assert.match(auditSkill, /review\.html/)
  assert.match(nonUi, /CLIs, libraries, workers, and toolkits/i)
  assert.match(nonUi, /do not stand up a fake HTTP server/i)
  assert.match(nonUi, /No browser and no screenshot/i)
  assert.match(carapaceAudit, /equal first-class audits/i)
  assert.match(carapaceAudit, /no fake server/i)

  // REQ-ASR-2: full unslop writing rules across ui.md, non-ui.md, and report.md
  for (const [label, doc] of [['non-ui.md', nonUi], ['ui.md', ui], ['report.md', report]]) {
    for (const token of ['unslop', 'trailing `-ing`', 'serves as', 'forced rule-of-three', 'bold-label restatements', 'substrate', 'flywheel']) {
      assert.ok(doc.toLowerCase().includes(token.toLowerCase()), `${label} must include unslop rule ${token}`)
    }
  }

  // REQ-ASR-3: no-prose, full no-comments action flow, and legacy-shim hunting
  for (const token of ['no-prose', 'no-comments', 'git log', 'Delete directly', 'Reshape our-code surprises', 'Encode valid constraints', 'Legacy shims and dead APIs']) {
    assert.ok(nonUi.includes(token), `non-ui.md must include ${token}`)
  }
  assert.match(fixing, /Encode-then-delete/i)
  assert.match(fixing, /git log/)

  // REQ-ASR-4: concrete backend security, concurrency, and fail-closed checks
  for (const token of ['Auth, 2FA, and session integrity', 'Fail-open guards', 'Tenant and RLS isolation', 'TOCTOU', 'X-Forwarded-For', 'Origin/CORS/CORP', 'schema-vs-runtime drift']) {
    assert.ok(nonUi.includes(token), `non-ui.md must cover ${token}`)
  }

  // Non-goal guard: standalone sub-skill installer and openai.yaml untouched
  assert.equal(existsSync(join(repoRoot, 'skills/app-slop-audit/scripts/install.mjs')), true)
  assert.equal(existsSync(join(repoRoot, 'skills/app-slop-audit/agents/openai.yaml')), true)
})

test('OC-MIGRATE-AND-ENTROPY-AUDIT: upgraded migrate checklist, codebase entropy checks, and synced unslop routing (REQ-MEA-1..REQ-MEA-4)', () => {
  const setup = readFileSync(join(here, 'references/setup.md'), 'utf8')
  const nonUi = readFileSync(join(repoRoot, 'skills/app-slop-audit/references/non-ui.md'), 'utf8')
  const ui = readFileSync(join(repoRoot, 'skills/app-slop-audit/references/ui.md'), 'utf8')
  const writing = readFileSync(join(here, 'references/technical-writing.md'), 'utf8')
  const help = readFileSync(join(here, 'references/help.md'), 'utf8')

  // REQ-MEA-1: setup.md State 1D covers full contract migration and has zero CLAUDE.md
  assert.equal(setup.includes('CLAUDE.md'), false, 'setup.md must not reference CLAUDE.md')
  for (const token of ['hasLegacyAgentsTiers', 'legacyOpenTasks', 'bloatedDoneTasks', 'canonicalIssues', '<!-- ordered-queue -->', '<!-- deferred-backlog -->']) {
    assert.ok(setup.includes(token), `setup.md State 1D must cover ${token}`)
  }

  // REQ-MEA-2: explicit codebase entropy checks in non-ui.md and ui.md
  for (const token of ['Duplicated and diverged code', 'Orphaned and dead code', 'zombie feature flags', 'unused `package.json` dependencies', 'Over-engineered and pass-through slop', 'Broken and stale wiring']) {
    assert.ok(nonUi.toLowerCase().includes(token.toLowerCase()), `non-ui.md must cover ${token}`)
  }
  for (const token of ['Duplicated and diverged frontend code', 'Orphaned and dead frontend code', 'Over-abstracted wrappers']) {
    assert.ok(ui.includes(token), `ui.md must cover ${token}`)
  }

  // REQ-MEA-3: full unslop checklist synced into technical-writing.md + plain-English routing in SKILL.md and help.md
  for (const token of ['unslop', 'trailing `-ing`', 'serves as', 'forced rule-of-three', 'bold-label restatements', 'substrate', 'flywheel']) {
    assert.ok(writing.toLowerCase().includes(token.toLowerCase()), `technical-writing.md must include ${token}`)
  }
  assert.match(skill, /unslop.*clean prose.*references\/technical-writing\.md/i)
  assert.match(help, /\/carapace unslop/)
})

test('OC-JOURNEY-PLAYBOOK-AND-ROUTING: journey.md, SKILL.md guard/trigger, help.md row, verify.md opt-in hook, and 3 UI audit checks (REQ-JP-1, REQ-JP-3..REQ-JP-5)', () => {
  const journey = readFileSync(join(here, 'references/journey.md'), 'utf8')
  const help = readFileSync(join(here, 'references/help.md'), 'utf8')
  const verify = readFileSync(join(here, 'references/verify.md'), 'utf8')
  const ui = readFileSync(join(repoRoot, 'skills/app-slop-audit/references/ui.md'), 'utf8')
  const report = readFileSync(join(repoRoot, 'skills/app-slop-audit/references/report.md'), 'utf8')

  // REQ-JP-1: concise on-demand journey.md
  const journeyLines = journey.split('\n').length
  assert.ok(journeyLines >= 55 && journeyLines <= 100, `journey.md should stay concise (~60-90 lines, got ${journeyLines})`)
  for (const token of [
    'Strictly read-only',
    'shortest complete path',
    'collapsible branches',
    'Never fabricate',
    'docs/journeys/<slug>/',
    '.gitignore',
    'Reuse before capturing',
    'assets/journey/cli.mjs layout',
    'Never read `assets/journey/`',
    'REVIEW.md',
    'docs/journeys/<slug>/site/index.html',
    'kill it immediately',
  ]) {
    assert.ok(journey.toLowerCase().includes(token.toLowerCase()), `journey.md must cover ${token}`)
  }

  // REQ-JP-3 & REQ-AR-5: SKILL.md (<= 160 lines, directory/glob never-read guard, plain-English trigger), help.md row, verify.md opt-in hook
  assert.ok(skill.split('\n').length <= 160, `SKILL.md must stay <= 160 lines (got ${skill.split('\n').length})`)
  for (const token of [
    'skills/carapace/assets/**/*.mjs',
    'skills/carapace/assets/journey/viewer/*',
    'skills/execution-plan-integrity/assets/checker/*.mjs',
    'skills/app-slop-audit/assets/checker/*.mjs',
  ]) {
    assert.ok(skill.includes(token), `SKILL.md must include ${token} in never-read guard`)
  }
  assert.match(skill, /journey.*show flow.*show what you built.*references\/journey\.md/i)
  assert.match(help, /Show what was built as an interactive user flow.*\/carapace show flow.*references\/journey\.md/i)
  assert.match(verify, /never run journey generation by default/i)
  assert.match(verify, /references\/journey\.md/)
  assert.match(verify, /Result criteria/)
  assert.match(verify, /Verification plan/)
  assert.match(verify, /docs\/journeys\/<slug>\//)

  // REQ-JP-4: 3 cherry-picked UI checks in ui.md while keeping app-slop-audit decoupled from journey exports
  for (const token of ['Titled scrolling', 'Partial-load control feedback', 'Hovered cursor semantics']) {
    assert.ok(ui.includes(token), `app-slop-audit/references/ui.md must include ${token}`)
  }
  assert.equal(report.includes('docs/journeys/'), false, 'app-slop-audit report.md must stay decoupled from docs/journeys/')
})

test('OC-PLAN-UPDATE-WORKFLOW: plan.md update-plan contract, SKILL.md trigger/budget, help.md row, and no new reference file (REQ-PU-2..REQ-PU-4)', () => {
  const plan = readFileSync(join(here, 'references/plan.md'), 'utf8')
  const help = readFileSync(join(here, 'references/help.md'), 'utf8')

  // REQ-PU-2: compact Update Plan section with all five verifiable rules
  assert.match(plan, /^## Mode: Update Plan \(`\/carapace update the plan`\)$/m)
  for (const token of [
    'Plan-only boundary',
    'Grounded extraction',
    '1:1 coverage check',
    'No silent approval',
    'Approval: pending',
    '[approved by yolo]',
    'Register safety',
    'IDLE` or `NONE',
    'Post-write verification',
    'check-execution-plan.mjs --root <repo>',
    'status.mjs --root <repo> --check',
  ]) {
    assert.ok(plan.includes(token), `plan.md Update Plan section must cover ${token}`)
  }

  // REQ-PU-3: SKILL.md trigger + line budget, help.md row, no new reference file
  assert.ok(skill.split('\n').length <= 160, `SKILL.md must stay <= 160 lines (got ${skill.split('\n').length})`)
  assert.match(skill, /`update the plan`\s*\/\s*`lock in what we discussed`\s*->\s*`references\/plan\.md`/)
  assert.match(help, /\/carapace update the plan.*\/carapace lock in what we discussed.*references\/plan\.md/)
  assert.equal(existsSync(join(here, 'references/update-plan.md')), false, 'must not add references/update-plan.md')
})

test('OC-AGENT-ROSTER-AND-DOCS: 4-subagent roster, read-only verifier handoff, batch proof fix, no requirements.md/report.mjs/pnpm, and journey.md gate (REQ-AR-1..REQ-AR-7)', () => {
  const readme = readFileSync(join(repoRoot, 'README.md'), 'utf8')
  const agents = readFileSync(join(here, 'references/agents.md'), 'utf8')
  const run = readFileSync(join(here, 'references/run.md'), 'utf8')
  const verify = readFileSync(join(here, 'references/verify.md'), 'utf8')
  const audit = readFileSync(join(here, 'references/audit.md'), 'utf8')
  const journey = readFileSync(join(here, 'references/journey.md'), 'utf8')
  const installSrc = readFileSync(join(repoRoot, 'scripts/install.mjs'), 'utf8')
  const epiSkill = readFileSync(join(repoRoot, 'skills/execution-plan-integrity/SKILL.md'), 'utf8')
  const epiContract = readFileSync(join(repoRoot, 'skills/execution-plan-integrity/references/contract.md'), 'utf8')
  const rootConfig = JSON.parse(readFileSync(join(repoRoot, '.execution-plan-integrity.json'), 'utf8'))

  // Zero legacy worker tier names or report.mjs across shipped docs/agents/installer
  for (const [label, doc] of [
    ['SKILL.md', skill],
    ['references/agents.md', agents],
    ['references/run.md', run],
    ['references/verify.md', verify],
    ['references/audit.md', audit],
    ['README.md', readme],
    ['scripts/install.mjs', installSrc],
    ['agents/carapace-advisor.md', readFileSync(join(repoRoot, 'agents/carapace-advisor.md'), 'utf8')],
  ]) {
    for (const forbidden of ['carapace-fable', 'carapace-heavy', 'carapace-careful', 'carapace-medium', 'carapace-light', 'report.mjs']) {
      assert.equal(doc.includes(forbidden), false, `${label} must not reference ${forbidden}`)
    }
  }

  // REQ-AR-2: verifier read-only handoff (orchestrator writes proof) and main-session brainstorming/planning
  assert.match(verify, /orchestrator.*writes `<completionProofs\.directory>\/<ID>\.json`/i)
  assert.match(verify, /carapace-verifier/)
  assert.match(skill, /interactive brainstorming and planning in the main session/i)

  // REQ-AR-3: uncommitted-tree fallback excludes closure proof from executor worker owned files
  assert.match(run, /excluding `<completionProofs\.directory>\/<STEP>\.json`/)
  assert.match(epiSkill, /independent verifier\/coordinator/)
  assert.match(epiContract, /independent verifier\/coordinator/)

  // REQ-AR-4: deleted requirements.md and removed from SKILL.md
  assert.equal(existsSync(join(here, 'references/requirements.md')), false)
  assert.equal(skill.includes('references/requirements.md'), false)

  // REQ-AR-5: audit.md uses checker glob rule
  assert.ok(audit.includes('skills/app-slop-audit/assets/checker/*.mjs'))

  // REQ-AR-6: root config omits misleading packageManager; journey.md documents uiAudit/devServer gate
  assert.equal('packageManager' in (rootConfig.agents ?? {}), false, 'root .execution-plan-integrity.json must omit packageManager')
  assert.match(journey, /capabilities\.uiAudit.*capabilities\.devServer/)
  assert.match(journey, /capability-disabled/)
})

test('MH-HARNESS-NEUTRAL-DOCS: neutral agent bodies, 4-harness spawning table, OpenCode-only panel note, and README CLI parity (REQ-MH-7..REQ-MH-10)', () => {
  const agents = readFileSync(join(here, 'references/agents.md'), 'utf8')
  const verify = readFileSync(join(here, 'references/verify.md'), 'utf8')
  const readme = readFileSync(join(repoRoot, 'README.md'), 'utf8')

  // Neutral agent bodies (no OpenCode-only inheritance/permission phrasing).
  for (const file of ['carapace-advisor.md', 'carapace-worker.md', 'carapace-verifier.md', 'carapace-challenger.md']) {
    const body = readFileSync(join(repoRoot, 'agents', file), 'utf8')
    assert.doesNotMatch(body, /OpenCode subagents|OpenCode permissions deny/i, `${file} must be harness-neutral`)
    if (file === 'carapace-challenger.md') {
      assert.match(body, /OpenCode `--delegate` review panel/, 'challenger must keep OpenCode-only panel note')
    }
  }

  // Single Harness Spawning table in references/agents.md covers all 4 targets.
  assert.match(agents, /## Harness spawning table/)
  for (const target of ['`opencode`', '`claude`', '`codex`', '`agy`']) {
    assert.ok(agents.includes(target), `agents.md spawning table must list ${target}`)
  }
  assert.match(agents, /`subagent` tool/)
  assert.match(agents, /`Agent` tool/)
  assert.match(agents, /`invoke_subagent`/)
  assert.match(agents, /agents\.panel\.challengeModels`, OpenCode-only/)
  assert.match(verify, /agents\.panel\.challengeModels`, OpenCode-only/)

  // Zero leftover "OpenCode rules still apply" top banners across references.
  for (const ref of ['agents.md', 'audit.md', 'decide.md', 'execute.md', 'help.md', 'plan.md', 'run.md', 'setup.md', 'verify.md']) {
    const content = readFileSync(join(here, 'references', ref), 'utf8')
    assert.doesNotMatch(content, /OpenCode rules still apply/i, `references/${ref} must use harness-neutral banner`)
  }

  // README documents explicit 4-harness CLI flags, paths, Codex hint, and OpenCode-only panel note.
  for (const expected of [
    '--target',
    '--scope',
    '--project-dir',
    '--dry-run',
    '--quiet',
    '--replace',
    '--help',
    '.opencode/',
    '.claude/',
    '.codex/',
    '.agents/',
    '~/.gemini/config/',
    'max_depth = 1',
    'OpenCode `--delegate` `verify`',
  ]) {
    assert.ok(readme.includes(expected), `README.md must document ${expected}`)
  }
  assert.ok(skill.split('\n').length <= 160, `SKILL.md must stay <= 160 lines (got ${skill.split('\n').length})`)
})
