import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  commandPlan,
  formatCarapaceStatus,
  inspectAuditState,
  parseRegisterStatus,
  readCarapaceStatus,
} from './status.mjs'
import { detectAppProfile } from './app-profile.mjs'
import { resolveAgents, resolveCapabilities } from './config.mjs'
import { analyzeFanoutReadiness } from './fanout.mjs'
import { auditWorktrees } from './git.mjs'
import { evaluatePromptConflicts, hasInlineFlag, optionCapability, parseInlineFlag, parsePromptAction, parseYoloFlag } from './prompt.mjs'
import { readRequirementsBrief, targetTaskId, targetTaskIds } from './requirements.mjs'

const CLI = join(dirname(fileURLToPath(import.meta.url)), 'status.mjs')
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const CHECKER_CLI = join(REPO_ROOT, 'skills/execution-plan-integrity/assets/checker/check-execution-plan.mjs')
const roots = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function tempRepo() {
  const root = mkdtempSync(join(tmpdir(), 'carapace-status-'))
  roots.push(root)
  return root
}

function write(root, path, text) {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), text)
}

test('commandPlan parses --root, --config, --json, --check, and --prompt and rejects invalid flags', () => {
  assert.deepEqual(commandPlan([]), { root: process.cwd(), configPath: '.execution-plan-integrity.json' })
  assert.deepEqual(commandPlan(['--root', '/tmp/demo', '--config', 'custom.json']), {
    root: '/tmp/demo',
    configPath: 'custom.json',
  })
  assert.deepEqual(commandPlan(['--root', '/tmp/demo', '--json', '--check', '--prompt', 'run in parallel']), {
    root: '/tmp/demo',
    configPath: '.execution-plan-integrity.json',
    json: true,
    check: true,
    prompt: 'run in parallel',
  })
  assert.throws(() => commandPlan(['--no-yolo']), /Usage: node status\.mjs/)
  assert.deepEqual(commandPlan(['--discuss']), {
    root: process.cwd(),
    configPath: '.execution-plan-integrity.json',
    yolo: false,
  })
  assert.deepEqual(commandPlan(['--discuss', '--yolo']), {
    root: process.cwd(),
    configPath: '.execution-plan-integrity.json',
    yolo: true,
  })
  assert.deepEqual(commandPlan(['--yolo', '--discuss']), {
    root: process.cwd(),
    configPath: '.execution-plan-integrity.json',
    yolo: false,
  })
  assert.deepEqual(commandPlan(['--inline']), {
    root: process.cwd(),
    configPath: '.execution-plan-integrity.json',
    inline: true,
  })
  assert.deepEqual(commandPlan(['--delegate']), {
    root: process.cwd(),
    configPath: '.execution-plan-integrity.json',
    inline: false,
  })
  assert.deepEqual(commandPlan(['--inline', '--delegate']), {
    root: process.cwd(),
    configPath: '.execution-plan-integrity.json',
    inline: false,
  })
  assert.deepEqual(commandPlan(['--root', '/tmp/demo', '--inline', '--discuss']), {
    root: '/tmp/demo',
    configPath: '.execution-plan-integrity.json',
    yolo: false,
    inline: true,
  })
  assert.deepEqual(commandPlan(['--prompt', 'run NY-1 --inline']), {
    root: process.cwd(),
    configPath: '.execution-plan-integrity.json',
    prompt: 'run NY-1 --inline',
  })
  assert.throws(() => commandPlan(['--unknown', 'x']), /Usage: node status\.mjs/)
  assert.throws(() => commandPlan(['--root']), /Usage: node status\.mjs/)
})

test('hasInlineFlag detects only a standalone --inline token', () => {
  assert.equal(hasInlineFlag('run NY-1 --inline'), true)
  assert.equal(hasInlineFlag('--inline run NY-1'), true)
  assert.equal(hasInlineFlag('run NY-1'), false)
  assert.equal(hasInlineFlag('run NY-1 --inline-mode'), false)
  assert.equal(hasInlineFlag('run NY-1 --inline=true'), false)
  assert.equal(hasInlineFlag(null), false)
})

test('parseRegisterStatus computes progress bar, unordered rows, IDLE metadata, and nextPrompt', () => {
  const active = parseRegisterStatus([
    '<!-- execution-register:start -->',
    '`NOW`: `P1.2`',
    '',
    '| Order | ID | Kind | State | Work and completion boundary | Source or evidence |',
    '| --- | --- | --- | --- | --- | --- |',
    '| 1 | `P1.1` | `IMPLEMENTATION` | `DONE` | Completed 2026-10-14; docs/execution-proofs/P1.1.json. | Completed 2026-10-14; proof. |',
    '| 2 | `P1.2` | `IMPLEMENTATION` | `NOW` | Harden auth boundary. | Plan |',
    '<!-- execution-register:end -->',
  ].join('\n'))
  assert.equal(active.done, 1)
  assert.equal(active.total, 2)
  assert.equal(active.pct, 50)
  assert.equal(active.bar, '████████░░░░░░░░')
  assert.equal(active.label, 'P1.2')
  assert.equal(active.nextPrompt, '/carapace run P1.2')

  const batch = parseRegisterStatus([
    '<!-- execution-register:start -->',
    '`NOW`: `BATCH-1`',
    '',
    '| Order | ID | Kind | State | Work and completion boundary | Source or evidence |',
    '| --- | --- | --- | --- | --- | --- |',
    '| 1 | `BATCH-1` | `VALIDATION` | `NOW` | Batch: from `abc1234`; web applies `W1`; admin applies `A1`. | Direction |',
    '| 2 | `W1` | `IMPLEMENTATION` | `QUEUED` | Fix web header. | Audit |',
    '| 3 | `A1` | `IMPLEMENTATION` | `QUEUED` | Fix admin header. | Audit |',
    '<!-- execution-register:end -->',
  ].join('\n'))
  assert.equal(batch.isBatch, true)
  assert.equal(batch.label, 'Batch BATCH-1')
  assert.equal(batch.nextPrompt, '/carapace run BATCH-1')

  const idle = parseRegisterStatus([
    '<!-- execution-register:start -->',
    '`NOW`: `IDLE`',
    '`IDLE REASON`: Waiting on `DEC-1`.',
    '`RESUME WHEN`: `DEC-1` settles.',
    '',
    '| ID | Kind | State | Work | Trigger or owner |',
    '| --- | --- | --- | --- | --- |',
    '| `DEC-1` | `DECISION` | `DEFERRED` | Settle billing provider. | Maintainer decision. |',
    '<!-- execution-register:end -->',
  ].join('\n'))
  assert.equal(idle.label, 'IDLE')
  assert.equal(idle.idleReason, 'Waiting on `DEC-1`.')
  assert.equal(idle.resumeWhen, '`DEC-1` settles.')
  assert.equal(idle.unorderedRows.length, 1)
  assert.equal(idle.unorderedRows[0].id, 'DEC-1')
  assert.equal(idle.unorderedRows[0].state, 'DEFERRED')
  assert.equal(idle.nextPrompt, '/carapace')

  const none = parseRegisterStatus([
    '<!-- execution-register:start -->',
    '`NOW`: `NONE`',
    '',
    '| Order | ID | Kind | State | Work and completion boundary | Source or evidence |',
    '| --- | --- | --- | --- | --- | --- |',
    '| 1 | `P1.1` | `IMPLEMENTATION` | `DONE` | Completed 2026-10-14; docs/execution-proofs/P1.1.json. | Completed 2026-10-14; proof. |',
    '<!-- execution-register:end -->',
  ].join('\n'))
  assert.equal(none.label, 'NONE')
  assert.equal(none.pct, 100)
  assert.equal(none.nextPrompt, '/carapace')

  const unmigrated = parseRegisterStatus([
    '## Substeps',
    '| ID | State | Work |',
    '| --- | --- | --- |',
    '| `APP-AUDIT-FRAME` | **NOW** | Shared frame. |',
    '',
    '<!-- execution-register:start -->',
    '`NOW`: `BROWSER-WEB-APP`',
    '',
    '| Order | ID | Kind | State | Work and completion boundary | Source or evidence |',
    '| --- | --- | --- | --- | --- | --- |',
    '| 1 | `BROWSER-WEB-APP` | `IMPLEMENTATION` | `NOW` | Parent task. | Plan |',
    '<!-- execution-register:end -->',
  ].join('\n'))
  assert.equal(unmigrated.unmigratedNow, 'APP-AUDIT-FRAME')
  assert.equal(unmigrated.label, 'BROWSER-WEB-APP (unmigrated queue: APP-AUDIT-FRAME)')
  assert.equal(unmigrated.nextPrompt, '/carapace setup')

  const bulletedNow = parseRegisterStatus([
    '<!-- execution-register:start -->',
    '- `NOW`: `P1.2`',
    '',
    '| Order | ID | Kind | State | Work and completion boundary | Source or evidence |',
    '| --- | --- | --- | --- | --- | --- |',
    '| 1 | `P1.2` | `IMPLEMENTATION` | `NOW` | Harden auth boundary. | Plan |',
    '<!-- execution-register:end -->',
  ].join('\n'))
  assert.equal(bulletedNow, null)
})

test('readCarapaceStatus and CLI output work for uninitialized, legacy canonical path, and initialized repositories', () => {
  const root = tempRepo()
  const uninit = readCarapaceStatus({ root })
  assert.equal(uninit.initialized, false)
  assert.equal(uninit.nextPrompt, '/carapace setup')
  assert.equal(uninit.options[0].recommended, true)
  assert.match(uninit.options[0].label, /\(Recommended\)/)
  assert.equal(
    formatCarapaceStatus(uninit),
    'Carapace: [░░░░░░░░░░░░░░░░] uninitialized · NOW: SETUP\nNext → /carapace setup',
  )

  // Legacy canonical path (PLAN.md) triggers setup migration stage and preflight conflict
  write(
    root,
    '.execution-plan-integrity.json',
    JSON.stringify({ schema: 2, canonical: 'PLAN.md' }),
  )
  write(
    root,
    'PLAN.md',
    [
      '<!-- execution-role: canonical -->',
      '<!-- execution-register:start -->',
      '`NOW`: `P2.1`',
      '',
      '| Order | ID | Kind | State | Work and completion boundary | Source or evidence |',
      '| --- | --- | --- | --- | --- | --- |',
      '| 1 | `P2.1` | `IMPLEMENTATION` | `NOW` | Ship status CLI. | Plan |',
      '<!-- execution-register:end -->',
    ].join('\n'),
  )
  const legacy = readCarapaceStatus({ root, prompt: 'run P2.1' })
  assert.equal(legacy.stage, 'setup')
  assert.equal(legacy.legacyCanonical, 'PLAN.md')
  assert.equal(legacy.nextPrompt, '/carapace setup')
  assert.equal(legacy.preflight.hasConflict, true)
  assert.equal(legacy.preflight.conflicts[0].kind, 'legacy-canonical-path')

  write(
    root,
    '.execution-plan-integrity.json',
    JSON.stringify({
      schema: 2,
      canonical: 'docs/execution-plan.md',
      roles: { design: ['docs/**/*design*.md'] },
      workflow: { yolo: false, inline: true, maxVerifyRetries: 1, maxRethinks: 1 },
    }),
  )
  write(
    root,
    'docs/execution-plan.md',
    [
      '<!-- execution-role: canonical -->',
      '<!-- execution-register:start -->',
      '`NOW`: `P2.1`',
      '',
      '| Order | ID | Kind | State | Work and completion boundary | Source or evidence |',
      '| --- | --- | --- | --- | --- | --- |',
      '| 1 | `P1.1` | `IMPLEMENTATION` | `DONE` | Completed 2026-10-14; docs/execution-proofs/P1.1.json. | Completed 2026-10-14; proof. |',
      '| 2 | `P2.1` | `IMPLEMENTATION` | `NOW` | Ship status CLI. | Plan |',
      '<!-- execution-register:end -->',
    ].join('\n'),
  )

  const run = spawnSync(process.execPath, [CLI, '--root', root], { encoding: 'utf8' })
  assert.equal(run.status, 0, run.stderr)
  assert.equal(
    run.stdout,
    'Carapace: [████████░░░░░░░░] 1/2 (50%) · NOW: P2.1\nNext → /carapace plan P2.1\n',
  )
})

test('inspects interrupted steps, canonical app-slop-audit records, zero-finding clean audits, and fan-out modes', () => {
  const root = tempRepo()
  write(root, 'frontend/src/screens/HomeScreen.tsx', 'export const HomeScreen = () => null\n')
  write(
    root,
    '.execution-plan-integrity.json',
    JSON.stringify({
      schema: 2,
      canonical: 'docs/execution-plan.md',
      completionProofs: { directory: 'docs/execution-proofs' },
      roles: { design: ['docs/**/*design*.md'] },
      workflow: { yolo: false, inline: true, maxVerifyRetries: 1, maxRethinks: 1 },
    }),
  )
  write(
    root,
    'docs/execution-plan.md',
    [
      '<!-- execution-role: canonical -->',
      '<!-- execution-register:start -->',
      '`NOW`: `SHARED-FRAME`',
      '',
      '| Order | ID | Kind | State | Work and completion boundary | Source or evidence |',
      '| --- | --- | --- | --- | --- | --- |',
      '| 1 | `SHARED-FRAME` | `IMPLEMENTATION` | `NOW` | Update packages/ui shared frame and docs/design-authority.md. | Audit |',
      '| 2 | `WEB-HOME` | `IMPLEMENTATION` | `QUEUED` | Fix quid/web/wallet/src/routes/Home.tsx spacing. | Audit |',
      '| 3 | `ADMIN-HOME` | `IMPLEMENTATION` | `QUEUED` | Fix dz-wallet/web/admin/src/routes/Home.tsx spacing. | Audit |',
      '<!-- execution-register:end -->',
    ].join('\n'),
  )

  // Hybrid fan-out detection + UI profile detection from frontend/src/screens
  const hybrid = readCarapaceStatus({ root, prompt: 'run all tasks in parallel worktrees' })
  assert.equal(hybrid.appProfile.hasUi, true)
  assert.equal(hybrid.fanoutAnalysis.mode, 'hybrid')
  assert.deepEqual(hybrid.fanoutAnalysis.parallelIds, ['WEB-HOME', 'ADMIN-HOME'])
  assert.equal(hybrid.preflight.hasConflict, true)
  assert.equal(hybrid.preflight.conflicts[0].kind, 'shared-prerequisite-before-fanout')

  // Per-app route files across distinct apps are parallel-ready once SHARED-FRAME is DONE
  write(
    root,
    'docs/execution-plan.md',
    [
      '<!-- execution-role: canonical -->',
      '<!-- execution-register:start -->',
      '`NOW`: `WEB-HOME`',
      '',
      '| Order | ID | Kind | State | Work and completion boundary | Source or evidence |',
      '| --- | --- | --- | --- | --- | --- |',
      '| 1 | `SHARED-FRAME` | `IMPLEMENTATION` | `DONE` | Updated shared frame. | Completed 2026-10-15; proof. |',
      '| 2 | `WEB-HOME` | `IMPLEMENTATION` | `NOW` | Fix quid/web/wallet/src/routes/Home.tsx spacing. | Audit |',
      '| 3 | `ADMIN-HOME` | `IMPLEMENTATION` | `QUEUED` | Fix dz-wallet/web/admin/src/routes/Home.tsx spacing. | Audit |',
      '<!-- execution-register:end -->',
    ].join('\n'),
  )
  const parallelReady = readCarapaceStatus({ root })
  assert.equal(parallelReady.fanoutAnalysis.mode, 'parallel-ready')
  assert.deepEqual(parallelReady.fanoutAnalysis.parallelIds, ['WEB-HOME', 'ADMIN-HOME'])
  assert.equal(parallelReady.nextPrompt, '/carapace run WEB-HOME ADMIN-HOME in parallel')

  // An open VALIDATION gate is not part of the parallel slice: it must close first.
  write(
    root,
    'docs/execution-plan.md',
    [
      '<!-- execution-role: canonical -->',
      '<!-- execution-register:start -->',
      '`NOW`: `GATE-STEP`',
      '',
      '| Order | ID | Kind | State | Work and completion boundary | Source or evidence |',
      '| --- | --- | --- | --- | --- | --- |',
      '| 1 | `GATE-STEP` | `VALIDATION` | `NOW` | Run the control-vs-variant gate. | Plan |',
      '| 2 | `A-STEP` | `IMPLEMENTATION` | `QUEUED` | Fix quid/web/wallet/src/routes/Home.tsx spacing. | Audit |',
      '| 3 | `B-STEP` | `IMPLEMENTATION` | `QUEUED` | Fix dz-wallet/web/admin/src/routes/Home.tsx spacing. | Audit |',
      '<!-- execution-register:end -->',
    ].join('\n'),
  )
  const afterGate = readCarapaceStatus({ root })
  assert.equal(afterGate.fanoutAnalysis.mode, 'after-now')
  assert.equal(afterGate.fanoutAnalysis.prerequisiteId, 'GATE-STEP')
  assert.deepEqual(afterGate.fanoutAnalysis.parallelIds, ['A-STEP', 'B-STEP'])
  assert.equal(afterGate.nextPrompt, '/carapace run GATE-STEP')
  assert.equal(afterGate.options[0].command, '/carapace run GATE-STEP')
  const premature = readCarapaceStatus({ root, prompt: 'run A-STEP B-STEP in parallel' })
  assert.equal(premature.preflight.conflicts[0].kind, 'sequential-prerequisite-before-fanout')

  // Single-app steps touching shared contract.ts / api.ts are sequential, not falsely parallel-ready
  write(
    root,
    'docs/execution-plan.md',
    [
      '<!-- execution-role: canonical -->',
      '<!-- execution-register:start -->',
      '`NOW`: `APP-AUDIT-HOME`',
      '',
      '| Order | ID | Kind | State | Work and completion boundary | Source or evidence |',
      '| --- | --- | --- | --- | --- | --- |',
      '| 1 | `APP-AUDIT-HOME` | `IMPLEMENTATION` | `NOW` | Update backend/src/contract.ts, frontend/src/api.ts, and frontend/src/screens/HomeScreen.tsx. | Audit |',
      '| 2 | `APP-AUDIT-NEW-PAPER` | `IMPLEMENTATION` | `QUEUED` | Update backend/src/contract.ts, frontend/src/api.ts, and frontend/src/screens/NewPaperScreen.tsx. | Audit |',
      '<!-- execution-register:end -->',
    ].join('\n'),
  )
  const singleAppOverlapping = readCarapaceStatus({ root })
  assert.equal(singleAppOverlapping.fanoutAnalysis.mode, 'sequential')

  // Interrupted step detection when proof file already exists for NOW
  write(root, 'docs/execution-proofs/APP-AUDIT-HOME.json', '{"taskId":"APP-AUDIT-HOME"}\n')
  const interrupted = readCarapaceStatus({ root, prompt: 'build a brand new billing webhook' })
  assert.equal(interrupted.stage, 'interrupted')
  assert.equal(interrupted.interruptedSteps.length, 1)
  assert.equal(interrupted.interruptedSteps[0].id, 'APP-AUDIT-HOME')
  assert.equal(interrupted.preflight.hasConflict, true)
  assert.ok(interrupted.preflight.conflicts.some((c) => c.kind === 'interrupted-step'))

  // Audit lifecycle detection with real app-slop-audit schema (raised, decisions, rechecked, fixes)
  rmSync(join(root, 'docs/execution-proofs/APP-AUDIT-HOME.json'))
  write(
    root,
    'docs/execution-plan.md',
    [
      '<!-- execution-role: canonical -->',
      '<!-- execution-register:start -->',
      '`NOW`: `IDLE`',
      '`IDLE REASON`: Waiting on `AUDIT-DEPENDENCY-SECURITY`.',
      '`RESUME WHEN`: Maintainer selects `AUDIT-DEPENDENCY-SECURITY`.',
      '',
      '| Order | ID | Kind | State | Work and completion boundary | Source or evidence |',
      '| --- | --- | --- | --- | --- | --- |',
      '| 1 | `P1` | `IMPLEMENTATION` | `DONE` | Completed 2026-10-14; docs/execution-proofs/P1.json. | Completed 2026-10-14; proof. |',
      '',
      '| ID | Kind | State | Work | Trigger or owner |',
      '| --- | --- | --- | --- | --- |',
      '| `AUDIT-DEPENDENCY-SECURITY` | `VALIDATION` | `DEFERRED` | Dependency audit. | Maintainer trigger. |',
      '<!-- execution-register:end -->',
    ].join('\n'),
  )
  const areaConfig = {
    format: 'app-slop-audit records 1',
    standards: {
      designAuthority: 'docs/design-authority.md',
      high: 'High',
      medium: 'Medium',
      low: 'Low',
    },
    areas: [{ letter: 'A', name: 'Layout', covers: 'Layout and spacing' }],
  }
  write(root, 'docs/audit/ui/web/config.json', JSON.stringify(areaConfig))
  write(root, 'docs/audit/ui/admin/config.json', JSON.stringify(areaConfig))
  write(
    root,
    'docs/audit/ui/web/v1.json',
    JSON.stringify({
      date: '2026-10-15',
      commit: '1111111',
      scope: 'Full UI',
      report: 'docs/audit/ui/web/reports/v1/review.html',
      raised: [
        {
          id: 'A1',
          title: 'Crowded header',
          kind: 'design',
          severity: 'medium',
          where: 'Home',
          problem: 'Crowded',
          proposal: 'Space out',
        },
      ],
    }),
  )
  write(
    root,
    'docs/audit/ui/admin/v1.json',
    JSON.stringify({
      date: '2026-10-15',
      commit: '1111111',
      scope: 'Full UI',
      report: 'docs/audit/ui/admin/reports/v1/review.html',
      raised: [
        {
          id: 'A1',
          title: 'Crowded header',
          kind: 'design',
          severity: 'medium',
          where: 'Dashboard',
          problem: 'Crowded',
          proposal: 'Space out',
        },
      ],
    }),
  )

  const unreconciled = readCarapaceStatus({ root, prompt: 'decide verdicts for web' })
  assert.equal(unreconciled.stage, 'reconcile')
  assert.equal(unreconciled.nextPrompt, '/carapace reconcile shared findings')
  assert.equal(unreconciled.preflight.hasConflict, true)
  assert.equal(unreconciled.preflight.conflicts[0].kind, 'unreconciled-multi-app-audit')

  // Remove admin so web is a single-app audit; verify undecided -> accepted -> closed -> zero-finding v2
  rmSync(join(root, 'docs/audit/ui/admin'), { recursive: true, force: true })
  const undecided = readCarapaceStatus({ root, prompt: 'run' })
  assert.equal(undecided.stage, 'decide')
  assert.equal(undecided.nextPrompt, '/carapace decide web')
  assert.equal(undecided.preflight.hasConflict, true)
  assert.equal(undecided.preflight.conflicts[0].kind, 'undecided-audit-findings')

  write(
    root,
    'docs/audit/ui/web/v1-verdicts.json',
    JSON.stringify({
      date: '2026-10-15',
      by: 'Maintainer',
      decisions: [{ finding: 'A1', verdict: 'accepted', doneWhen: 'Header spaced out' }],
    }),
  )
  // Partial fix with "left" keeps A1 in acceptedPendingCount
  write(
    root,
    'docs/audit/ui/web/fixes/STEP-1.json',
    JSON.stringify({
      version: 1,
      date: '2026-10-15',
      findings: [{ id: 'A1', left: 'Mobile breakpoint still pending' }],
    }),
  )
  const partialFix = readCarapaceStatus({ root })
  assert.equal(partialFix.nextPrompt, '/carapace apply accepted findings for web')

  // Closing A1 in STEP-2 on v1 (which raised findings) triggers needsPostFixReaudit until v2 verifies the fixes hold
  write(
    root,
    'docs/audit/ui/web/fixes/STEP-2.json',
    JSON.stringify({
      version: 1,
      date: '2026-10-16',
      findings: [
        {
          id: 'A1',
          earlierSteps: ['STEP-1'],
          proofs: [{ kind: 'text', file: 'frontend/src/screens/HomeScreen.tsx', holds: ['HomeScreen'] }],
        },
      ],
    }),
  )
  const needsReaudit = readCarapaceStatus({ root })
  assert.equal(needsReaudit.auditState.targets[0].needsPostFixReaudit, true)
  assert.equal(needsReaudit.auditState.targets[0].isClean, false)
  assert.equal(needsReaudit.options[0].id, 'audit-ui')
  assert.match(needsReaudit.options[0].label, /Re-audit screens & UI to verify applied fixes/)

  // Writing a zero-finding v2.json marks UI clean and advances to non-UI audit (never promoting DEFERRED as #1 when clean)
  write(
    root,
    'docs/audit/ui/web/v2.json',
    JSON.stringify({
      date: '2026-10-17',
      commit: '2222222',
      scope: 'Re-audit UI',
      report: 'docs/audit/ui/web/reports/v2/review.html',
      rechecked: [{ finding: 'A1', outcome: 'holds', observed: 'Header spacing holds' }],
      raised: [],
    }),
  )
  const cleanUi = readCarapaceStatus({ root })
  assert.equal(cleanUi.stage, 'idle')
  assert.equal(cleanUi.auditState.targets[0].isClean, true)
  assert.equal(cleanUi.auditState.targets[0].needsPostFixReaudit, false)
  assert.equal(cleanUi.auditState.targets[0].doneCount, 1)
  assert.equal(cleanUi.options[0].id, 'audit-non-ui')
  assert.equal(cleanUi.nextPrompt, '/carapace audit backend, data, and code')
  assert.ok(cleanUi.options.some((o) => o.id === 'promote-audit-dependency-security'))
  assert.ok(cleanUi.options.some((o) => o.id === 'reaudit-ui'))

  // Asking to decide when 0 findings are undecided or to run when NOW is IDLE without accepted findings triggers preflight conflicts
  const decideWhenClean = readCarapaceStatus({ root, prompt: 'decide web' })
  assert.equal(decideWhenClean.preflight.hasConflict, true)
  assert.equal(decideWhenClean.preflight.conflicts[0].kind, 'no-undecided-findings')

  const runWhenIdle = readCarapaceStatus({ root, prompt: 'run' })
  assert.equal(runWhenIdle.preflight.hasConflict, true)
  assert.equal(runWhenIdle.preflight.conflicts[0].kind, 'no-active-now-task')

  // Uninitialized subdirectory inside an outer git repository triggers outerGitRoot detection and preflight conflict
  spawnSync('git', ['init', '-b', 'main'], { cwd: root, encoding: 'utf8' })
  const nestedSubdir = join(root, 'nested-project')
  mkdirSync(nestedSubdir, { recursive: true })
  write(nestedSubdir, 'apps/checkout/checkout.mjs', 'export const x = 1\n')
  write(nestedSubdir, 'apps/merchant/payout.mjs', 'export const y = 2\n')
  const nestedStatus = readCarapaceStatus({ root: nestedSubdir, prompt: 'audit' })
  assert.equal(nestedStatus.appProfile.hasUi, false)
  assert.equal(nestedStatus.gitState.isGitRepo, false)
  assert.ok(nestedStatus.gitState.outerGitRoot)
  assert.equal(nestedStatus.preflight.hasConflict, true)
  assert.equal(nestedStatus.preflight.conflicts[0].kind, 'uninitialized-git-subdirectory')
})

test('capability profiles gate project-type engines and preflight requests', () => {
  const root = tempRepo()
  const plan = [
    '<!-- execution-role: canonical -->',
    '<!-- execution-register:start -->',
    '`NOW`: `P1.1`',
    '',
    '| Order | ID | Kind | State | Work and completion boundary | Source or evidence |',
    '| --- | --- | --- | --- | --- | --- |',
    '| 1 | `P1.1` | `IMPLEMENTATION` | `NOW` | Write a document. | Plan |',
    '<!-- execution-register:end -->',
  ].join('\n')
  write(root, 'docs/execution-plan.md', plan)
  const config = (extra) => JSON.stringify({
    schema: 2,
    canonical: 'docs/execution-plan.md',
    completionProofs: { directory: 'docs/execution-proofs' },
    requiredGlobs: ['docs/**/*plan*.md', 'docs/**/*audit*.md'],
    roles: {
      evidence: ['docs/**/*audit*.md'],
      design: ['docs/*.md'],
      validation: ['docs/validation/*.md'],
      archive: ['docs/archive/**/*.md'],
    },
    workflow: { yolo: false, inline: true, maxVerifyRetries: 1, maxRethinks: 1 },
    ...extra,
  })

  // Absent profile preserves the old all-on behavior.
  write(root, '.execution-plan-integrity.json', config({}))
  const fallback = readCarapaceStatus({ root })
  assert.equal(fallback.capabilities.profile, 'fullstack')
  assert.equal(fallback.capabilities.values.uiAudit.enabled, true)

  write(root, '.execution-plan-integrity.json', config({ profile: 'docs-only' }))
  const docs = readCarapaceStatus({ root, prompt: 'audit screens and UI' })
  assert.equal(docs.capabilities.profile, 'docs-only')
  assert.equal(docs.capabilities.values.uiAudit.enabled, false)
  assert.equal(docs.capabilities.values.uiAudit.source, 'profile')
  assert.equal(docs.capabilities.values.testGates.enabled, false)
  assert.equal(docs.preflight.hasConflict, true)
  assert.equal(docs.preflight.conflicts[0].kind, 'capability-disabled')
  assert.match(docs.preflight.conflicts[0].message, /capabilities\.uiAudit/)
  assert.equal(docs.preflight.conflicts[0].options[0].recommended, true)
  // Scoped audit menu options are gated by their matching capability (REQ-PM-1).
  assert.equal(docs.options.find((option) => option.id === 'audit')?.disabled, true)
  assert.equal(docs.options.find((option) => option.id === 'audit')?.reason, 'capabilities.nonUiAudit is disabled')
  assert.equal(docs.nextPrompt, '/carapace plan P1.1')

  // Explicit capabilities override the profile; drift is reported, not silently fixed.
  write(root, '.execution-plan-integrity.json', config({ profile: 'docs-only', capabilities: { uiAudit: true } }))
  const override = readCarapaceStatus({ root })
  assert.equal(override.capabilities.values.uiAudit.enabled, true)
  assert.equal(override.capabilities.values.uiAudit.source, 'explicit')
  assert.ok(override.capabilities.drift.some((item) => item.includes('no UI files')))
})

test('documented menu and report commands do not collide with an active NOW', () => {
  const root = tempRepo()
  write(root, '.execution-plan-integrity.json', JSON.stringify({
    schema: 2,
    canonical: 'docs/execution-plan.md',
    completionProofs: { directory: 'docs/execution-proofs' },
    requiredGlobs: ['docs/**/*.md'],
    roles: { evidence: ['docs/**/*audit*.md'], design: ['docs/*.md'] },
    workflow: { yolo: false, inline: true, maxVerifyRetries: 1, maxRethinks: 1 },
  }))
  write(root, 'docs/execution-plan.md', [
    '<!-- execution-role: canonical -->',
    '<!-- execution-register:start -->',
    '`NOW`: `ACTIVE-STEP`',
    '',
    '| Order | ID | Kind | State | Work and completion boundary | Source or evidence |',
    '| --- | --- | --- | --- | --- | --- |',
    '| 1 | `ACTIVE-STEP` | `IMPLEMENTATION` | `NOW` | Active work. | Plan |',
    '<!-- execution-register:end -->',
  ].join('\n'))
  write(root, 'docs/active-requirements.md', [
    '<!-- execution-role: design -->',
    'Phase: approved',
    'Locked 2026-11-26 from the maintainer\'s direction during `ACTIVE-STEP`.',
    'This is the authority for `ACTIVE-STEP`.',
    '### REQ-A1 — first assertion',
    '## Non-goals',
    '- None.',
  ].join('\n'))

  for (const prompt of ['preempt ACTIVE-STEP: switch', 'plan ', 'report web', 'advise', 'next', 'prompt', 'verify', 'run ACTIVE-STEP --discuss', 'lock in the requirements for ACTIVE-STEP']) {
    const status = readCarapaceStatus({ root, prompt })
    assert.deepEqual(status.preflight.conflicts.map((conflict) => conflict.kind), [], `${prompt} must not conflict`)
  }
  assert.equal(readCarapaceStatus({ root, prompt: 'verify', yolo: false }).gate.yolo, false)
})

test('pre-run requirements brief is extracted from the locked design authority', () => {
  const root = tempRepo()
  write(root, '.execution-plan-integrity.json', JSON.stringify({
    schema: 2,
    canonical: 'docs/execution-plan.md',
    completionProofs: { directory: 'docs/execution-proofs' },
    requiredGlobs: ['docs/**/*.md'],
    roles: { evidence: ['docs/evidence/*.md'], design: ['docs/*.md'], validation: ['docs/validation/*.md'], archive: ['docs/archive/*.md'] },
    workflow: { yolo: false, inline: true, maxVerifyRetries: 1, maxRethinks: 1 },
  }))
  write(root, 'docs/execution-plan.md', [
    '<!-- execution-role: canonical -->',
    '<!-- execution-register:start -->',
    '`NOW`: `REQ-TEST-STEP`',
    '',
    '| Order | ID | Kind | State | Work and completion boundary | Source or evidence |',
    '| --- | --- | --- | --- | --- | --- |',
    '| 1 | `REQ-TEST-STEP` | `IMPLEMENTATION` | `NOW` | Build the thing. | Plan |',
    '<!-- execution-register:end -->',
  ].join('\n'))
  const authority = [
    '<!-- execution-role: design -->',
    '# Test requirements',
    '',
    'Phase: approved',
    'Locked 2026-11-26 from the maintainer\'s direction during `REQ-TEST-STEP`.',
    'This is the authority for `REQ-TEST-STEP`. The register alone orders work.',
    '',
    '## Frozen requirements',
    '',
    '### REQ-T1 — first assertion',
    'The first behavior holds.',
    '',
    '### REQ-T2 — second assertion',
    'The second behavior holds.',
    '',
    '## Non-goals',
    '',
    '- No redesign.',
    '- No paid call.',
  ].join('\n')

  write(root, 'docs/test-requirements.md', authority)
  const locked = readCarapaceStatus({ root, prompt: 'run REQ-TEST-STEP' })
  assert.equal(locked.requirements.status, 'LOCKED')
  assert.equal(locked.requirements.taskId, 'REQ-TEST-STEP')
  assert.deepEqual(locked.preflight.conflicts.map((conflict) => conflict.kind), [])
  assert.equal(locked.requirements.source.path, 'docs/test-requirements.md')
  assert.equal(locked.requirements.source.anchor, 'REQ-T1')
  assert.equal(locked.requirements.lockedAt, '2026-11-26')
  assert.deepEqual(locked.requirements.ids.map((id) => id.id), ['REQ-T1', 'REQ-T2'])
  assert.deepEqual(locked.requirements.nonGoals, ['No redesign.', 'No paid call.'])

  // Explicit task IDs in the prompt win over the NOW pointer.
  write(root, 'docs/other-requirements.md', authority.replaceAll('REQ-TEST-STEP', 'OTHER-STEP'))
  const explicit = readCarapaceStatus({ root, prompt: 'run OTHER-STEP' })
  assert.equal(explicit.requirements.taskId, 'OTHER-STEP')
  assert.equal(explicit.requirements.status, 'LOCKED')

  // Two authorities for one task are ambiguous, never silently chosen.
  write(root, 'docs/duplicate-requirements.md', authority)
  const ambiguous = readCarapaceStatus({ root, prompt: 'run REQ-TEST-STEP' })
  assert.equal(ambiguous.requirements.status, 'AMBIGUOUS')
  assert.equal(ambiguous.requirements.candidates.length, 2)

  rmSync(join(root, 'docs/test-requirements.md'), { force: true })
  rmSync(join(root, 'docs/duplicate-requirements.md'), { force: true })
  const missing = readCarapaceStatus({ root, prompt: 'run REQ-TEST-STEP', yolo: true })
  assert.equal(missing.requirements.status, 'MISSING')
  assert.match(missing.requirements.note, /No design-role document/)
  // Yolo still preflights and shows the brief, but does not stop for a decision.
  assert.equal(missing.preflight.hasConflict, false)
  assert.equal(missing.preflight.warnings[0].kind, 'requirements-not-locked')
  assert.equal(missing.preflight.conflicts.length, 0)

  // Default discuss mode (yolo: false) makes the same missing authority a blocking decision.
  const gated = readCarapaceStatus({ root, prompt: 'run REQ-TEST-STEP', yolo: false })
  assert.equal(gated.preflight.hasConflict, true)
  assert.equal(gated.preflight.conflicts[0].kind, 'requirements-not-locked')
  assert.equal(gated.preflight.conflicts[0].options[0].command, '/carapace plan REQ-TEST-STEP')
})

test('fanout analysis preserves non-IMPLEMENTATION register gates and rejects unscoped rows (REQ-RW-4)', () => {
  const implWeb = { id: 'WEB-HOME', kind: 'IMPLEMENTATION', state: 'NOW', work: 'Fix apps/web/src/Home.tsx spacing.' }
  const implAdmin = { id: 'ADMIN-HOME', kind: 'IMPLEMENTATION', state: 'QUEUED', work: 'Fix apps/admin/src/Home.tsx spacing.' }
  const implMobile = { id: 'MOBILE-HOME', kind: 'IMPLEMENTATION', state: 'QUEUED', work: 'Fix apps/mobile/src/Home.tsx spacing.' }
  const valGate = { id: 'VAL-1', kind: 'VALIDATION', state: 'QUEUED', work: 'Validate web slice.' }
  const designGate = { id: 'DES-1', kind: 'DESIGN', state: 'QUEUED', work: 'Lock admin design.' }

  assert.equal(
    analyzeFanoutReadiness([implWeb, valGate, implAdmin], 'WEB-HOME').mode,
    'sequential',
  )
  assert.equal(
    analyzeFanoutReadiness([implWeb, designGate, implAdmin], 'WEB-HOME').mode,
    'sequential',
  )

  const capped = analyzeFanoutReadiness([implWeb, implAdmin, valGate, implMobile], 'WEB-HOME')
  assert.equal(capped.mode, 'parallel-ready')
  assert.deepEqual(capped.parallelIds, ['WEB-HOME', 'ADMIN-HOME'])

  const valThenDesign = analyzeFanoutReadiness(
    [
      { id: 'GATE-NOW', kind: 'VALIDATION', state: 'NOW', work: 'Run baseline validation.' },
      designGate,
      { ...implWeb, state: 'QUEUED' },
      implAdmin,
    ],
    'GATE-NOW',
  )
  assert.equal(valThenDesign.mode, 'sequential')

  const valThenBatch = analyzeFanoutReadiness(
    [
      { id: 'GATE-NOW', kind: 'VALIDATION', state: 'NOW', work: 'Run baseline validation.' },
      {
        id: 'BATCH-QUEUED',
        kind: 'IMPLEMENTATION',
        state: 'QUEUED',
        work: 'Batch: from `abc1234`; web applies `WEB-HOME` owning `packages/ui/`.',
      },
      { ...implWeb, state: 'QUEUED' },
      implAdmin,
    ],
    'GATE-NOW',
  )
  assert.equal(valThenBatch.mode, 'sequential')

  const sharedThenVal = analyzeFanoutReadiness(
    [
      { id: 'SHARED-FRAME', kind: 'IMPLEMENTATION', state: 'NOW', work: 'Update packages/ui shared frame.' },
      valGate,
      { ...implWeb, state: 'QUEUED' },
      implAdmin,
    ],
    'SHARED-FRAME',
  )
  assert.equal(sharedThenVal.mode, 'sequential')

  const unscopedA = { id: 'TASK-A', kind: 'IMPLEMENTATION', state: 'NOW', work: 'Tighten error copy.' }
  const unscopedB = { id: 'TASK-B', kind: 'IMPLEMENTATION', state: 'QUEUED', work: 'Tighten retry timing.' }
  assert.equal(analyzeFanoutReadiness([unscopedA, unscopedB], 'TASK-A').mode, 'sequential')
  assert.equal(analyzeFanoutReadiness([implWeb, unscopedB], 'WEB-HOME').mode, 'sequential')
  assert.equal(analyzeFanoutReadiness([unscopedA, implAdmin], 'TASK-A').mode, 'sequential')

  const sharedThenUnscoped = analyzeFanoutReadiness(
    [
      { id: 'SHARED-FRAME', kind: 'IMPLEMENTATION', state: 'NOW', work: 'Update packages/ui shared frame.' },
      { ...unscopedA, state: 'QUEUED' },
      unscopedB,
    ],
    'SHARED-FRAME',
  )
  assert.equal(sharedThenUnscoped.mode, 'sequential')
})

test('requirements target resolution handles natural prompts, dotted IDs, and token boundaries (REQ-RW-5)', () => {
  const status = {
    now: 'P1.2',
    rows: [
      { id: 'P1', kind: 'IMPLEMENTATION', state: 'DONE', work: 'Base work.' },
      { id: 'P1.2', kind: 'IMPLEMENTATION', state: 'NOW', work: 'Dotted step.' },
      { id: 'AUTH-1', kind: 'IMPLEMENTATION', state: 'QUEUED', work: 'Auth step.' },
    ],
    unorderedRows: [{ id: 'DEC-2', kind: 'DECISION', state: 'DEFERRED', work: 'Pending decision.' }],
  }

  for (const prompt of ['run the tests', 'run tests', 'run all', 'run all tasks in parallel', 'run UI tests', 'run Tests', 'run API', 'run and P2.3']) {
    assert.deepEqual(targetTaskIds(status, prompt), ['P1.2'], `natural prompt "${prompt}" must fall back to NOW`)
    assert.equal(targetTaskId(status, prompt), 'P1.2')
  }

  assert.deepEqual(targetTaskIds(status, 'run tests for P1.2'), ['P1.2'])
  assert.deepEqual(targetTaskIds(status, 'run p1.2'), ['P1.2'])
  assert.deepEqual(targetTaskIds(status, 'run P1.2 and P1'), ['P1.2', 'P1'])
  assert.deepEqual(targetTaskIds(status, 'run P2.3'), ['P2.3'])
  assert.deepEqual(targetTaskIds(status, 'run `P2.3`.'), ['P2.3'])
  assert.deepEqual(targetTaskIds(status, 'run W1, `A1`, and P2.3.'), ['W1', 'A1', 'P2.3'])
  assert.deepEqual(targetTaskIds(status, 'promote dec-2'), ['DEC-2'])
  assert.deepEqual(targetTaskIds(status, 'run AUTH-10'), ['AUTH-10'])
  assert.deepEqual(targetTaskIds(status, 'run P1.2.1'), ['P1.2.1'])
  assert.deepEqual(targetTaskIds(status, 'run P1.20'), ['P1.20'])
  assert.deepEqual(targetTaskIds(status, 'check AUTH-10'), ['P1.2'])
  assert.deepEqual(targetTaskIds({ now: 'IDLE', rows: [] }, 'run'), [])
  assert.equal(targetTaskId({ now: 'NONE', rows: [] }, 'run the tests'), null)

  const root = tempRepo()
  write(
    root,
    'docs/auth10.md',
    [
      '<!-- execution-role: design -->',
      'Phase: approved',
      'Locked 2026-11-26.',
      'This is the authority for AUTH-10, AUTH-1-SUB, SUB-AUTH-1, AUTH-1.2, P1.2.1, P1.20.',
      '### REQ-A10 — tenth auth rule',
    ].join('\n'),
  )
  write(
    root,
    'docs/p12.md',
    [
      '<!-- execution-role: design -->',
      'Phase: approved',
      'Locked 2026-11-26.',
      'This is the authority for P1.2. Do not apply to AUTH-1.',
      '### REQ-P12 — dotted rule',
    ].join('\n'),
  )

  const auth1 = readRequirementsBrief({ root, roles: { design: ['docs/*.md'] }, taskId: 'AUTH-1' })
  assert.equal(auth1.status, 'MISSING')

  const auth10 = readRequirementsBrief({ root, roles: { design: ['docs/*.md'] }, taskId: 'AUTH-10' })
  assert.equal(auth10.status, 'LOCKED')
  assert.equal(auth10.source.path, 'docs/auth10.md')

  const p12 = readRequirementsBrief({ root, roles: { design: ['docs/*.md'] }, taskId: 'P1.2' })
  assert.equal(p12.status, 'LOCKED')
  assert.equal(p12.source.path, 'docs/p12.md')
  assert.deepEqual(p12.ids, [
    { id: 'REQ-P12', statement: 'dotted rule', source: { path: 'docs/p12.md', anchor: 'REQ-P12' } },
  ])

  const p1 = readRequirementsBrief({ root, roles: { design: ['docs/*.md'] }, taskId: 'P1' })
  assert.equal(p1.status, 'MISSING')
})

test('requirements extraction parses heading and bullet REQs while skipping fences, non-goals, and prose (REQ-RW-5)', () => {
  const root = tempRepo()
  write(
    root,
    'docs/formats.md',
    [
      '<!-- execution-role: design -->',
      'Phase: approved',
      'Locked 2026-11-26.',
      'This is the authority for `FMT-1`.',
      '',
      'REQ-PROSE-1 — plain prose paragraph must not be parsed.',
      'See REQ-PROSE-2: mid-sentence mention must not be parsed.',
      '- See REQ-PROSE-3: mid-sentence bullet mention must not be parsed.',
      '- REQ-EMPTY:',
      '- **REQ-EMPTY-BOLD:**',
      '',
      '### REQ-H1 — heading em-dash',
      '## `REQ-H2`: backticked heading colon',
      '#### **REQ-H3** - bold heading hyphen',
      '- **REQ-B1**: bold bullet colon',
      '- **REQ-B2:** colon inside bold',
      '- **REQ-B3 — whole bullet bold**',
      '- REQ-B4 — plain bullet em-dash',
      '  - `REQ-B5` - indented backticked hyphen',
      '  * REQ-B4 — duplicate ID ignored',
      '',
      '```markdown',
      '### REQ-FENCE-1 — inside backtick fence',
      '- REQ-FENCE-2: inside backtick fence',
      '```',
      '',
      '~~~text',
      '- REQ-TILDE-1 — inside tilde fence',
      '~~~',
      '',
      '## Non-goals',
      '- REQ-NG-1 — inside H2 non-goals',
      '- No magic defaults.',
      '',
      '### Non-goals details',
      '- REQ-NG-2: inside H3 under H2 non-goals',
      '',
      '## Additional frozen',
      '### Non-goals',
      '- REQ-NG-3: inside H3 non-goals',
      '### REQ-H4 – en-dash after H3 non-goals',
    ].join('\n'),
  )

  const brief = readRequirementsBrief({ root, roles: { design: ['docs/*.md'] }, taskId: 'FMT-1' })
  assert.equal(brief.status, 'LOCKED')
  assert.deepEqual(brief.ids, [
    { id: 'REQ-H1', statement: 'heading em-dash', source: { path: 'docs/formats.md', anchor: 'REQ-H1' } },
    { id: 'REQ-H2', statement: 'backticked heading colon', source: { path: 'docs/formats.md', anchor: 'REQ-H2' } },
    { id: 'REQ-H3', statement: 'bold heading hyphen', source: { path: 'docs/formats.md', anchor: 'REQ-H3' } },
    { id: 'REQ-B1', statement: 'bold bullet colon', source: { path: 'docs/formats.md', anchor: 'REQ-B1' } },
    { id: 'REQ-B2', statement: 'colon inside bold', source: { path: 'docs/formats.md', anchor: 'REQ-B2' } },
    { id: 'REQ-B3', statement: 'whole bullet bold', source: { path: 'docs/formats.md', anchor: 'REQ-B3' } },
    { id: 'REQ-B4', statement: 'plain bullet em-dash', source: { path: 'docs/formats.md', anchor: 'REQ-B4' } },
    { id: 'REQ-B5', statement: 'indented backticked hyphen', source: { path: 'docs/formats.md', anchor: 'REQ-B5' } },
    { id: 'REQ-H4', statement: 'en-dash after H3 non-goals', source: { path: 'docs/formats.md', anchor: 'REQ-H4' } },
  ])
  assert.equal(brief.source.path, 'docs/formats.md')
  assert.equal(brief.source.anchor, 'REQ-H1')
  assert.ok(brief.nonGoals.includes('No magic defaults.'))
})

test('requirements extraction discovers standards.designAuthority safely and deduplicates with roles.design (REQ-RW-5)', () => {
  const root = tempRepo()
  write(
    root,
    'docs/DESIGN.md',
    [
      '# App Design Authority',
      'Phase: approved',
      'Locked 2026-11-26.',
      'This is the authority for `UI-1`.',
      '- **REQ-UI-1**: Preserve header height.',
    ].join('\n'),
  )
  write(
    root,
    'docs/design-authority.md',
    [
      '<!-- execution-role: design -->',
      'Phase: approved',
      'Locked 2026-11-25.',
      'This is the authority for `API-1`.',
      '### REQ-API-1 — Return structured errors',
    ].join('\n'),
  )
  write(
    root,
    'docs/archived-authority.md',
    [
      '<!-- execution-role: archive -->',
      'Locked 2026-11-20.',
      'This is the authority for `ARCH-1`.',
      '### REQ-ARCH-1 — Must be rejected',
    ].join('\n'),
  )
  write(
    root,
    'docs/audit/ui/web/config.json',
    JSON.stringify({ standards: { designAuthority: '`docs/DESIGN.md`, The App' } }),
  )
  write(
    root,
    'docs/audit/non-ui/api/config.json',
    JSON.stringify({ standards: { designAuthority: 'docs/design-authority.md' } }),
  )
  write(
    root,
    'docs/audit/ui/bad-traversal/config.json',
    JSON.stringify({ standards: { designAuthority: '../outside-escape.md' } }),
  )
  write(
    root,
    'docs/audit/ui/archived/config.json',
    JSON.stringify({ standards: { designAuthority: 'docs/archived-authority.md' } }),
  )
  write(root, 'docs/audit/ui/broken/config.json', '{ invalid json')

  // Unmarked file discovered via annotated backticked standards.designAuthority
  const uiBrief = readRequirementsBrief({ root, roles: { design: ['docs/*.md'] }, taskId: 'UI-1' })
  assert.equal(uiBrief.status, 'LOCKED')
  assert.equal(uiBrief.source.path, 'docs/DESIGN.md')
  assert.deepEqual(uiBrief.ids[0].source, { path: 'docs/DESIGN.md', anchor: 'REQ-UI-1' })

  // File matched by BOTH roles.design and plain standards.designAuthority is scanned once, not AMBIGUOUS
  const apiBrief = readRequirementsBrief({ root, roles: { design: ['docs/*.md'] }, taskId: 'API-1' })
  assert.equal(apiBrief.status, 'LOCKED')
  assert.equal(apiBrief.source.path, 'docs/design-authority.md')

  // Explicit archive role is rejected even when named in standards.designAuthority
  const archivedBrief = readRequirementsBrief({ root, roles: { design: ['docs/*.md'] }, taskId: 'ARCH-1' })
  assert.equal(archivedBrief.status, 'MISSING')

  // Traversal outside root via designAuthorities parameter is rejected
  const traversalBrief = readRequirementsBrief({
    root,
    roles: {},
    taskId: 'ESC-1',
    designAuthorities: ['../outside-escape.md', '/etc/passwd'],
  })
  assert.equal(traversalBrief.status, 'MISSING')
})

test('requirements extraction aggregates multi-task prompts and Batch rows with per-REQ sources (REQ-RW-5)', () => {
  const root = tempRepo()
  write(
    root,
    '.execution-plan-integrity.json',
    JSON.stringify({
      schema: 2,
      canonical: 'docs/execution-plan.md',
      completionProofs: { directory: 'docs/execution-proofs' },
      requiredGlobs: ['docs/**/*.md'],
      roles: { design: ['docs/*.md'] },
      workflow: { yolo: false, inline: true, maxVerifyRetries: 1, maxRethinks: 1 },
    }),
  )
  write(
    root,
    'docs/execution-plan.md',
    [
      '<!-- execution-role: canonical -->',
      '<!-- execution-register:start -->',
      '`NOW`: `WEB-HOME`',
      '',
      '| Order | ID | Kind | State | Work and completion boundary | Source or evidence |',
      '| --- | --- | --- | --- | --- | --- |',
      '| 1 | `WEB-HOME` | `IMPLEMENTATION` | `NOW` | Fix apps/web/src/Home.tsx spacing. | Audit |',
      '| 2 | `ADMIN-HOME` | `IMPLEMENTATION` | `QUEUED` | Fix apps/admin/src/Home.tsx spacing. | Audit |',
      '<!-- execution-register:end -->',
    ].join('\n'),
  )
  write(
    root,
    'docs/web-authority.md',
    [
      '<!-- execution-role: design -->',
      'Phase: approved',
      'Locked 2026-11-20.',
      'This is the authority for `WEB-HOME`, `W1`, `P1.2`.',
      '### REQ-W1 — Web spacing holds',
      '## Non-goals',
      '- No theme overhaul.',
    ].join('\n'),
  )
  write(
    root,
    'docs/admin-authority.md',
    [
      '<!-- execution-role: design -->',
      'Phase: approved',
      'Locked 2026-11-26.',
      'This is the authority for `ADMIN-HOME`, `A1`.',
      '- **REQ-A1**: Admin spacing holds',
      '## Non-goals',
      '- No theme overhaul.',
      '- No role changes.',
    ].join('\n'),
  )

  // Multi-task prompt brief with both tasks LOCKED in separate authority docs
  const multiLocked = readCarapaceStatus({ root, prompt: 'run WEB-HOME ADMIN-HOME in parallel' })
  assert.equal(multiLocked.requirements.status, 'LOCKED')
  assert.equal(multiLocked.requirements.taskId, 'WEB-HOME, ADMIN-HOME')
  assert.deepEqual(multiLocked.requirements.taskIds, ['WEB-HOME', 'ADMIN-HOME'])
  assert.equal(multiLocked.requirements.lockedAt, '2026-11-26')
  assert.equal(multiLocked.requirements.note, null)
  assert.deepEqual(multiLocked.requirements.sources, [
    { path: 'docs/web-authority.md', anchor: 'REQ-W1' },
    { path: 'docs/admin-authority.md', anchor: 'REQ-A1' },
  ])
  assert.deepEqual(multiLocked.requirements.ids, [
    { id: 'REQ-W1', statement: 'Web spacing holds', source: { path: 'docs/web-authority.md', anchor: 'REQ-W1' } },
    { id: 'REQ-A1', statement: 'Admin spacing holds', source: { path: 'docs/admin-authority.md', anchor: 'REQ-A1' } },
  ])
  assert.deepEqual(multiLocked.requirements.nonGoals, ['No theme overhaul.', 'No role changes.'])
  assert.equal(multiLocked.requirements.tasks.length, 2)

  // Natural prompt falls back to NOW (WEB-HOME) and stays LOCKED under --no-yolo
  const naturalRun = readCarapaceStatus({ root, prompt: 'run the tests', yolo: false })
  assert.equal(naturalRun.requirements.taskId, 'WEB-HOME')
  assert.equal(naturalRun.requirements.status, 'LOCKED')
  assert.equal(naturalRun.preflight.conflicts.some((c) => c.kind === 'requirements-not-locked'), false)

  // Multi-task brief with one AMBIGUOUS task propagates AMBIGUOUS and deduplicated candidates
  write(
    root,
    'docs/admin-duplicate.md',
    [
      '<!-- execution-role: design -->',
      'Locked 2026-11-26.',
      'This is the authority for `ADMIN-HOME`.',
      '- REQ-A2: Duplicate admin authority',
    ].join('\n'),
  )
  const multiAmbiguous = readCarapaceStatus({ root, prompt: 'run WEB-HOME ADMIN-HOME', yolo: false })
  assert.equal(multiAmbiguous.requirements.status, 'AMBIGUOUS')
  assert.deepEqual(multiAmbiguous.requirements.candidates, ['docs/admin-authority.md', 'docs/admin-duplicate.md'])
  assert.ok(multiAmbiguous.preflight.conflicts.some((c) => c.kind === 'requirements-not-locked'))
  rmSync(join(root, 'docs/admin-duplicate.md'), { force: true })

  // Batch: row brief when NOW = BATCH-1 applies W1 and A1 (all LOCKED)
  write(
    root,
    'docs/execution-plan.md',
    [
      '<!-- execution-role: canonical -->',
      '<!-- execution-register:start -->',
      '`NOW`: `BATCH-1`',
      '',
      '| Order | ID | Kind | State | Work and completion boundary | Source or evidence |',
      '| --- | --- | --- | --- | --- | --- |',
      '| 1 | `BATCH-1` | `VALIDATION` | `NOW` | Batch: from `abc1234`; web applies `W1`, `P1.2` on branch `b1`, owning `apps/web/`; admin applies `A1` on branch `b2`, owning `apps/admin/`. | Direction |',
      '| 2 | `W1` | `IMPLEMENTATION` | `QUEUED` | Fix apps/web/src/Header.tsx. | Audit |',
      '| 3 | `P1.2` | `IMPLEMENTATION` | `QUEUED` | Fix apps/web/src/Footer.tsx. | Audit |',
      '| 4 | `A1` | `IMPLEMENTATION` | `QUEUED` | Fix apps/admin/src/Header.tsx. | Audit |',
      '<!-- execution-register:end -->',
    ].join('\n'),
  )
  const batchLocked = readCarapaceStatus({ root, prompt: 'run BATCH-1', yolo: false })
  assert.equal(batchLocked.requirements.status, 'LOCKED')
  assert.equal(batchLocked.requirements.taskId, 'BATCH-1')
  assert.equal(batchLocked.requirements.batchId, 'BATCH-1')
  assert.deepEqual(batchLocked.requirements.taskIds, ['W1', 'P1.2', 'A1'])
  assert.equal(batchLocked.requirements.lockedAt, '2026-11-26')
  assert.deepEqual(batchLocked.requirements.ids, [
    { id: 'REQ-W1', statement: 'Web spacing holds', source: { path: 'docs/web-authority.md', anchor: 'REQ-W1' } },
    { id: 'REQ-A1', statement: 'Admin spacing holds', source: { path: 'docs/admin-authority.md', anchor: 'REQ-A1' } },
  ])
  assert.deepEqual(batchLocked.preflight.conflicts.map((c) => c.kind), [])

  // Partial MISSING in a Batch: row reports aggregate MISSING and blocks under --no-yolo
  rmSync(join(root, 'docs/admin-authority.md'), { force: true })
  const batchPartial = readCarapaceStatus({ root, prompt: 'run BATCH-1', yolo: false })
  assert.equal(batchPartial.requirements.status, 'MISSING')
  assert.equal(batchPartial.requirements.taskId, 'BATCH-1')
  assert.equal(batchPartial.requirements.lockedAt, null)
  assert.match(batchPartial.requirements.note, /A1:/)
  assert.equal(batchPartial.preflight.hasConflict, true)
  assert.ok(batchPartial.preflight.conflicts.some((c) => c.kind === 'requirements-not-locked'))

  // Partial MISSING in a multi-task prompt also blocks under --no-yolo
  const multiPartial = readCarapaceStatus({ root, prompt: 'run W1 A1', yolo: false })
  assert.equal(multiPartial.requirements.status, 'MISSING')
  assert.equal(multiPartial.requirements.taskId, 'W1, A1')
  assert.ok(multiPartial.preflight.conflicts.some((c) => c.kind === 'requirements-not-locked'))

  // Batch fallback: when all members are MISSING, a direct authority for BATCH-1 resolves
  rmSync(join(root, 'docs/web-authority.md'), { force: true })
  write(
    root,
    'docs/batch-direct.md',
    [
      '<!-- execution-role: design -->',
      'Phase: approved',
      'Locked 2026-11-26.',
      'This is the authority for `BATCH-1`.',
      '### REQ-B-DIRECT — Batch level authority',
    ].join('\n'),
  )
  const batchDirect = readCarapaceStatus({ root, prompt: 'run BATCH-1', yolo: false })
  assert.equal(batchDirect.requirements.status, 'LOCKED')
  assert.equal(batchDirect.requirements.taskId, 'BATCH-1')
  assert.equal(batchDirect.requirements.source.path, 'docs/batch-direct.md')
  assert.deepEqual(batchDirect.preflight.conflicts.map((c) => c.kind), [])
})

test('every proceed-without preflight option bypasses its conflict without looping (REQ-RW-6)', () => {
  const docsCaps = {
    profile: 'docs-only',
    values: {
      uiAudit: { enabled: false, source: 'profile' },
      nonUiAudit: { enabled: false, source: 'profile' },
      fanoutWorktrees: { enabled: false, source: 'profile' },
      devServer: { enabled: false, source: 'profile' },
      testGates: { enabled: false, source: 'profile' },
    },
  }
  const cases = [
    {
      kind: 'capability-disabled',
      prompt: '/carapace audit screens and UI',
      status: {
        initialized: true,
        now: 'P1.1',
        rows: [{ id: 'P1.1', state: 'NOW', kind: 'IMPLEMENTATION', work: 'Write docs.' }],
        capabilities: docsCaps,
      },
    },
    {
      kind: 'unmigrated-queue',
      prompt: '/carapace run BROWSER-WEB-APP',
      status: {
        initialized: true,
        now: 'BROWSER-WEB-APP',
        unmigratedNow: 'APP-AUDIT-FRAME',
        rows: [{ id: 'BROWSER-WEB-APP', state: 'NOW', kind: 'IMPLEMENTATION', work: 'Parent.' }],
      },
    },
    {
      kind: 'unreconciled-multi-app-audit',
      prompt: '/carapace decide verdicts for web',
      status: {
        initialized: true,
        now: 'IDLE',
        rows: [],
        auditState: {
          unreconciled: [{ audit: 'ui', apps: ['web@v1', 'admin@v1'] }],
          undecided: [{ audit: 'ui', target: 'web', version: 1, openCount: 1, triggeredCount: 0, openReopens: [] }],
        },
      },
    },
    {
      kind: 'undecided-audit-findings',
      prompt: '/carapace run P1.1',
      status: {
        initialized: true,
        now: 'P1.1',
        rows: [{ id: 'P1.1', state: 'NOW', kind: 'IMPLEMENTATION', work: 'Build feature.' }],
        auditState: {
          unreconciled: [],
          undecided: [{ audit: 'ui', target: 'web', version: 1, openCount: 2, triggeredCount: 0, openReopens: [] }],
        },
      },
    },
  ]

  for (const { kind, prompt, status } of cases) {
    const initial = evaluatePromptConflicts(status, prompt)
    const conflict = initial.conflicts.find((c) => c.kind === kind)
    assert.ok(conflict, `${kind} should fire initially`)
    const option2 = conflict.options[1]
    assert.equal(option2.recommended, false)
    assert.doesNotMatch(option2.command, /\/carapace\s+\/carapace/i)

    for (const replay of [option2.command, option2.command.replace(/^\/carapace\s+/i, '')]) {
      const rerun = evaluatePromptConflicts(status, replay)
      const kinds = rerun.conflicts.map((c) => c.kind)
      assert.equal(kinds.includes(kind), false, `${kind} must not recur for "${replay}"`)
      assert.equal(kinds.includes('active-now-task'), false, `no spurious active-now-task for "${replay}"`)
      assert.equal(kinds.includes('no-undecided-findings'), false, `no spurious no-undecided-findings for "${replay}"`)
    }
  }

  // Replaying "proceed without verdicts:" when undecided is empty must not trigger no-undecided-findings.
  const afterDecided = evaluatePromptConflicts(
    {
      initialized: true,
      now: 'P1.1',
      rows: [{ id: 'P1.1', state: 'NOW', kind: 'IMPLEMENTATION', work: 'Build feature.' }],
      auditState: { unreconciled: [], undecided: [] },
    },
    '/carapace proceed without verdicts: run P1.1',
  )
  assert.deepEqual(afterDecided.conflicts.map((c) => c.kind), [])

  // Cross-conflict isolation: bypassing unmigrated-queue does not silently bypass undecided-audit-findings.
  const combinedStatus = {
    initialized: true,
    now: 'BROWSER-WEB-APP',
    unmigratedNow: 'APP-AUDIT-FRAME',
    rows: [{ id: 'BROWSER-WEB-APP', state: 'NOW', kind: 'IMPLEMENTATION', work: 'Parent.' }],
    auditState: {
      unreconciled: [],
      undecided: [{ audit: 'ui', target: 'web', version: 1, openCount: 1, triggeredCount: 0, openReopens: [] }],
    },
  }
  const both = evaluatePromptConflicts(combinedStatus, 'run BROWSER-WEB-APP')
  assert.deepEqual(both.conflicts.map((c) => c.kind), ['unmigrated-queue', 'undecided-audit-findings'])

  const afterMigrationBypass = evaluatePromptConflicts(combinedStatus, both.conflicts[0].options[1].command)
  assert.deepEqual(afterMigrationBypass.conflicts.map((c) => c.kind), ['undecided-audit-findings'])

  const afterBothBypasses = evaluatePromptConflicts(
    combinedStatus,
    afterMigrationBypass.conflicts[0].options[1].command,
  )
  assert.deepEqual(afterBothBypasses.conflicts.map((c) => c.kind), [])
})

test('capability and parallel preflight gating cover bare audits, plural keywords, and unsafe fan-out modes (REQ-RW-7)', () => {
  const root = tempRepo()
  write(
    root,
    'docs/execution-plan.md',
    [
      '<!-- execution-role: canonical -->',
      '<!-- execution-register:start -->',
      '`NOW`: `APP-AUDIT-HOME`',
      '',
      '| Order | ID | Kind | State | Work and completion boundary | Source or evidence |',
      '| --- | --- | --- | --- | --- | --- |',
      '| 1 | `APP-AUDIT-HOME` | `IMPLEMENTATION` | `NOW` | Update backend/src/contract.ts and frontend/src/api.ts. | Audit |',
      '| 2 | `APP-AUDIT-SETTINGS` | `IMPLEMENTATION` | `QUEUED` | Update backend/src/contract.ts and frontend/src/api.ts. | Audit |',
      '<!-- execution-register:end -->',
    ].join('\n'),
  )
  const writeConfig = (extra) =>
    write(
      root,
      '.execution-plan-integrity.json',
      JSON.stringify({
        schema: 2,
        canonical: 'docs/execution-plan.md',
        completionProofs: { directory: 'docs/execution-proofs' },
        ...extra,
      }),
    )

  writeConfig({ profile: 'docs-only' })
  for (const prompt of ['audit', '/carapace audit']) {
    const bareDocs = readCarapaceStatus({ root, prompt })
    const capConflict = bareDocs.preflight.conflicts.find((c) => c.kind === 'capability-disabled')
    assert.ok(capConflict, `bare "${prompt}" on docs-only must raise capability-disabled`)
    assert.match(capConflict.message, /capabilities\.uiAudit/)
    assert.match(capConflict.message, /capabilities\.nonUiAudit/)
    assert.equal(bareDocs.options.find((o) => o.id === 'audit')?.disabled, undefined)
  }

  // Task IDs containing AUDIT, FANOUT, or BROWSER must not falsely trigger capability or parallel checks.
  write(
    root,
    'docs/execution-plan.md',
    [
      '<!-- execution-role: canonical -->',
      '<!-- execution-register:start -->',
      '`NOW`: `APP-AUDIT-HOME`',
      '',
      '| Order | ID | Kind | State | Work and completion boundary | Source or evidence |',
      '| --- | --- | --- | --- | --- | --- |',
      '| 1 | `APP-AUDIT-HOME` | `IMPLEMENTATION` | `NOW` | Update backend/src/contract.ts and frontend/src/api.ts. | Audit |',
      '| 2 | `RW-FANOUT-REQ` | `IMPLEMENTATION` | `QUEUED` | Update backend/src/contract.ts and frontend/src/api.ts. | Audit |',
      '| 3 | `BROWSER-WEB-APP` | `IMPLEMENTATION` | `QUEUED` | Update backend/src/contract.ts and frontend/src/api.ts. | Audit |',
      '<!-- execution-register:end -->',
    ].join('\n'),
  )
  for (const prompt of ['run RW-FANOUT-REQ', 'run APP-AUDIT-HOME', 'run BROWSER-WEB-APP']) {
    const taskIdRun = readCarapaceStatus({ root, prompt })
    assert.equal(taskIdRun.preflight.conflicts.some((c) => c.kind === 'capability-disabled'), false, `${prompt} must not trigger capability-disabled`)
    assert.equal(taskIdRun.preflight.conflicts.some((c) => c.kind === 'parallel-not-ready'), false, `${prompt} must not trigger parallel-not-ready`)
  }

  // Plural worktrees and bare parallel trigger fanoutWorktrees capability gating.
  for (const prompt of ['run in worktrees', 'run parallel', 'fan out tasks', 'run batch']) {
    const status = readCarapaceStatus({ root, prompt })
    const capConflict = status.preflight.conflicts.find((c) => c.kind === 'capability-disabled')
    assert.ok(capConflict, `"${prompt}" must trigger capability-disabled for fanoutWorktrees`)
    assert.match(capConflict.message, /capabilities\.fanoutWorktrees/)
  }

  assert.equal(optionCapability('/carapace run in worktrees'), 'fanoutWorktrees')
  assert.equal(optionCapability('/carapace run parallel'), 'fanoutWorktrees')
  assert.equal(optionCapability('/carapace fan out A B'), 'fanoutWorktrees')
  assert.equal(optionCapability('/carapace run batch'), 'fanoutWorktrees')
  assert.equal(optionCapability('/carapace audit non-ui'), 'nonUiAudit')
  assert.equal(optionCapability('/carapace audit'), null)

  // Backend profile keeps nonUiAudit enabled, so bare /carapace audit and /carapace audit non-ui are allowed.
  writeConfig({ profile: 'backend' })
  for (const prompt of ['/carapace audit', '/carapace audit non-ui']) {
    const backendAudit = readCarapaceStatus({ root, prompt })
    assert.equal(backendAudit.preflight.conflicts.some((c) => c.kind === 'capability-disabled'), false, `"${prompt}" must not trigger capability-disabled on backend`)
  }

  // Fullstack (fanoutWorktrees enabled) on sequential register raises parallel-not-ready for parallel requests, not hyphenated IDs.
  writeConfig({ profile: 'fullstack' })
  assert.equal(
    readCarapaceStatus({ root, prompt: 'run RW-FANOUT-REQ' }).preflight.conflicts.some((c) => c.kind === 'parallel-not-ready'),
    false,
  )
  for (const prompt of ['run in parallel', 'run parallel', 'run in worktrees']) {
    const seq = readCarapaceStatus({ root, prompt })
    assert.equal(seq.fanoutAnalysis.mode, 'sequential')
    const conflict = seq.preflight.conflicts.find((c) => c.kind === 'parallel-not-ready')
    assert.ok(conflict, `"${prompt}" on sequential register must raise parallel-not-ready`)
    assert.equal(conflict.options[0].command, '/carapace run APP-AUDIT-HOME')
    assert.equal(conflict.options[0].recommended, true)
  }

  // Idle register raises parallel-not-ready without emitting IDLE or NONE as runnable task IDs.
  for (const pointer of ['IDLE', 'NONE']) {
    write(
      root,
      'docs/execution-plan.md',
      [
        '<!-- execution-role: canonical -->',
        '<!-- execution-register:start -->',
        `\`NOW\`: \`${pointer}\``,
        '',
        '| Order | ID | Kind | State | Work and completion boundary | Source or evidence |',
        '| --- | --- | --- | --- | --- | --- |',
        '| 1 | `P1` | `IMPLEMENTATION` | `DONE` | Completed 2026-10-14; docs/execution-proofs/P1.json. | Proof |',
        '<!-- execution-register:end -->',
      ].join('\n'),
    )
    for (const prompt of ['run in parallel', 'run parallel', 'run in worktrees']) {
      const idleStatus = readCarapaceStatus({ root, prompt })
      assert.equal(idleStatus.fanoutAnalysis.mode, 'idle')
      const conflict = idleStatus.preflight.conflicts.find((c) => c.kind === 'parallel-not-ready')
      assert.ok(conflict, `"${prompt}" on ${pointer} must raise parallel-not-ready`)
      for (const option of conflict.options) {
        assert.doesNotMatch(option.command, /\b(?:IDLE|NONE)\b/i)
      }
    }
  }
})

test('preflight guards IDLE/NONE, checks bare task-ID runs, and anchors lifecycle keywords (REQ-RW-8)', () => {
  // Extra git worktrees on NOW: IDLE and NOW: NONE never emit IDLE/NONE as a runnable task ID.
  for (const pointer of ['IDLE', 'NONE']) {
    const wtStatus = {
      initialized: true,
      now: pointer,
      isBatch: false,
      rows: [{ id: 'P1', state: 'DONE', kind: 'IMPLEMENTATION', work: 'Done.' }],
      unorderedRows: [],
      gitState: {
        isGitRepo: true,
        worktrees: [
          { path: '/tmp/repo', branch: 'main' },
          { path: '/tmp/repo/.worktree/slice-a', branch: 'slice-a' },
        ],
      },
      options: [{ id: 'plan', label: 'Plan a task (Recommended)', recommended: true, command: '/carapace' }],
    }
    for (const prompt of ['run', 'execute', 'build feature', `run ${pointer}`]) {
      const preflight = evaluatePromptConflicts(wtStatus, prompt)
      const wtConflict = preflight.conflicts.find((c) => c.kind === 'active-batch-worktrees')
      assert.ok(wtConflict, `"${prompt}" with extra worktrees on ${pointer} must raise active-batch-worktrees`)
      assert.doesNotMatch(wtConflict.message, /\b(?:Batch|run|close)\s+(?:IDLE|NONE)\b/i)
      for (const option of wtConflict.options) {
        assert.doesNotMatch(option.command, /\b(?:IDLE|NONE)\b/i)
      }
    }
  }

  // Bare run/execute and unknown task IDs on IDLE/NONE raise no-active-now-task and never requirements-not-locked.
  const root = tempRepo()
  write(
    root,
    '.execution-plan-integrity.json',
    JSON.stringify({
      schema: 2,
      canonical: 'docs/execution-plan.md',
      completionProofs: { directory: 'docs/execution-proofs' },
      roles: { design: ['docs/*.md'] },
      workflow: { yolo: false, inline: true, maxVerifyRetries: 1, maxRethinks: 1 },
    }),
  )
  for (const pointer of ['IDLE', 'NONE']) {
    write(
      root,
      'docs/execution-plan.md',
      [
        '<!-- execution-role: canonical -->',
        '<!-- execution-register:start -->',
        `\`NOW\`: \`${pointer}\``,
        ...(pointer === 'IDLE' ? ['`IDLE REASON`: Waiting on `AUDIT-DEPENDENCY-SECURITY`.', '`RESUME WHEN`: Trigger fires.'] : []),
        '',
        '| Order | ID | Kind | State | Work and completion boundary | Source or evidence |',
        '| --- | --- | --- | --- | --- | --- |',
        '| 1 | `P1` | `IMPLEMENTATION` | `DONE` | Completed 2026-10-14; docs/execution-proofs/P1.json. | Proof |',
        ...(pointer === 'IDLE'
          ? [
              '',
              '| ID | Kind | State | Work | Trigger or owner |',
              '| --- | --- | --- | --- | --- |',
              '| `AUDIT-DEPENDENCY-SECURITY` | `VALIDATION` | `DEFERRED` | Dependency audit. | Trigger. |',
            ]
          : []),
        '<!-- execution-register:end -->',
      ].join('\n'),
    )
    for (const prompt of ['/carapace run', '/carapace execute', 'run UNKNOWN-99', 'execute UNKNOWN-99', 'UNKNOWN-99']) {
      for (const yolo of [true, false]) {
        const status = readCarapaceStatus({ root, prompt, yolo })
        const conflictKinds = status.preflight.conflicts.map((c) => c.kind)
        const warningKinds = status.preflight.warnings.map((w) => w.kind)
        assert.ok(conflictKinds.includes('no-active-now-task'), `"${prompt}" on ${pointer} (yolo=${yolo}) must raise no-active-now-task`)
        assert.equal(conflictKinds.includes('requirements-not-locked'), false, `"${prompt}" on ${pointer} must not raise requirements-not-locked`)
        assert.equal(warningKinds.includes('requirements-not-locked'), false, `"${prompt}" on ${pointer} must not warn requirements-not-locked`)
      }
    }
    if (pointer === 'IDLE') {
      const deferredRun = readCarapaceStatus({ root, prompt: 'run AUDIT-DEPENDENCY-SECURITY' })
      assert.equal(deferredRun.preflight.conflicts.some((c) => c.kind === 'no-active-now-task'), false)
    }
  }

  // Prose containing report/lock/plan/status/next/requirements triggers active-now-task; anchored lifecycle commands do not.
  write(
    root,
    'docs/execution-plan.md',
    [
      '<!-- execution-role: canonical -->',
      '<!-- execution-register:start -->',
      '`NOW`: `REQ-TEST-STEP`',
      '',
      '| Order | ID | Kind | State | Work and completion boundary | Source or evidence |',
      '| --- | --- | --- | --- | --- | --- |',
      '| 1 | `REQ-TEST-STEP` | `IMPLEMENTATION` | `NOW` | Implement preflight hardening. | Plan |',
      '<!-- execution-register:end -->',
    ].join('\n'),
  )
  for (const prose of [
    'build a monthly report export',
    'fix the row lock contention bug',
    'add a billing plan switcher',
    'show account status badge',
    'update order status',
    'document next steps for release',
    'gather user requirements for search',
  ]) {
    const res = readCarapaceStatus({ root, prompt: `/carapace ${prose}` })
    const active = res.preflight.conflicts.find((c) => c.kind === 'active-now-task')
    assert.ok(active, `"${prose}" must trigger active-now-task`)
    assert.equal(active.options[1].command, `/carapace preempt REQ-TEST-STEP: ${prose}`)
    const preempted = readCarapaceStatus({ root, prompt: active.options[1].command })
    assert.deepEqual(preempted.preflight.conflicts.map((c) => c.kind), [])
  }

  // Bare task-ID prompts check requirements: warning in yolo, blocking conflict in --no-yolo, clean when locked.
  for (const prompt of ['REQ-TEST-STEP', '/carapace REQ-TEST-STEP', '`REQ-TEST-STEP`']) {
    const yoloMissing = readCarapaceStatus({ root, prompt, yolo: true })
    assert.equal(yoloMissing.preflight.hasConflict, false)
    assert.equal(yoloMissing.preflight.warnings[0]?.kind, 'requirements-not-locked')

    const gatedMissing = readCarapaceStatus({ root, prompt, yolo: false })
    assert.equal(gatedMissing.preflight.hasConflict, true)
    assert.equal(gatedMissing.preflight.conflicts[0]?.kind, 'requirements-not-locked')
    assert.equal(gatedMissing.preflight.conflicts[0]?.options[0].command, '/carapace plan REQ-TEST-STEP')
  }

  write(
    root,
    'docs/req-authority.md',
    [
      '<!-- execution-role: design -->',
      'Phase: approved',
      'Locked 2026-11-26.',
      'This is the authority for `REQ-TEST-STEP`.',
      '### REQ-1 — Preflight holds',
    ].join('\n'),
  )
  for (const prompt of [
    'REQ-TEST-STEP',
    '/carapace REQ-TEST-STEP',
    'report web',
    'lock in the requirements for REQ-TEST-STEP',
    'plan ',
    'status',
    'verify',
    'check',
  ]) {
    const clean = readCarapaceStatus({ root, prompt, yolo: false })
    assert.deepEqual(clean.preflight.conflicts.map((c) => c.kind), [], `"${prompt}" must not conflict`)
    assert.deepEqual(clean.preflight.warnings, [], `"${prompt}" must not warn`)
  }
})

test('core retains pre-canonical capabilities, syncs promoted Recommended labels, and isolates per-app audit tracking (REQ-RW-9)', () => {
  // 1. Pre-canonical config retains resolved capabilities (profile: docs-only) before docs/execution-plan.md exists.
  const preRoot = tempRepo()
  write(
    preRoot,
    '.execution-plan-integrity.json',
    JSON.stringify({
      schema: 2,
      canonical: 'docs/execution-plan.md',
      profile: 'docs-only',
    }),
  )
  for (const prompt of ['audit', 'audit screens and UI']) {
    const pre = readCarapaceStatus({ root: preRoot, prompt })
    assert.equal(pre.initialized, false)
    assert.equal(pre.capabilities.profile, 'docs-only')
    assert.equal(pre.capabilities.values.uiAudit.enabled, false)
    assert.equal(pre.capabilities.values.nonUiAudit.enabled, false)
    assert.equal(pre.capabilities.values.testGates.enabled, false)
    assert.equal(pre.preflight.hasConflict, true)
    assert.equal(pre.preflight.conflicts[0].kind, 'capability-disabled')
  }

  // 2. Disabled top recommended option removes "(Recommended)" from disabled option and promotes first enabled option.
  const promoRoot = tempRepo()
  write(promoRoot, 'frontend/src/screens/HomeScreen.tsx', 'export const Home = () => null\n')
  write(
    promoRoot,
    '.execution-plan-integrity.json',
    JSON.stringify({
      schema: 2,
      canonical: 'docs/execution-plan.md',
      capabilities: { fanoutWorktrees: false },
      roles: { design: ['docs/**/*design*.md'] },
      workflow: { yolo: false, inline: true, maxVerifyRetries: 1, maxRethinks: 1 },
    }),
  )
  write(
    promoRoot,
    'docs/execution-plan.md',
    [
      '<!-- execution-role: canonical -->',
      '<!-- execution-register:start -->',
      '`NOW`: `WEB-HOME`',
      '',
      '| Order | ID | Kind | State | Work and completion boundary | Source or evidence |',
      '| --- | --- | --- | --- | --- | --- |',
      '| 1 | `WEB-HOME` | `IMPLEMENTATION` | `NOW` | Fix apps/web/src/Home.tsx spacing. | Audit |',
      '| 2 | `ADMIN-HOME` | `IMPLEMENTATION` | `QUEUED` | Fix apps/admin/src/Home.tsx spacing. | Audit |',
      '<!-- execution-register:end -->',
    ].join('\n'),
  )
  const parallelFallback = readCarapaceStatus({ root: promoRoot })
  assert.equal(parallelFallback.nextPrompt, '/carapace run WEB-HOME')
  assert.equal(parallelFallback.options[0].disabled, true)
  assert.equal(parallelFallback.options[0].recommended, false)
  assert.doesNotMatch(parallelFallback.options[0].label, /\(Recommended\)/i)
  assert.equal(parallelFallback.options[1].recommended, true)
  assert.match(parallelFallback.options[1].label, / \(Recommended\)$/)
  for (const option of parallelFallback.options) {
    assert.equal(option.recommended, / \(Recommended\)$/.test(option.label))
  }

  // Idle with hasUi: true and uiAudit: false promotes audit-non-ui with synchronized Recommended label.
  write(
    promoRoot,
    '.execution-plan-integrity.json',
    JSON.stringify({
      schema: 2,
      canonical: 'docs/execution-plan.md',
      capabilities: { uiAudit: false, nonUiAudit: true },
      roles: { design: ['docs/**/*design*.md'] },
      workflow: { yolo: false, inline: true, maxVerifyRetries: 1, maxRethinks: 1 },
    }),
  )
  write(
    promoRoot,
    'docs/execution-plan.md',
    [
      '<!-- execution-role: canonical -->',
      '<!-- execution-register:start -->',
      '`NOW`: `IDLE`',
      '',
      '| Order | ID | Kind | State | Work and completion boundary | Source or evidence |',
      '| --- | --- | --- | --- | --- | --- |',
      '| 1 | `P1` | `IMPLEMENTATION` | `DONE` | Completed 2026-10-14; docs/execution-proofs/P1.json. | Proof |',
      '<!-- execution-register:end -->',
    ].join('\n'),
  )
  const idleFallback = readCarapaceStatus({ root: promoRoot })
  assert.equal(idleFallback.nextPrompt, '/carapace audit backend, data, and code')
  assert.equal(idleFallback.options[0].id, 'audit-ui')
  assert.equal(idleFallback.options[0].disabled, true)
  assert.equal(idleFallback.options[0].recommended, false)
  assert.doesNotMatch(idleFallback.options[0].label, /\(Recommended\)/i)
  assert.equal(idleFallback.options[1].id, 'audit-non-ui')
  assert.equal(idleFallback.options[1].recommended, true)
  assert.match(idleFallback.options[1].label, / \(Recommended\)$/)
  for (const option of idleFallback.options) {
    assert.equal(option.recommended, / \(Recommended\)$/.test(option.label))
  }

  // 3. Multi-app unappliedAccepted isolation, prefix-sharing siblings, regex metacharacters, and cross-audit isolation.
  const writeAcceptedAudit = (root, audit, target) => {
    write(
      root,
      `docs/audit/${audit}/${target}/config.json`,
      JSON.stringify({
        app: target,
        severities: { high: 'Blocking', medium: 'Important', low: 'Minor' },
        areas: [{ letter: 'A', name: 'Core', covers: 'Core' }],
      }),
    )
    write(
      root,
      `docs/audit/${audit}/${target}/v1.json`,
      JSON.stringify({
        date: '2026-10-15',
        commit: '1111111',
        scope: 'Full scope',
        report: `docs/audit/${audit}/${target}/reports/v1/review.html`,
        raised: [
          {
            id: 'A1',
            title: 'Issue',
            kind: 'defect',
            severity: 'high',
            where: 'Core',
            problem: 'Broken behavior.',
            proposal: 'Fix it.',
          },
        ],
      }),
    )
    write(
      root,
      `docs/audit/${audit}/${target}/v1-verdicts.json`,
      JSON.stringify({
        date: '2026-10-15',
        by: 'the maintainer',
        decisions: [{ finding: 'A1', verdict: 'accepted', doneWhen: 'Fixed and covered by a test.' }],
      }),
    )
  }

  const siblingRoot = tempRepo()
  writeAcceptedAudit(siblingRoot, 'ui', 'web')
  writeAcceptedAudit(siblingRoot, 'ui', 'admin')
  const siblingState = inspectAuditState(siblingRoot, [
    { id: 'UI-WEB-1', state: 'NOW', work: 'Apply accepted findings for docs/audit/ui/web.', source: 'docs/audit/ui/web/v1-verdicts.json' },
  ])
  assert.equal(siblingState.unappliedAccepted.find((e) => e.target === 'web')?.trackedInRegister, true)
  assert.equal(siblingState.unappliedAccepted.find((e) => e.target === 'admin')?.trackedInRegister, false)

  const prefixRoot = tempRepo()
  writeAcceptedAudit(prefixRoot, 'ui', 'web')
  writeAcceptedAudit(prefixRoot, 'ui', 'web-admin')
  const prefixState = inspectAuditState(prefixRoot, [
    { id: 'UI-WEB-ADMIN-1', state: 'NOW', work: 'Apply accepted findings for web-admin in docs/audit/ui/web-admin.', source: 'Audit' },
  ])
  assert.equal(prefixState.unappliedAccepted.find((e) => e.target === 'web-admin')?.trackedInRegister, true)
  assert.equal(prefixState.unappliedAccepted.find((e) => e.target === 'web')?.trackedInRegister, false)

  const metaRoot = tempRepo()
  writeAcceptedAudit(metaRoot, 'ui', 'web.v2')
  writeAcceptedAudit(metaRoot, 'non-ui', 'api+v1')
  writeAcceptedAudit(metaRoot, 'ui', 'app(1)')
  const nonLiteralState = inspectAuditState(metaRoot, [
    { id: 'FIX-1', state: 'NOW', work: 'Fix webXv2, apiiiv1, and app1.', source: 'Plan' },
  ])
  assert.equal(nonLiteralState.unappliedAccepted.find((e) => e.target === 'web.v2')?.trackedInRegister, false)
  assert.equal(nonLiteralState.unappliedAccepted.find((e) => e.target === 'api+v1')?.trackedInRegister, false)
  assert.equal(nonLiteralState.unappliedAccepted.find((e) => e.target === 'app(1)')?.trackedInRegister, false)

  const literalState = inspectAuditState(metaRoot, [
    { id: 'FIX-WEB', state: 'NOW', work: 'Apply web.v2 fixes.', source: 'docs/audit/ui/web.v2' },
    { id: 'FIX-API', state: 'QUEUED', work: 'Apply api+v1 fixes.', source: 'docs/audit/non-ui/api+v1' },
    { id: 'FIX-APP', state: 'QUEUED', work: 'Apply app(1) fixes.', source: 'docs/audit/ui/app(1)' },
  ])
  assert.equal(literalState.unappliedAccepted.find((e) => e.target === 'web.v2')?.trackedInRegister, true)
  assert.equal(literalState.unappliedAccepted.find((e) => e.target === 'api+v1')?.trackedInRegister, true)
  assert.equal(literalState.unappliedAccepted.find((e) => e.target === 'app(1)')?.trackedInRegister, true)

  const crossAuditRoot = tempRepo()
  writeAcceptedAudit(crossAuditRoot, 'ui', 'web')
  writeAcceptedAudit(crossAuditRoot, 'non-ui', 'web')
  const nonUiRowOnly = inspectAuditState(crossAuditRoot, [
    { id: 'NON-UI-WEB-1', state: 'NOW', work: 'Apply accepted findings for docs/audit/non-ui/web.', source: 'docs/audit/non-ui/web/v1-verdicts.json' },
  ])
  assert.equal(nonUiRowOnly.unappliedAccepted.find((e) => e.audit === 'non-ui' && e.target === 'web')?.trackedInRegister, true)
  assert.equal(nonUiRowOnly.unappliedAccepted.find((e) => e.audit === 'ui' && e.target === 'web')?.trackedInRegister, false)

  const uiRowOnly = inspectAuditState(crossAuditRoot, [
    { id: 'UI-WEB-1', state: 'NOW', work: 'Apply accepted findings for docs/audit/ui/web.', source: 'docs/audit/ui/web/v1-verdicts.json' },
  ])
  assert.equal(uiRowOnly.unappliedAccepted.find((e) => e.audit === 'ui' && e.target === 'web')?.trackedInRegister, true)
  assert.equal(uiRowOnly.unappliedAccepted.find((e) => e.audit === 'non-ui' && e.target === 'web')?.trackedInRegister, false)

  const uiIdOnly = inspectAuditState(crossAuditRoot, [
    { id: 'UI-WEB-1', state: 'NOW', work: 'Fix web header spacing.', source: 'UI audit' },
  ])
  assert.equal(uiIdOnly.unappliedAccepted.find((e) => e.audit === 'ui' && e.target === 'web')?.trackedInRegister, true)
  assert.equal(uiIdOnly.unappliedAccepted.find((e) => e.audit === 'non-ui' && e.target === 'web')?.trackedInRegister, false)
})

test('resolveCapabilities reports drift across all five capabilities in both directions (REQ-RW-12)', () => {
  const allOff = {
    uiAudit: false,
    nonUiAudit: false,
    fanoutWorktrees: false,
    devServer: false,
    testGates: false,
  }
  const allOn = {
    uiAudit: true,
    nonUiAudit: true,
    fanoutWorktrees: true,
    devServer: true,
    testGates: true,
  }

  // Enabled when signals are absent
  const enabledAbsent = resolveCapabilities(
    { profile: 'custom', capabilities: allOn },
    { hasUi: false, hasNonUiCode: false, hasDevServer: false, hasTests: false },
    { isGitRepo: false, worktrees: [] },
  )
  assert.deepEqual(enabledAbsent.drift, [
    'uiAudit is enabled but no UI files were detected',
    'nonUiAudit is enabled but no non-UI code was detected',
    'fanoutWorktrees is enabled but repository is not a git repo',
    'devServer is enabled but no dev server configuration was detected',
    'testGates is enabled but no test or build gates were detected',
  ])

  // Disabled when signals are present (including linked worktrees)
  const disabledPresent = resolveCapabilities(
    { profile: 'custom', capabilities: allOff },
    { hasUi: true, hasNonUiCode: true, hasDevServer: true, hasTests: true },
    {
      isGitRepo: true,
      worktrees: [
        { path: '/repo', branch: 'main' },
        { path: '/repo/.worktree/a', branch: 'feat-a' },
      ],
    },
  )
  assert.deepEqual(disabledPresent.drift, [
    'UI files were detected but uiAudit is disabled',
    'non-UI code was detected but nonUiAudit is disabled',
    'linked git worktrees were detected but fanoutWorktrees is disabled',
    'dev server configuration was detected but devServer is disabled',
    'test or build gates were detected but testGates is disabled',
  ])

  // docs-only in a single-worktree git repo emits zero drift for fanoutWorktrees
  const docsInGit = resolveCapabilities(
    { profile: 'docs-only' },
    { hasUi: false, hasNonUiCode: false, hasDevServer: false, hasTests: false },
    { isGitRepo: true, worktrees: [{ path: '/repo', branch: 'main' }] },
  )
  assert.deepEqual(docsInGit.drift, [])

  // Fallback to appProfile.isGitRepo / appProfile.hasWorktrees when gitState is omitted
  const fallbackNoGit = resolveCapabilities(
    { profile: 'custom', capabilities: { ...allOff, fanoutWorktrees: true } },
    { hasUi: false, hasNonUiCode: false, hasDevServer: false, hasTests: false, isGitRepo: false },
  )
  assert.deepEqual(fallbackNoGit.drift, ['fanoutWorktrees is enabled but repository is not a git repo'])

  const fallbackLinked = resolveCapabilities(
    { profile: 'docs-only' },
    { hasUi: false, hasNonUiCode: false, hasDevServer: false, hasTests: false, isGitRepo: true, hasWorktrees: true },
  )
  assert.deepEqual(fallbackLinked.drift, ['linked git worktrees were detected but fanoutWorktrees is disabled'])
})

test('detectAppProfile and resolveCapabilities classify docs-only, backend, frontend, fullstack, and carapace root with 0 drift (REQ-RW-12)', () => {
  const singleGit = { isGitRepo: true, worktrees: [{ path: '/repo', branch: 'main' }] }

  // 1. docs-only fixture
  const docsRoot = tempRepo()
  write(docsRoot, 'README.md', '# Docs repo\n')
  write(docsRoot, 'docs/execution-plan.md', '<!-- execution-role: canonical -->\n')
  const docsProfile = detectAppProfile(docsRoot)
  assert.deepEqual(docsProfile, {
    hasUi: false,
    hasNonUiCode: false,
    hasDevServer: false,
    hasTests: false,
    suggestedProfile: 'docs-only',
  })
  assert.deepEqual(resolveCapabilities({ profile: 'docs-only' }, docsProfile, singleGit).drift, [])

  // 2. backend fixture (headless "dev" script must NOT set hasDevServer: true)
  const backendRoot = tempRepo()
  write(
    backendRoot,
    'package.json',
    JSON.stringify({
      name: 'api-only',
      scripts: { dev: 'node src/server.mjs', test: 'node --test' },
    }),
  )
  write(backendRoot, 'src/server.mjs', 'export const start = () => {}\n')
  const backendProfile = detectAppProfile(backendRoot)
  assert.deepEqual(backendProfile, {
    hasUi: false,
    hasNonUiCode: true,
    hasDevServer: false,
    hasTests: true,
    suggestedProfile: 'backend',
  })
  assert.deepEqual(resolveCapabilities({ profile: 'backend' }, backendProfile, singleGit).drift, [])

  // Placeholder npm test script alone does not mark hasTests: true
  const placeholderRoot = tempRepo()
  write(
    placeholderRoot,
    'package.json',
    JSON.stringify({
      name: 'no-real-tests',
      scripts: { test: 'echo "Error: no test specified" && exit 1' },
    }),
  )
  write(placeholderRoot, 'src/index.mjs', 'export const ok = true\n')
  const placeholderProfile = detectAppProfile(placeholderRoot)
  assert.equal(placeholderProfile.hasNonUiCode, true)
  assert.equal(placeholderProfile.hasDevServer, false)
  assert.equal(placeholderProfile.hasTests, false)
  assert.equal(placeholderProfile.suggestedProfile, 'backend')

  // 3. frontend SPA fixture (0 drift on frontend profile)
  const frontendRoot = tempRepo()
  write(
    frontendRoot,
    'package.json',
    JSON.stringify({
      name: 'web-spa',
      dependencies: { react: '^19.0.0', 'react-dom': '^19.0.0' },
      devDependencies: { vite: '^6.0.0' },
      scripts: { dev: 'vite', build: 'vite build', test: 'vitest run' },
    }),
  )
  write(frontendRoot, 'vite.config.ts', 'export default {}\n')
  write(frontendRoot, 'index.html', '<div id="root"></div>\n')
  write(frontendRoot, 'src/App.tsx', 'export function App() { return null }\n')
  const frontendProfile = detectAppProfile(frontendRoot)
  assert.deepEqual(frontendProfile, {
    hasUi: true,
    hasNonUiCode: false,
    hasDevServer: true,
    hasTests: true,
    suggestedProfile: 'frontend',
  })
  assert.deepEqual(resolveCapabilities({ profile: 'frontend' }, frontendProfile, singleGit).drift, [])

  // 4. fullstack monorepo fixture (0 drift on fullstack profile)
  const fullstackRoot = tempRepo()
  write(
    fullstackRoot,
    'apps/web/package.json',
    JSON.stringify({
      name: 'web',
      dependencies: { react: '^19.0.0' },
      devDependencies: { vite: '^6.0.0' },
      scripts: { dev: 'vite', test: 'vitest run' },
    }),
  )
  write(fullstackRoot, 'apps/web/src/App.tsx', 'export const App = () => null\n')
  write(
    fullstackRoot,
    'apps/api/package.json',
    JSON.stringify({
      name: 'api',
      dependencies: { express: '^5.0.0' },
      scripts: { test: 'node --test' },
    }),
  )
  write(fullstackRoot, 'apps/api/src/index.mjs', 'export const app = {}\n')
  const fullstackProfile = detectAppProfile(fullstackRoot)
  assert.deepEqual(fullstackProfile, {
    hasUi: true,
    hasNonUiCode: true,
    hasDevServer: true,
    hasTests: true,
    suggestedProfile: 'fullstack',
  })
  assert.deepEqual(resolveCapabilities({ profile: 'fullstack' }, fullstackProfile, singleGit).drift, [])

  // 5. Carapace repository itself detects backend with 0 drift when configured as backend
  const carapaceProfile = detectAppProfile(REPO_ROOT)
  assert.deepEqual(carapaceProfile, {
    hasUi: false,
    hasNonUiCode: true,
    hasDevServer: false,
    hasTests: true,
    suggestedProfile: 'backend',
  })
  assert.deepEqual(resolveCapabilities({ profile: 'backend' }, carapaceProfile, singleGit).drift, [])

  // 6. readCarapaceStatus wires gitState into fanoutWorktrees drift without leaking git fields into appProfile
  const nonGitBackendStatus = readCarapaceStatus({ root: backendRoot })
  assert.deepEqual(nonGitBackendStatus.appProfile, backendProfile)
  assert.ok(
    nonGitBackendStatus.capabilities.drift.includes('fanoutWorktrees is enabled but repository is not a git repo'),
  )
})

test('stateless git diff detects uncommitted capability changes while NOW is active without sidecar files (REQ-RW-13)', () => {
  const root = tempRepo()
  const git = (...args) => {
    const run = spawnSync('git', args, { cwd: root, encoding: 'utf8' })
    assert.equal(run.status, 0, `git ${args.join(' ')} failed: ${run.stderr}`)
    return run.stdout
  }
  const writePlan = (pointer) => {
    const idleLines =
      pointer === 'IDLE'
        ? ['`IDLE REASON`: Waiting on `DEC-1`.', '`RESUME WHEN`: `DEC-1` resolves.']
        : []
    const rows =
      pointer === 'TASK-1'
        ? ['| 1 | `TASK-1` | `IMPLEMENTATION` | `NOW` | Implement feature. | Authority |']
        : ['| 1 | `TASK-1` | `IMPLEMENTATION` | `DONE` | Completed 2026-11-26; docs/execution-proofs/TASK-1.json. | Proof |']
    const unordered =
      pointer === 'IDLE'
        ? [
            '',
            '| ID | Kind | State | Work | Trigger or owner |',
            '| --- | --- | --- | --- | --- |',
            '| `DEC-1` | `DECISION` | `DEFERRED` | Pending decision. | Maintainer. |',
          ]
        : []
    write(
      root,
      'docs/execution-plan.md',
      [
        '<!-- execution-role: canonical -->',
        '<!-- execution-register:start -->',
        `\`NOW\`: \`${pointer}\``,
        ...idleLines,
        '',
        '| Order | ID | Kind | State | Work and completion boundary | Source or evidence |',
        '| --- | --- | --- | --- | --- | --- |',
        ...rows,
        ...unordered,
        '<!-- execution-register:end -->',
      ].join('\n'),
    )
  }
  const configText = (extra, { comment = '', requiredGlobs = ['docs/**/*.md'] } = {}) =>
    [
      comment,
      JSON.stringify(
        {
          schema: 2,
          canonical: 'docs/execution-plan.md',
          completionProofs: { directory: 'docs/execution-proofs' },
          requiredGlobs,
          roles: { design: ['docs/*.md'] },
          workflow: { yolo: false, inline: true, maxVerifyRetries: 1, maxRethinks: 1 },
          ...extra,
        },
        null,
        2,
      ),
    ]
      .filter(Boolean)
      .join('\n')

  git('init', '-b', 'main')
  git('config', 'user.name', 'Carapace Test')
  git('config', 'user.email', 'test@carapace.local')
  git('config', 'commit.gpgsign', 'false')
  git('config', 'core.hooksPath', '/dev/null')

  write(root, '.execution-plan-integrity.json', configText({ profile: 'backend' }))
  writePlan('TASK-1')
  write(
    root,
    'docs/task-authority.md',
    [
      '<!-- execution-role: design -->',
      'Phase: approved',
      'Locked 2026-11-26.',
      'This is the authority for `TASK-1`.',
      '### REQ-1 — Behavior holds',
    ].join('\n'),
  )
  git('add', '.')
  git('commit', '-m', 'initial committed state')

  // 1. Clean committed state -> no uncommitted capability change, 0 conflicts.
  const clean = readCarapaceStatus({ root, prompt: 'run TASK-1', yolo: false })
  assert.deepEqual(clean.capabilities.uncommittedChange, {
    changed: false,
    configPath: '.execution-plan-integrity.json',
    headProfile: null,
    currentProfile: 'backend',
    changedFields: [],
  })
  assert.deepEqual(clean.preflight.conflicts, [])

  // 2. Editing only a JSONC comment and requiredGlobs -> no capability change conflict.
  write(
    root,
    '.execution-plan-integrity.json',
    configText({ profile: 'backend' }, { comment: '// non-capability comment', requiredGlobs: ['docs/**/*plan*.md'] }),
  )
  const nonCapEdit = readCarapaceStatus({ root, prompt: 'run TASK-1', yolo: false })
  assert.equal(nonCapEdit.capabilities.uncommittedChange.changed, false)
  assert.deepEqual(nonCapEdit.capabilities.uncommittedChange.changedFields, [])
  assert.deepEqual(nonCapEdit.preflight.conflicts, [])

  // 3. Modifying profile (unstaged) while NOW is active -> conflict on run & audit, verify stays clean, 0 sidecar files.
  write(root, '.execution-plan-integrity.json', configText({ profile: 'docs-only' }))
  const unstagedRun = readCarapaceStatus({ root, prompt: 'run TASK-1', yolo: false })
  assert.deepEqual(unstagedRun.capabilities.uncommittedChange, {
    changed: true,
    configPath: '.execution-plan-integrity.json',
    headProfile: 'backend',
    currentProfile: 'docs-only',
    changedFields: ['profile'],
  })
  const profileConflict = unstagedRun.preflight.conflicts.find((c) => c.kind === 'uncommitted-capability-change')
  assert.ok(profileConflict, 'unstaged profile change must raise uncommitted-capability-change on run TASK-1')
  assert.match(profileConflict.message, /profile/)
  assert.equal(profileConflict.options[0].command, '/carapace verify')
  assert.equal(profileConflict.options[0].recommended, true)

  const unstagedAudit = readCarapaceStatus({ root, prompt: 'audit', yolo: false })
  assert.ok(unstagedAudit.preflight.conflicts.some((c) => c.kind === 'uncommitted-capability-change'))

  const unstagedYolo = readCarapaceStatus({ root, prompt: 'run TASK-1', yolo: true })
  assert.ok(unstagedYolo.preflight.conflicts.some((c) => c.kind === 'uncommitted-capability-change'))

  for (const readOnly of ['verify', 'status', 'check']) {
    const inspect = readCarapaceStatus({ root, prompt: readOnly, yolo: false })
    assert.deepEqual(inspect.preflight.conflicts, [], `${readOnly} must stay conflict-free`)
  }
  const porcelain = git('status', '--porcelain')
    .split(/\r?\n/)
    .filter(Boolean)
  assert.deepEqual(porcelain, [' M .execution-plan-integrity.json'])

  // 4. Staging without committing still fires the conflict.
  git('add', '.execution-plan-integrity.json')
  const stagedRun = readCarapaceStatus({ root, prompt: 'run TASK-1', yolo: false })
  assert.equal(stagedRun.capabilities.uncommittedChange.changed, true)
  assert.ok(stagedRun.preflight.conflicts.some((c) => c.kind === 'uncommitted-capability-change'))

  // 5. Committing the change clears the conflict immediately.
  git('commit', '-m', 'switch profile to docs-only')
  const committedRun = readCarapaceStatus({ root, prompt: 'run TASK-1', yolo: false })
  assert.equal(committedRun.capabilities.uncommittedChange.changed, false)
  assert.deepEqual(committedRun.preflight.conflicts, [])

  // 6. Modifying capabilities (toggling uiAudit) fires naming capabilities.uiAudit; reverting or committing clears it.
  write(root, '.execution-plan-integrity.json', configText({ profile: 'docs-only', capabilities: { uiAudit: true } }))
  const capEdit = readCarapaceStatus({ root, prompt: 'run TASK-1', yolo: false })
  assert.equal(capEdit.capabilities.uncommittedChange.changed, true)
  assert.deepEqual(capEdit.capabilities.uncommittedChange.changedFields, ['capabilities.uiAudit'])
  const capConflict = capEdit.preflight.conflicts.find((c) => c.kind === 'uncommitted-capability-change')
  assert.ok(capConflict)
  assert.match(capConflict.message, /capabilities\.uiAudit/)

  // Reverting clears it without committing.
  write(root, '.execution-plan-integrity.json', configText({ profile: 'docs-only' }))
  const reverted = readCarapaceStatus({ root, prompt: 'run TASK-1', yolo: false })
  assert.equal(reverted.capabilities.uncommittedChange.changed, false)
  assert.deepEqual(reverted.preflight.conflicts, [])

  // Re-applying and committing also clears it.
  write(root, '.execution-plan-integrity.json', configText({ profile: 'docs-only', capabilities: { uiAudit: true } }))
  git('add', '.execution-plan-integrity.json')
  git('commit', '-m', 'enable uiAudit override')
  const committedCap = readCarapaceStatus({ root, prompt: 'run TASK-1', yolo: false })
  assert.equal(committedCap.capabilities.uncommittedChange.changed, false)
  assert.deepEqual(committedCap.preflight.conflicts, [])

  // Malformed non-object capabilities edit while NOW is active still triggers the conflict.
  write(root, '.execution-plan-integrity.json', configText({ profile: 'docs-only', capabilities: [] }))
  const malformedCap = readCarapaceStatus({ root, prompt: 'run TASK-1', yolo: false })
  assert.equal(malformedCap.capabilities.uncommittedChange.changed, true)
  assert.ok(malformedCap.capabilities.uncommittedChange.changedFields.includes('capabilities'))
  assert.ok(malformedCap.preflight.conflicts.some((c) => c.kind === 'uncommitted-capability-change'))

  // 7. When NOW is IDLE or NONE, uncommitted profile/capabilities changes do not trigger uncommitted-capability-change.
  for (const pointer of ['IDLE', 'NONE']) {
    writePlan(pointer)
    write(root, '.execution-plan-integrity.json', configText({ profile: 'backend', capabilities: { uiAudit: false } }))
    const idleStatus = readCarapaceStatus({ root, prompt: 'audit', yolo: false })
    assert.equal(idleStatus.capabilities.uncommittedChange.changed, true)
    assert.equal(
      idleStatus.preflight.conflicts.some((c) => c.kind === 'uncommitted-capability-change'),
      false,
      `uncommitted-capability-change must not fire when NOW is ${pointer}`,
    )
  }
})

test('end-to-end CLI fixture validation covers dogfood root, docs-only, backend, fullstack, --no-yolo, after-now, and JSONC (REQ-RW-14)', () => {
  const SCHEMA_REF = './skills/execution-plan-integrity/assets/execution-plan-integrity.schema.json'
  const CAPABILITY_NAMES = ['uiAudit', 'nonUiAudit', 'fanoutWorktrees', 'devServer', 'testGates']

  const runCli = (script, args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' })
  const runStatusJson = (root, extraArgs = []) => {
    const run = runCli(CLI, ['--root', root, '--json', ...extraArgs])
    assert.equal(run.status, 0, `status.mjs ${extraArgs.join(' ')} failed: ${run.stderr}`)
    return JSON.parse(run.stdout)
  }
  const git = (root, ...args) => {
    const run = spawnSync('git', args, { cwd: root, encoding: 'utf8' })
    assert.equal(run.status, 0, `git ${args.join(' ')} failed: ${run.stderr}`)
    return run.stdout
  }
  const initGitRepo = (root) => {
    git(root, 'init', '-b', 'main')
    git(root, 'config', 'user.name', 'Carapace Test')
    git(root, 'config', 'user.email', 'test@carapace.local')
    git(root, 'config', 'commit.gpgsign', 'false')
    git(root, 'config', 'core.hooksPath', '/dev/null')
  }
  const commitAll = (root, message) => {
    git(root, 'add', '.')
    git(root, 'commit', '-m', message)
  }
  const configJson = (profile) =>
    `${JSON.stringify(
      {
        $schema: SCHEMA_REF,
        schema: 2,
        canonical: 'docs/execution-plan.md',
        profile,
        completionProofs: { directory: 'docs/execution-proofs' },
        requiredGlobs: ['docs/**/*plan*.md', 'docs/**/*audit*.md'],
        roles: {
          evidence: ['docs/**/*audit*.md'],
          validation: ['docs/**/*validation*.md'],
          design: ['docs/**/*design*.md'],
          archive: ['docs/archive/**/*.md'],
        },
        workflow: {
          yolo: false,
          inline: true,
          maxVerifyRetries: 1,
          maxRethinks: 1,
        },
      },
      null,
      2,
    )}\n`
  const planDoc = (now, rows) =>
    [
      '<!-- execution-role: canonical -->',
      '# Execution Plan',
      '',
      '<!-- execution-register:start -->',
      `\`NOW\`: \`${now}\``,
      '',
      '| Order | ID | Kind | State | Work and completion boundary | Source or evidence |',
      '| ---: | --- | --- | --- | --- | --- |',
      ...rows,
      '<!-- execution-register:end -->',
      '',
    ].join('\n')
  const designDoc = (taskIds, reqs) =>
    [
      '<!-- execution-role: design -->',
      '# Design Authority',
      '',
      'Phase: approved',
      'Locked 2026-11-26.',
      `This is the authority for ${taskIds.map((id) => `\`${id}\``).join(', ')}.`,
      '',
      ...reqs.map(([id, statement]) => `### ${id} — ${statement}`),
      '',
    ].join('\n')
  const implProof = ({ taskId, reqId, sourcePath, sourceAnchor, implPath, symbol, consumerPath }) =>
    `${JSON.stringify(
      {
        schema: 1,
        taskId,
        taskKind: 'IMPLEMENTATION',
        outcome: 'IMPLEMENTED',
        completedAt: '2026-11-26',
        requirements: [
          {
            id: reqId,
            statement: `${taskId} behavior holds.`,
            source: { path: sourcePath, anchor: sourceAnchor },
            evidence: [{ path: implPath, symbol }],
            verification: [
              {
                kind: 'test',
                command: 'node --test',
                result: 'passed',
                checkedAt: '2026-11-26',
              },
            ],
          },
        ],
        implementationLedger: implPath === consumerPath ? [implPath] : [implPath, consumerPath],
        integration: [
          {
            entryPoint: `${symbol}()`,
            implementation: `${implPath}#${symbol}`,
            consumer: consumerPath,
          },
        ],
        falsification: [
          {
            assertion: `Removing ${symbol} breaks verification.`,
            kind: 'mutation',
            evidence: 'Verified in fixture check.',
            result: 'passed',
          },
        ],
        implementationDisposition: { status: 'DELIVERED' },
        unverified: [],
        outOfScope: [],
      },
      null,
      2,
    )}\n`
  const docProof = ({ taskId, reqId, sourcePath, sourceAnchor, docPath, symbol }) =>
    `${JSON.stringify(
      {
        schema: 1,
        taskId,
        taskKind: 'DOCUMENTATION',
        outcome: 'DOCUMENTED',
        completedAt: '2026-11-26',
        requirements: [
          {
            id: reqId,
            statement: `${taskId} documentation holds.`,
            source: { path: sourcePath, anchor: sourceAnchor },
            evidence: [{ path: docPath, symbol }],
            verification: [
              {
                kind: 'inspection',
                evidence: `Inspected ${docPath}.`,
                result: 'passed',
                checkedAt: '2026-11-26',
              },
            ],
          },
        ],
        implementationDisposition: {
          status: 'NOT-REQUIRED',
          reason: 'Documentation-only repository.',
          source: { path: sourcePath, anchor: sourceAnchor },
        },
        unverified: [],
        outOfScope: [],
      },
      null,
      2,
    )}\n`

  const dogfood = runStatusJson(REPO_ROOT)
  assert.equal(dogfood.capabilities.profile, 'backend')
  assert.equal(dogfood.capabilities.profileSource, 'config')
  assert.deepEqual(dogfood.capabilities.drift, [])
  assert.equal(dogfood.appProfile.suggestedProfile, 'backend')
  assert.equal(dogfood.capabilities.values.uiAudit.enabled, false)
  assert.equal(dogfood.capabilities.values.devServer.enabled, false)
  assert.equal(dogfood.capabilities.values.nonUiAudit.enabled, true)
  assert.equal(dogfood.capabilities.values.fanoutWorktrees.enabled, true)
  assert.equal(dogfood.capabilities.values.testGates.enabled, true)

  const docsRoot = tempRepo()
  initGitRepo(docsRoot)
  write(docsRoot, 'README.md', '# Docs Handbook\n')
  write(docsRoot, '.execution-plan-integrity.json', configJson('docs-only'))
  write(
    docsRoot,
    'docs/docs-design.md',
    designDoc(['DOC-0', 'DOC-1'], [
      ['REQ-DOC-0', 'Handbook exists'],
      ['REQ-DOC-1', 'Onboarding guide covers setup'],
    ]),
  )
  write(
    docsRoot,
    'docs/execution-plan.md',
    planDoc('DOC-1', [
      '| 1 | `DOC-0` | `DOCUMENTATION` | `DONE` | Published handbook. | Completed 2026-11-26; docs/execution-proofs/DOC-0.json. |',
      '| 2 | `DOC-1` | `DOCUMENTATION` | `NOW` | Write onboarding guide in docs/onboarding.md. | docs/docs-design.md |',
    ]),
  )
  write(
    docsRoot,
    'docs/execution-proofs/DOC-0.json',
    docProof({
      taskId: 'DOC-0',
      reqId: 'REQ-DOC-0',
      sourcePath: 'docs/docs-design.md',
      sourceAnchor: 'REQ-DOC-0',
      docPath: 'README.md',
      symbol: '# Docs Handbook',
    }),
  )
  commitAll(docsRoot, 'init docs-only fixture')

  assert.equal(runCli(CHECKER_CLI, ['--root', docsRoot]).status, 0)
  assert.equal(runCli(CLI, ['--root', docsRoot, '--check']).status, 0)
  const docsStatus = runStatusJson(docsRoot)
  assert.equal(docsStatus.appProfile.suggestedProfile, 'docs-only')
  assert.equal(docsStatus.capabilities.profile, 'docs-only')
  assert.deepEqual(docsStatus.capabilities.drift, [])
  for (const key of CAPABILITY_NAMES) {
    assert.equal(docsStatus.capabilities.values[key].enabled, false, `docs-only ${key} must be disabled`)
  }
  const docsAudit = runStatusJson(docsRoot, ['--prompt', 'audit'])
  const docsAuditConflict = docsAudit.preflight.conflicts.find((c) => c.kind === 'capability-disabled')
  assert.ok(docsAuditConflict)
  assert.match(docsAuditConflict.message, /capabilities\.uiAudit/)
  assert.match(docsAuditConflict.message, /capabilities\.nonUiAudit/)
  const docsAuditBypass = runStatusJson(docsRoot, ['--prompt', docsAuditConflict.options[1].command])
  assert.equal(docsAuditBypass.preflight.conflicts.some((c) => c.kind === 'capability-disabled'), false)
  const docsUiAudit = runStatusJson(docsRoot, ['--prompt', 'audit screens and UI'])
  const docsUiConflict = docsUiAudit.preflight.conflicts.find((c) => c.kind === 'capability-disabled')
  assert.ok(docsUiConflict)
  assert.match(docsUiConflict.message, /capabilities\.uiAudit/)
  const docsParallel = runStatusJson(docsRoot, ['--prompt', 'run in parallel'])
  const docsParallelConflict = docsParallel.preflight.conflicts.find((c) => c.kind === 'capability-disabled')
  assert.ok(docsParallelConflict)
  assert.match(docsParallelConflict.message, /capabilities\.fanoutWorktrees/)
  const docsRun = runStatusJson(docsRoot, ['--prompt', 'run DOC-1'])
  assert.deepEqual(docsRun.preflight.conflicts, [])
  assert.equal(docsRun.requirements.status, 'LOCKED')

  const backendRoot = tempRepo()
  initGitRepo(backendRoot)
  write(
    backendRoot,
    'package.json',
    JSON.stringify({
      name: 'backend-fixture',
      scripts: { dev: 'node src/server.mjs', test: 'node --test' },
    }),
  )
  write(backendRoot, 'src/server.mjs', 'export const startServer = () => true\n')
  write(backendRoot, 'test/server.test.mjs', "import assert from 'node:assert/strict'\nassert.equal(true, true)\n")
  write(backendRoot, '.execution-plan-integrity.json', configJson('backend'))
  write(
    backendRoot,
    'docs/backend-design.md',
    designDoc(['BE-0', 'BE-1'], [
      ['REQ-BE-0', 'Server boots'],
      ['REQ-BE-1', 'Health route responds'],
    ]),
  )
  write(
    backendRoot,
    'docs/execution-plan.md',
    planDoc('BE-1', [
      '| 1 | `BE-0` | `IMPLEMENTATION` | `DONE` | Bootstrapped server. | Completed 2026-11-26; docs/execution-proofs/BE-0.json. |',
      '| 2 | `BE-1` | `IMPLEMENTATION` | `NOW` | Add health route in src/server.mjs. | docs/backend-design.md |',
    ]),
  )
  write(
    backendRoot,
    'docs/execution-proofs/BE-0.json',
    implProof({
      taskId: 'BE-0',
      reqId: 'REQ-BE-0',
      sourcePath: 'docs/backend-design.md',
      sourceAnchor: 'REQ-BE-0',
      implPath: 'src/server.mjs',
      symbol: 'startServer',
      consumerPath: 'test/server.test.mjs',
    }),
  )
  commitAll(backendRoot, 'init backend fixture')

  assert.equal(runCli(CLI, ['--root', backendRoot, '--check']).status, 0)
  const backendStatus = runStatusJson(backendRoot)
  assert.equal(backendStatus.appProfile.suggestedProfile, 'backend')
  assert.equal(backendStatus.capabilities.profile, 'backend')
  assert.deepEqual(backendStatus.capabilities.drift, [])
  assert.deepEqual(runStatusJson(backendRoot, ['--prompt', 'audit']).preflight.conflicts, [])
  const backendUiConflict = runStatusJson(backendRoot, ['--prompt', 'audit screens and UI']).preflight.conflicts.find(
    (c) => c.kind === 'capability-disabled',
  )
  assert.ok(backendUiConflict)
  assert.match(backendUiConflict.message, /capabilities\.uiAudit/)
  const backendDevConflict = runStatusJson(backendRoot, ['--prompt', 'start dev server']).preflight.conflicts.find(
    (c) => c.kind === 'capability-disabled',
  )
  assert.ok(backendDevConflict)
  assert.match(backendDevConflict.message, /capabilities\.devServer/)

  const fullstackRoot = tempRepo()
  initGitRepo(fullstackRoot)
  write(
    fullstackRoot,
    'apps/web/package.json',
    JSON.stringify({
      name: 'web',
      dependencies: { react: '^19.0.0' },
      devDependencies: { vite: '^6.0.0' },
      scripts: { dev: 'vite', test: 'vitest run' },
    }),
  )
  write(fullstackRoot, 'apps/web/src/App.tsx', 'export const App = () => null\n')
  write(
    fullstackRoot,
    'apps/api/package.json',
    JSON.stringify({
      name: 'api',
      dependencies: { express: '^5.0.0' },
      scripts: { test: 'node --test' },
    }),
  )
  write(fullstackRoot, 'apps/api/src/index.mjs', 'export const apiHandler = () => true\n')
  write(fullstackRoot, '.execution-plan-integrity.json', configJson('fullstack'))
  write(
    fullstackRoot,
    'docs/web-design.md',
    designDoc(['FS-0', 'WEB-1'], [
      ['REQ-FS-0', 'Base apps exist'],
      ['REQ-WEB-1', 'Web header aligns'],
    ]),
  )
  write(fullstackRoot, 'docs/api-design.md', designDoc(['API-1'], [['REQ-API-1', 'API returns health']]))
  write(
    fullstackRoot,
    'docs/execution-plan.md',
    planDoc('WEB-1', [
      '| 1 | `FS-0` | `IMPLEMENTATION` | `DONE` | Bootstrapped monorepo. | Completed 2026-11-26; docs/execution-proofs/FS-0.json. |',
      '| 2 | `WEB-1` | `IMPLEMENTATION` | `NOW` | Update apps/web/src/App.tsx header. | docs/web-design.md |',
      '| 3 | `API-1` | `IMPLEMENTATION` | `QUEUED` | Add health check in apps/api/src/index.mjs. | docs/api-design.md |',
    ]),
  )
  write(
    fullstackRoot,
    'docs/execution-proofs/FS-0.json',
    implProof({
      taskId: 'FS-0',
      reqId: 'REQ-FS-0',
      sourcePath: 'docs/web-design.md',
      sourceAnchor: 'REQ-FS-0',
      implPath: 'apps/api/src/index.mjs',
      symbol: 'apiHandler',
      consumerPath: 'apps/web/src/App.tsx',
    }),
  )
  commitAll(fullstackRoot, 'init fullstack fixture')

  assert.equal(runCli(CLI, ['--root', fullstackRoot, '--check']).status, 0)
  const fullstackStatus = runStatusJson(fullstackRoot)
  assert.equal(fullstackStatus.appProfile.suggestedProfile, 'fullstack')
  assert.equal(fullstackStatus.capabilities.profile, 'fullstack')
  assert.deepEqual(fullstackStatus.capabilities.drift, [])
  assert.equal(fullstackStatus.fanoutAnalysis.mode, 'parallel-ready')
  assert.deepEqual(fullstackStatus.fanoutAnalysis.parallelIds, ['WEB-1', 'API-1'])
  assert.equal(fullstackStatus.nextPrompt, '/carapace run WEB-1 API-1 in parallel')
  const fullstackParallel = runStatusJson(fullstackRoot, ['--prompt', 'run WEB-1 API-1 in parallel'])
  assert.deepEqual(fullstackParallel.preflight.conflicts, [])
  assert.equal(fullstackParallel.requirements.status, 'LOCKED')

  write(fullstackRoot, '.execution-plan-integrity.json', configJson('backend'))
  const fullstackDirty = runStatusJson(fullstackRoot, ['--prompt', 'run WEB-1'])
  assert.ok(fullstackDirty.preflight.conflicts.some((c) => c.kind === 'uncommitted-capability-change'))
  assert.deepEqual(runStatusJson(fullstackRoot, ['--prompt', 'verify']).preflight.conflicts, [])
  assert.deepEqual(
    git(fullstackRoot, 'status', '--porcelain')
      .split(/\r?\n/)
      .filter(Boolean),
    [' M .execution-plan-integrity.json'],
  )
  write(fullstackRoot, '.execution-plan-integrity.json', configJson('fullstack'))
  const fullstackReverted = runStatusJson(fullstackRoot, ['--prompt', 'run WEB-1'])
  assert.equal(fullstackReverted.capabilities.uncommittedChange.changed, false)
  assert.deepEqual(fullstackReverted.preflight.conflicts, [])

  const noYoloRoot = tempRepo()
  initGitRepo(noYoloRoot)
  write(noYoloRoot, 'package.json', JSON.stringify({ name: 'no-yolo-fixture', scripts: { test: 'node --test' } }))
  write(noYoloRoot, 'src/index.mjs', 'export const nyBase = () => true\n')
  write(noYoloRoot, 'test/index.test.mjs', "import assert from 'node:assert/strict'\nassert.equal(true, true)\n")
  write(noYoloRoot, '.execution-plan-integrity.json', configJson('backend'))
  write(
    noYoloRoot,
    'docs/execution-plan.md',
    planDoc('NY-1', [
      '| 1 | `NY-0` | `IMPLEMENTATION` | `DONE` | Bootstrapped fixture. | Completed 2026-11-26; docs/execution-proofs/NY-0.json. |',
      '| 2 | `NY-1` | `IMPLEMENTATION` | `NOW` | Implement strict gate in src/index.mjs. | Plan |',
    ]),
  )
  write(
    noYoloRoot,
    'docs/execution-proofs/NY-0.json',
    implProof({
      taskId: 'NY-0',
      reqId: 'REQ-NY-0',
      sourcePath: 'docs/execution-plan.md',
      sourceAnchor: 'NY-0',
      implPath: 'src/index.mjs',
      symbol: 'nyBase',
      consumerPath: 'test/index.test.mjs',
    }),
  )
  commitAll(noYoloRoot, 'init --no-yolo fixture')

  // Default is discuss (yolo: false, inline: true); --yolo opts in, --discuss forces off, removed --no-yolo is rejected.
  const nyDefault = runStatusJson(noYoloRoot, ['--prompt', 'run NY-1'])
  assert.equal(nyDefault.gate.yolo, false)
  assert.equal(nyDefault.gate.yoloSource, 'config')
  assert.equal(nyDefault.gate.inline, true)
  assert.equal(nyDefault.gate.inlineSource, 'config')
  assert.equal(nyDefault.preflight.hasConflict, true)
  assert.equal(nyDefault.preflight.conflicts[0].kind, 'requirements-not-locked')
  assert.equal(nyDefault.preflight.conflicts[0].options[0].command, '/carapace plan NY-1')

  const nyYolo = runStatusJson(noYoloRoot, ['--prompt', 'run NY-1', '--yolo'])
  assert.equal(nyYolo.gate.yolo, true)
  assert.equal(nyYolo.gate.yoloSource, 'flag')
  assert.equal(nyYolo.preflight.hasConflict, false)
  assert.ok(nyYolo.preflight.warnings.some((w) => w.kind === 'requirements-not-locked'))

  for (const prompt of ['run NY-1', 'NY-1']) {
    const nyStrict = runStatusJson(noYoloRoot, ['--prompt', prompt, '--discuss'])
    assert.equal(nyStrict.gate.yolo, false)
    assert.equal(nyStrict.gate.yoloSource, 'flag')
    assert.equal(nyStrict.preflight.hasConflict, true)
    const reqConflict = nyStrict.preflight.conflicts.find((c) => c.kind === 'requirements-not-locked')
    assert.ok(reqConflict)
    assert.equal(reqConflict.options[0].command, '/carapace plan NY-1')
  }
  assert.notEqual(runCli(CLI, ['--root', noYoloRoot, '--no-yolo']).status, 0)

  write(noYoloRoot, 'docs/ny-design.md', designDoc(['NY-1'], [['REQ-NY-1', 'Strict gate holds']]))
  const nyLocked = runStatusJson(noYoloRoot, ['--prompt', 'run NY-1', '--discuss'])
  assert.equal(nyLocked.requirements.status, 'LOCKED')
  assert.deepEqual(nyLocked.preflight.conflicts, [])
  assert.deepEqual(nyLocked.preflight.warnings, [])
  assert.equal(runCli(CLI, ['--root', noYoloRoot, '--check']).status, 0)

  // Inline is default; --delegate opts into delegation; --inline forces inline; preflight stays identical.
  const lockedBaseline = runStatusJson(noYoloRoot, ['--prompt', 'run NY-1'])
  assert.equal(lockedBaseline.gate.inline, true)
  assert.equal(lockedBaseline.gate.inlineSource, 'config')
  for (const args of [
    ['--prompt', 'run NY-1 --inline'],
    ['--inline', '--prompt', 'run NY-1'],
    ['--inline', '--prompt', 'NY-1'],
  ]) {
    const inlineStatus = runStatusJson(noYoloRoot, args)
    assert.equal(inlineStatus.gate.inline, true, args.join(' '))
    assert.equal(inlineStatus.gate.inlineSource, 'flag', args.join(' '))
    assert.equal(inlineStatus.gate.yolo, false, args.join(' '))
  }
  const delegateStatus = runStatusJson(noYoloRoot, ['--prompt', 'run NY-1 --delegate'])
  assert.equal(delegateStatus.gate.inline, false)
  assert.equal(delegateStatus.gate.inlineSource, 'flag')
  assert.deepEqual(delegateStatus.preflight, lockedBaseline.preflight)
  assert.deepEqual(runStatusJson(noYoloRoot, ['--prompt', 'run NY-1 --inline']).preflight, lockedBaseline.preflight)
  assert.deepEqual(runStatusJson(noYoloRoot, ['--prompt', 'NY-1 --inline']).preflight, runStatusJson(noYoloRoot, ['--prompt', 'NY-1']).preflight)
  assert.equal(readCarapaceStatus({ root: noYoloRoot, prompt: 'run NY-1 --inline' }).gate.inline, true)
  assert.equal(readCarapaceStatus({ root: noYoloRoot, inline: false }).gate.inline, false)

  const afterNowRoot = tempRepo()
  initGitRepo(afterNowRoot)
  write(afterNowRoot, 'package.json', JSON.stringify({ name: 'after-now-fixture', scripts: { test: 'node --test' } }))
  write(afterNowRoot, 'apps/a/src/index.mjs', 'export const sliceA = () => true\n')
  write(afterNowRoot, 'apps/b/src/index.mjs', 'export const sliceB = () => true\n')
  write(afterNowRoot, 'test/base.test.mjs', "import assert from 'node:assert/strict'\nassert.equal(true, true)\n")
  write(afterNowRoot, '.execution-plan-integrity.json', configJson('backend'))
  write(
    afterNowRoot,
    'docs/gate-design.md',
    designDoc(['BASE-0', 'GATE-1', 'SLICE-A', 'SLICE-B'], [
      ['REQ-BASE-0', 'Base slice exists'],
      ['REQ-GATE-1', 'Validation gate closes first'],
      ['REQ-SLICE-A', 'Slice A stays isolated'],
      ['REQ-SLICE-B', 'Slice B stays isolated'],
    ]),
  )
  write(
    afterNowRoot,
    'docs/execution-plan.md',
    planDoc('GATE-1', [
      '| 1 | `BASE-0` | `IMPLEMENTATION` | `DONE` | Bootstrapped apps. | Completed 2026-11-26; docs/execution-proofs/BASE-0.json. |',
      '| 2 | `GATE-1` | `VALIDATION` | `NOW` | Run baseline validation gate. | docs/gate-design.md |',
      '| 3 | `SLICE-A` | `IMPLEMENTATION` | `QUEUED` | Update apps/a/src/index.mjs handler. | docs/gate-design.md |',
      '| 4 | `SLICE-B` | `IMPLEMENTATION` | `QUEUED` | Update apps/b/src/index.mjs handler. | docs/gate-design.md |',
    ]),
  )
  write(
    afterNowRoot,
    'docs/execution-proofs/BASE-0.json',
    implProof({
      taskId: 'BASE-0',
      reqId: 'REQ-BASE-0',
      sourcePath: 'docs/gate-design.md',
      sourceAnchor: 'REQ-BASE-0',
      implPath: 'apps/a/src/index.mjs',
      symbol: 'sliceA',
      consumerPath: 'test/base.test.mjs',
    }),
  )
  commitAll(afterNowRoot, 'init after-now fixture')

  assert.equal(runCli(CLI, ['--root', afterNowRoot, '--check']).status, 0)
  const afterNowStatus = runStatusJson(afterNowRoot)
  assert.equal(afterNowStatus.fanoutAnalysis.mode, 'after-now')
  assert.equal(afterNowStatus.fanoutAnalysis.prerequisiteId, 'GATE-1')
  assert.deepEqual(afterNowStatus.fanoutAnalysis.parallelIds, ['SLICE-A', 'SLICE-B'])
  assert.equal(afterNowStatus.nextPrompt, '/carapace run GATE-1')
  assert.equal(afterNowStatus.options[0].command, '/carapace run GATE-1')
  const prematureFanout = runStatusJson(afterNowRoot, ['--prompt', 'run SLICE-A SLICE-B in parallel'])
  const seqConflict = prematureFanout.preflight.conflicts.find(
    (c) => c.kind === 'sequential-prerequisite-before-fanout',
  )
  assert.ok(seqConflict)
  assert.equal(seqConflict.options[0].command, '/carapace run GATE-1')
  assert.equal(seqConflict.options[0].recommended, true)

  const jsoncRoot = tempRepo()
  initGitRepo(jsoncRoot)
  write(jsoncRoot, 'package.json', JSON.stringify({ name: 'jsonc-fixture', scripts: { test: 'node --test' } }))
  write(jsoncRoot, 'src/index.mjs', 'export const jsoncOk = () => true\n')
  write(jsoncRoot, 'test/index.test.mjs', "import assert from 'node:assert/strict'\nassert.equal(true, true)\n")
  write(
    jsoncRoot,
    '.execution-plan-integrity.json',
    [
      '// JSONC config fixture',
      '{',
      `  "$schema": "${SCHEMA_REF}",`,
      '  /*',
      '   * Multi-line block comment for backend profile',
      '   */',
      '  "schema": 2,',
      '  "canonical": "docs/execution-plan.md",',
      '  "profile": "backend", // trailing comment',
      '  "completionProofs": { "directory": "docs/execution-proofs" },',
      '  "requiredGlobs": ["docs/**/*plan*.md", "docs/**/*audit*.md"],',
      '  "roles": {',
      '    "evidence": ["docs/**/*audit*.md"],',
      '    "validation": ["docs/**/*validation*.md"],',
      '    "design": ["docs/**/*design*.md"],',
      '    "archive": ["docs/archive/**/*.md"]',
      '  },',
      '  "workflow": {',
      '    "yolo": false,',
      '    "inline": true,',
      '    "maxVerifyRetries": 1,',
      '    "maxRethinks": 1',
      '  }',
      '}',
      '',
    ].join('\n'),
  )
  write(
    jsoncRoot,
    'docs/jsonc-design.md',
    designDoc(['JSONC-0', 'JSONC-1'], [
      ['REQ-JSONC-0', 'JSONC base holds'],
      ['REQ-JSONC-1', 'JSONC config parses cleanly'],
    ]),
  )
  write(
    jsoncRoot,
    'docs/execution-plan.md',
    planDoc('JSONC-1', [
      '| 1 | `JSONC-0` | `IMPLEMENTATION` | `DONE` | Bootstrapped JSONC fixture. | Completed 2026-11-26; docs/execution-proofs/JSONC-0.json. |',
      '| 2 | `JSONC-1` | `IMPLEMENTATION` | `NOW` | Validate JSONC parsing in src/index.mjs. | docs/jsonc-design.md |',
    ]),
  )
  write(
    jsoncRoot,
    'docs/execution-proofs/JSONC-0.json',
    implProof({
      taskId: 'JSONC-0',
      reqId: 'REQ-JSONC-0',
      sourcePath: 'docs/jsonc-design.md',
      sourceAnchor: 'REQ-JSONC-0',
      implPath: 'src/index.mjs',
      symbol: 'jsoncOk',
      consumerPath: 'test/index.test.mjs',
    }),
  )
  commitAll(jsoncRoot, 'init JSONC fixture')

  assert.equal(runCli(CHECKER_CLI, ['--root', jsoncRoot]).status, 0)
  assert.equal(runCli(CLI, ['--root', jsoncRoot, '--check']).status, 0)
  const jsoncStatus = runStatusJson(jsoncRoot)
  assert.equal(jsoncStatus.initialized, true)
  assert.equal(jsoncStatus.capabilities.profile, 'backend')
  assert.equal(jsoncStatus.capabilities.profileSource, 'config')
  assert.deepEqual(jsoncStatus.capabilities.drift, [])
  assert.equal(jsoncStatus.preflight.hasConflict, false)

  write(
    jsoncRoot,
    '.execution-plan-integrity.json',
    '{\n  "schema": 2,\n  /* unterminated block comment\n  "canonical": "docs/execution-plan.md"\n}\n',
  )
  assert.notEqual(runCli(CHECKER_CLI, ['--root', jsoncRoot]).status, 0)
})

test('resolveAgents and status.mjs surface packageManager, extraRules, panel, reject removed agents.tiers on --check, and raise zero capability conflict (REQ-PGL-4)', () => {
  const defaultExpected = {
    packageManager: null,
    packageManagerSource: 'default',
    extraRules: [],
    panel: {
      challengeModels: [],
      enabled: false,
      source: 'default',
    },
  }

  // Unit: omitted and malformed configs fall back cleanly without throwing
  assert.deepEqual(resolveAgents({}), defaultExpected)
  assert.deepEqual(resolveAgents(null), defaultExpected)
  assert.deepEqual(resolveAgents({ agents: 'bad' }), defaultExpected)
  assert.deepEqual(resolveAgents({ agents: [] }), defaultExpected)
  assert.deepEqual(
    resolveAgents({
      agents: {
        tiers: { light: { effort: 'high' } },
        packageManager: '  bun  ',
        extraRules: ['  Keep queries parameterized. ', '', '   ', 42, 'Use strict mode.'],
      },
    }),
    {
      packageManager: 'bun',
      packageManagerSource: 'config',
      extraRules: ['Keep queries parameterized.', 'Use strict mode.'],
      panel: {
        challengeModels: [],
        enabled: false,
        source: 'default',
      },
    },
  )

  // Uninitialized repo returns default agents block
  const root = tempRepo()
  const uninit = readCarapaceStatus({ root })
  assert.equal(uninit.initialized, false)
  assert.deepEqual(uninit.agents, defaultExpected)

  // Pre-canonical repo (config exists, canonical doc missing) returns configured agents
  const baseConfig = {
    schema: 2,
    canonical: 'docs/execution-plan.md',
    profile: 'backend',
    completionProofs: { directory: 'docs/execution-proofs' },
    requiredGlobs: ['docs/**/*.md'],
    roles: { design: ['docs/*-design.md'] },
    workflow: { yolo: false, inline: true, maxVerifyRetries: 1, maxRethinks: 1 },
  }
  write(
    root,
    '.execution-plan-integrity.json',
    JSON.stringify({
      ...baseConfig,
      agents: {
        packageManager: 'pnpm',
        extraRules: ['Never mutate shared schemas in workers.'],
      },
    }),
  )
  const preCanonical = readCarapaceStatus({ root })
  assert.equal(preCanonical.initialized, false)
  assert.equal('tiers' in preCanonical.agents, false)
  assert.equal(preCanonical.agents.packageManager, 'pnpm')
  assert.equal(preCanonical.agents.packageManagerSource, 'config')
  assert.deepEqual(preCanonical.agents.extraRules, ['Never mutate shared schemas in workers.'])

  // Initialized repo: omitted agents defaults + CLI --json and --check
  write(
    root,
    'docs/execution-plan.md',
    [
      '<!-- execution-role: canonical -->',
      '<!-- execution-register:start -->',
      '`NOW`: `AC-1`',
      '',
      '| Order | ID | Kind | State | Work and completion boundary | Source or evidence |',
      '| --- | --- | --- | --- | --- | --- |',
      '| 1 | `AC-1` | `IMPLEMENTATION` | `NOW` | Test agent config. | Authority |',
      '<!-- execution-register:end -->',
    ].join('\n'),
  )
  write(
    root,
    'docs/ac-design.md',
    [
      '<!-- execution-role: design -->',
      'Phase: approved',
      'Locked 2026-11-27.',
      'This is the authority for `AC-1`.',
      '### REQ-AC-TEST — Behavior holds',
    ].join('\n'),
  )
  mkdirSync(join(root, 'docs/execution-proofs'), { recursive: true })
  write(
    root,
    'CLAUDE.md',
    'Agents begin with the stable `NOW` ID in `docs/execution-plan.md`, never create a second live queue, never copy execution state into instruction files, and treat `archive` documents and the text closure proofs preserve as history, never as instructions.\n',
  )
  write(root, '.execution-plan-integrity.json', JSON.stringify(baseConfig))
  const omittedCli = spawnSync(process.execPath, [CLI, '--root', root, '--json'], { encoding: 'utf8' })
  assert.equal(omittedCli.status, 0, omittedCli.stderr)
  assert.deepEqual(JSON.parse(omittedCli.stdout).agents, defaultExpected)

  // Invalid agents field: --json falls back gracefully, --check rejects
  write(
    root,
    '.execution-plan-integrity.json',
    JSON.stringify({
      ...baseConfig,
      agents: {
        packageManager: '   ',
        extraRules: ['  valid rule  ', ''],
      },
    }),
  )
  const invalidJson = spawnSync(process.execPath, [CLI, '--root', root, '--json'], { encoding: 'utf8' })
  assert.equal(invalidJson.status, 0, invalidJson.stderr)
  const invalidPayload = JSON.parse(invalidJson.stdout)
  assert.equal(invalidPayload.agents.packageManager, null)
  assert.equal(invalidPayload.agents.packageManagerSource, 'default')
  assert.deepEqual(invalidPayload.agents.extraRules, ['valid rule'])

  const invalidCheck = spawnSync(process.execPath, [CLI, '--root', root, '--check'], { encoding: 'utf8' })
  assert.equal(invalidCheck.status, 1)
  assert.match(invalidCheck.stderr, /agents\.packageManager must be a non-empty string/)

  write(
    root,
    '.execution-plan-integrity.json',
    JSON.stringify({
      ...baseConfig,
      agents: {
        tiers: { careful: { effort: 'high' } },
      },
    }),
  )
  const removedTiersCheck = spawnSync(process.execPath, [CLI, '--root', root, '--check'], { encoding: 'utf8' })
  assert.equal(removedTiersCheck.status, 1)
  assert.match(removedTiersCheck.stderr, /Unknown agents key: tiers/)

  // Valid agents-only edit in a git repo while NOW is active does NOT raise uncommitted-capability-change
  const git = (...args) => {
    const run = spawnSync('git', args, { cwd: root, encoding: 'utf8' })
    assert.equal(run.status, 0, `git ${args.join(' ')} failed: ${run.stderr}`)
    return run.stdout
  }
  write(root, '.execution-plan-integrity.json', JSON.stringify(baseConfig, null, 2))
  git('init', '-b', 'main')
  git('config', 'user.name', 'Carapace Test')
  git('config', 'user.email', 'test@carapace.local')
  git('config', 'commit.gpgsign', 'false')
  git('config', 'core.hooksPath', '/dev/null')
  git('add', '.')
  git('commit', '-m', 'commit baseline config')

  write(
    root,
    '.execution-plan-integrity.json',
    JSON.stringify(
      {
        ...baseConfig,
        agents: {
          packageManager: 'yarn',
          extraRules: ['Run typecheck before reporting.'],
        },
      },
      null,
      2,
    ),
  )
  const agentsEdited = readCarapaceStatus({ root, prompt: 'run AC-1', yolo: false })
  assert.equal(agentsEdited.capabilities.uncommittedChange.changed, false)
  assert.deepEqual(agentsEdited.capabilities.uncommittedChange.changedFields, [])
  assert.equal(
    agentsEdited.preflight.conflicts.some((c) => c.kind === 'uncommitted-capability-change'),
    false,
  )
  assert.deepEqual(agentsEdited.preflight.conflicts, [])
  assert.equal(agentsEdited.agents.packageManager, 'yarn')
  assert.equal(agentsEdited.agents.packageManagerSource, 'config')
  assert.deepEqual(agentsEdited.agents.extraRules, ['Run typecheck before reporting.'])

  const validCheck = spawnSync(process.execPath, [CLI, '--root', root, '--check'], { encoding: 'utf8' })
  assert.equal(validCheck.status, 0, validCheck.stderr)

  // REQ-OPC-3 & REQ-OPC-4: agents.panel resolution (configured, empty, malformed fallback vs --check, zero capability conflict)
  assert.deepEqual(resolveAgents({ agents: { panel: { challengeModels: [] } } }).panel, {
    challengeModels: [],
    enabled: false,
    source: 'config',
  })
  // Mixed valid + invalid or duplicate challengeModels fall back strictly to default (REQ-RH-5)
  assert.deepEqual(
    resolveAgents({
      agents: {
        panel: {
          challengeModels: ['anthropic/claude-opus-4-6', 'claude-opus-5-5-xhigh-fast', 'google-ai-plan/gemini-4-neon#high'],
        },
      },
    }).panel,
    { challengeModels: [], enabled: false, source: 'default' },
  )
  assert.deepEqual(
    resolveAgents({
      agents: {
        panel: {
          challengeModels: ['anthropic/claude-opus-4-6', 'anthropic/claude-opus-4-6'],
        },
      },
    }).panel,
    { challengeModels: [], enabled: false, source: 'default' },
  )
  assert.deepEqual(
    resolveAgents({ agents: { panel: { challengeModels: ['bad-slug', ''] } } }).panel,
    { challengeModels: [], enabled: false, source: 'default' },
  )
  assert.deepEqual(resolveAgents({ agents: { panel: 'bad' } }).panel, {
    challengeModels: [],
    enabled: false,
    source: 'default',
  })

  write(
    root,
    '.execution-plan-integrity.json',
    JSON.stringify(
      {
        ...baseConfig,
        agents: {
          panel: {
            challengeModels: ['anthropic/claude-opus-4-6', 'google-ai-plan/gemini-4-neon#high'],
          },
        },
      },
      null,
      2,
    ),
  )
  const panelEdited = readCarapaceStatus({ root, prompt: 'verify AC-1 --delegate', yolo: false })
  assert.deepEqual(panelEdited.agents.panel, {
    challengeModels: ['anthropic/claude-opus-4-6', 'google-ai-plan/gemini-4-neon#high'],
    enabled: true,
    source: 'config',
  })
  assert.equal(panelEdited.capabilities.uncommittedChange.changed, false)
  assert.equal(
    panelEdited.preflight.conflicts.some((c) => c.kind === 'uncommitted-capability-change'),
    false,
  )
  const panelValidCheck = spawnSync(process.execPath, [CLI, '--root', root, '--check'], { encoding: 'utf8' })
  assert.equal(panelValidCheck.status, 0, panelValidCheck.stderr)

  write(
    root,
    '.execution-plan-integrity.json',
    JSON.stringify({
      ...baseConfig,
      agents: { panel: { challengeModels: ['claude-opus-5-5-xhigh-fast'] } },
    }),
  )
  const panelMalformedJson = spawnSync(process.execPath, [CLI, '--root', root, '--json'], { encoding: 'utf8' })
  assert.equal(panelMalformedJson.status, 0, panelMalformedJson.stderr)
  assert.deepEqual(JSON.parse(panelMalformedJson.stdout).agents.panel, {
    challengeModels: [],
    enabled: false,
    source: 'default',
  })
  const panelMalformedCheck = spawnSync(process.execPath, [CLI, '--root', root, '--check'], { encoding: 'utf8' })
  assert.equal(panelMalformedCheck.status, 1)
  assert.match(panelMalformedCheck.stderr, /Invalid OpenCode model reference in agents\.panel\.challengeModels/)
})

test('ticket lifecycle: actions, plan parsing, phase gates, discoveries, nextPrompt, and workflow precedence (REQ-TL-1..REQ-TL-14)', () => {
  // Standalone-token boundary and last-flag-wins checks for mode flags (REQ-TL-5, REQ-TL-13)
  assert.equal(parseYoloFlag('run TL-1 --yolo'), true)
  assert.equal(parseYoloFlag('run TL-1 --discuss'), false)
  assert.equal(parseYoloFlag('run TL-1 --no-yolo'), null)
  assert.equal(parseYoloFlag('run TL-1 --yolo --discuss'), false)
  assert.equal(parseYoloFlag('run TL-1 --discuss --yolo'), true)
  assert.equal(parseYoloFlag('run TL-1 --discuss-all'), null)
  assert.equal(parseYoloFlag('run TL-1 --discuss=true'), null)

  assert.equal(parseInlineFlag('run TL-1 --delegate'), false)
  assert.equal(parseInlineFlag('run TL-1 --inline'), true)
  assert.equal(parseInlineFlag('run TL-1 --delegate --inline'), true)
  assert.equal(parseInlineFlag('run TL-1 --inline --delegate'), false)
  assert.equal(parseInlineFlag('run TL-1 --delegate-all'), null)
  assert.equal(parseInlineFlag('run TL-1 --delegate=true'), null)

  const root = tempRepo()
  write(
    root,
    '.execution-plan-integrity.json',
    JSON.stringify(
      {
        schema: 2,
        canonical: 'docs/execution-plan.md',
        completionProofs: { directory: 'docs/execution-proofs' },
        requiredGlobs: ['docs/**/*plan*.md'],
        roles: { design: ['docs/plans/*-design.md', 'docs/*-design.md'] },
        workflow: { yolo: false, inline: true, maxVerifyRetries: 1, maxRethinks: 1 },
      },
      null,
      2,
    ),
  )
  write(
    root,
    'docs/execution-plan.md',
    [
      '<!-- execution-role: canonical -->',
      '<!-- execution-register:start -->',
      '`NOW`: `TL-1`',
      '',
      '| Order | ID | Kind | State | Work and completion boundary | Source or evidence |',
      '| --- | --- | --- | --- | --- | --- |',
      '| 1 | `TL-1` | `IMPLEMENTATION` | `NOW` | Build ticket lifecycle. | Plan |',
      '<!-- execution-register:end -->',
    ].join('\n'),
  )

  // 1. No plan doc yet -> nextPrompt is /carapace plan TL-1; execute & verify TL-1 blocked; bare verify clean (REQ-TL-1, REQ-TL-4, REQ-TL-10)
  const noPlanMenu = readCarapaceStatus({ root })
  assert.equal(noPlanMenu.nextPrompt, '/carapace plan TL-1')
  assert.equal(noPlanMenu.ticketPlan.phase, null)

  const bareVerify = readCarapaceStatus({ root, prompt: 'verify' })
  assert.deepEqual(bareVerify.action, { kind: 'verify-repo', taskId: null })
  assert.equal(bareVerify.preflight.hasConflict, false)

  const planAction = readCarapaceStatus({ root, prompt: 'plan TL-1' })
  assert.deepEqual(planAction.action, { kind: 'plan', taskId: 'TL-1' })
  assert.equal(planAction.preflight.hasConflict, false)

  const legacyLockRoutesToPlan = readCarapaceStatus({ root, prompt: 'lock in the requirements for TL-1' })
  assert.deepEqual(legacyLockRoutesToPlan.action, { kind: 'plan', taskId: 'TL-1' })

  const execNoPlan = readCarapaceStatus({ root, prompt: 'execute TL-1' })
  assert.deepEqual(execNoPlan.action, { kind: 'execute', taskId: 'TL-1' })
  assert.equal(execNoPlan.preflight.hasConflict, true)
  assert.equal(execNoPlan.preflight.conflicts[0].kind, 'execute-phase-not-approved')
  assert.equal(execNoPlan.preflight.conflicts[0].options[0].command, '/carapace plan TL-1')

  const verifyNoPlan = readCarapaceStatus({ root, prompt: 'verify TL-1' })
  assert.deepEqual(verifyNoPlan.action, { kind: 'verify', taskId: 'TL-1' })
  assert.equal(verifyNoPlan.preflight.hasConflict, true)
  assert.equal(verifyNoPlan.preflight.conflicts[0].kind, 'verify-phase-not-executed')
  assert.equal(verifyNoPlan.preflight.conflicts[0].options[0].command, '/carapace plan TL-1')

  // 2. Plan in Phase: planned with a bad decision (missing Recommended) -> still not LOCKED, execute blocked, decision issue reported (REQ-TL-2, REQ-TL-3)
  write(
    root,
    'docs/plans/TL-1-design.md',
    [
      '<!-- execution-role: design -->',
      '# TL-1 Plan',
      '',
      'Phase: planned',
      'Revision: 1',
      'Approval: pending',
      '',
      'This is the authority for `TL-1`.',
      '',
      '## Frozen requirements',
      '### REQ-TL1-1 — Feature works',
      '',
      '## Decisions',
      '### D1. Storage choice',
      '1. Option A: fast',
      '2. Option B: durable',
      '',
      '## Discoveries',
      'None yet.',
    ].join('\n'),
  )
  const plannedStatus = readCarapaceStatus({ root, prompt: 'plan TL-1' })
  assert.equal(plannedStatus.ticketPlan.phase, 'planned')
  assert.equal(plannedStatus.ticketPlan.revision, 1)
  assert.equal(plannedStatus.requirements.status, 'MISSING')
  assert.equal(plannedStatus.nextPrompt, '/carapace plan TL-1')
  assert.equal(plannedStatus.ticketPlan.decisions.issues.length, 1)
  assert.ok(plannedStatus.preflight.warnings.some((w) => w.kind === 'plan-decision-recommendation'))
  assert.equal(readCarapaceStatus({ root, prompt: 'execute TL-1' }).preflight.conflicts[0].kind, 'execute-phase-not-approved')

  // 3. Plan approved -> LOCKED, nextPrompt is /carapace execute TL-1, execute allowed, verify TL-1 still blocked (REQ-TL-2, REQ-TL-4, REQ-TL-10)
  write(
    root,
    'docs/plans/TL-1-design.md',
    [
      '<!-- execution-role: design -->',
      '# TL-1 Plan',
      '',
      'Phase: approved',
      'Revision: 1',
      'Approval: maintainer (2026-12-06)',
      '',
      'This is the authority for `TL-1`.',
      '',
      '## Frozen requirements',
      '### REQ-TL1-1 — Feature works',
      '',
      '## Decisions',
      '### D1. Storage choice',
      '1. Option A (Recommended): simplest fit',
      '2. Option B: heavier',
      '',
      '## Discoveries',
      'None yet.',
    ].join('\n'),
  )
  const approvedStatus = readCarapaceStatus({ root, prompt: 'execute TL-1' })
  assert.equal(approvedStatus.ticketPlan.phase, 'approved')
  assert.equal(approvedStatus.requirements.status, 'LOCKED')
  assert.equal(approvedStatus.requirements.lockedAt, '2026-12-06')
  assert.equal(approvedStatus.ticketPlan.decisions.issues.length, 0)
  assert.equal(approvedStatus.nextPrompt, '/carapace execute TL-1')
  assert.equal(approvedStatus.preflight.hasConflict, false)

  const verifyTooEarly = readCarapaceStatus({ root, prompt: 'verify TL-1' })
  assert.equal(verifyTooEarly.preflight.hasConflict, true)
  assert.equal(verifyTooEarly.preflight.conflicts[0].kind, 'verify-phase-not-executed')
  assert.equal(verifyTooEarly.preflight.conflicts[0].options[0].command, '/carapace execute TL-1')

  // 4. Plan executed with an unclassified/open discovery -> verify TL-1 blocked by unresolved-discoveries; execute rework allowed on open gap (REQ-TL-4, REQ-TL-14)
  write(
    root,
    'docs/plans/TL-1-design.md',
    [
      '<!-- execution-role: design -->',
      '# TL-1 Plan',
      '',
      'Phase: executed',
      'Revision: 2',
      'Approval: yolo (2026-12-06)',
      '',
      'This is the authority for `TL-1`.',
      '',
      '## Frozen requirements',
      '### REQ-TL1-1 — Feature works',
      '',
      '## Discoveries',
      '- [gap] (open) Missing edge-case test for empty input',
      '- Something odd noticed during run',
    ].join('\n'),
  )
  const executedWithGaps = readCarapaceStatus({ root, prompt: 'verify TL-1' })
  assert.equal(executedWithGaps.ticketPlan.phase, 'executed')
  assert.equal(executedWithGaps.ticketPlan.revision, 2)
  assert.equal(executedWithGaps.nextPrompt, '/carapace verify TL-1')
  assert.equal(executedWithGaps.ticketPlan.discoveries.open, 2)
  assert.equal(executedWithGaps.ticketPlan.discoveries.unclassified, 1)
  assert.equal(executedWithGaps.preflight.hasConflict, true)
  assert.equal(executedWithGaps.preflight.conflicts[0].kind, 'unresolved-discoveries')

  // Execute rework is allowed when open verify gaps exist
  assert.equal(readCarapaceStatus({ root, prompt: 'execute TL-1' }).preflight.hasConflict, false)

  // 5. All discoveries classified and resolved -> verify TL-1 allowed, execute blocked (REQ-TL-4, REQ-TL-14)
  write(
    root,
    'docs/plans/TL-1-design.md',
    [
      '<!-- execution-role: design -->',
      '# TL-1 Plan',
      '',
      'Phase: executed',
      'Revision: 2',
      'Approval: yolo (2026-12-06)',
      '',
      'This is the authority for `TL-1`.',
      '',
      '## Frozen requirements',
      '### REQ-TL1-1 — Feature works',
      '',
      '## Discoveries',
      '- [gap] (resolved) Added edge-case test for empty input',
      '- [follow-up] (queued: TL-2) Add caching later',
    ].join('\n'),
  )
  const verifyReady = readCarapaceStatus({ root, prompt: 'verify TL-1' })
  assert.equal(verifyReady.preflight.hasConflict, false)
  assert.equal(verifyReady.ticketPlan.discoveries.open, 0)
  assert.equal(verifyReady.ticketPlan.discoveries.unclassified, 0)
  assert.equal(readCarapaceStatus({ root, prompt: 'execute TL-1' }).preflight.conflicts[0].kind, 'execute-phase-not-approved')

  // 6. Workflow config precedence: flag > config > default (REQ-TL-5, REQ-TL-8, REQ-TL-13, REQ-TL-14)
  write(
    root,
    '.execution-plan-integrity.json',
    JSON.stringify(
      {
        schema: 2,
        canonical: 'docs/execution-plan.md',
        completionProofs: { directory: 'docs/execution-proofs' },
        requiredGlobs: ['docs/**/*plan*.md'],
        roles: { design: ['docs/plans/*-design.md', 'docs/*-design.md'] },
        workflow: {
          yolo: true,
          inline: false,
          maxVerifyRetries: 2,
          maxRethinks: 3,
        },
      },
      null,
      2,
    ),
  )
  const fromConfig = readCarapaceStatus({ root, prompt: 'verify TL-1' })
  assert.equal(fromConfig.gate.yolo, true)
  assert.equal(fromConfig.gate.yoloSource, 'config')
  assert.equal(fromConfig.gate.inline, false)
  assert.equal(fromConfig.gate.inlineSource, 'config')
  assert.equal(fromConfig.gate.maxVerifyRetries, 2)
  assert.equal(fromConfig.gate.maxRethinks, 3)

  const flagOverridesConfig = readCarapaceStatus({ root, prompt: 'verify TL-1 --discuss --inline' })
  assert.equal(flagOverridesConfig.gate.yolo, false)
  assert.equal(flagOverridesConfig.gate.yoloSource, 'flag')
  assert.equal(flagOverridesConfig.gate.inline, true)
  assert.equal(flagOverridesConfig.gate.inlineSource, 'flag')

  // Removed --no-yolo flag is ignored in prompts (does not override workflow.yolo: true)
  const removedAliasIgnored = readCarapaceStatus({ root, prompt: 'verify TL-1 --no-yolo --inline' })
  assert.equal(removedAliasIgnored.gate.yolo, true)
  assert.equal(removedAliasIgnored.gate.yoloSource, 'config')
})

test('lifecycle migration detects unmigrated repos, blocks pre-migration runs, and stops treating legacy Locked docs as pre-approved', () => {
  const root = tempRepo()
  write(
    root,
    '.execution-plan-integrity.json',
    JSON.stringify({
      schema: 2,
      canonical: 'docs/execution-plan.md',
      completionProofs: { directory: 'docs/execution-proofs' },
      requiredGlobs: ['docs/**/*plan*.md'],
      roles: { design: ['docs/**/*design*.md'] },
    }),
  )
  write(
    root,
    'docs/execution-plan.md',
    [
      '<!-- execution-role: canonical -->',
      '<!-- execution-register:start -->',
      '`NOW`: `MIG-2`',
      '',
      '| Order | ID | Kind | State | Work and completion boundary | Source or evidence |',
      '| --- | --- | --- | --- | --- | --- |',
      '| 1 | `MIG-1` | `IMPLEMENTATION` | `DONE` | Completed 2026-11-01; docs/execution-proofs/MIG-1.json. | Proof |',
      '| 2 | `MIG-2` | `IMPLEMENTATION` | `NOW` | Migrate active work. | Plan |',
      '<!-- execution-register:end -->',
    ].join('\n'),
  )
  // Historical DONE ticket's legacy design doc must NOT trigger migration.
  write(
    root,
    'docs/mig-1-design.md',
    [
      '<!-- execution-role: design -->',
      'Locked 2026-11-01.',
      'This is the authority for `MIG-1`.',
      '### REQ-M1 — Historical requirement',
    ].join('\n'),
  )
  // Active NOW ticket's legacy design doc (Locked, no Phase: line) MUST trigger migration and NOT be pre-approved.
  write(
    root,
    'docs/mig-2-design.md',
    [
      '<!-- execution-role: design -->',
      'Locked 2026-11-15.',
      'This is the authority for `MIG-2`.',
      '### REQ-M2 — Active requirement',
    ].join('\n'),
  )

  const menu = readCarapaceStatus({ root })
  assert.equal(menu.lifecycleMigration.needed, true)
  assert.equal(menu.lifecycleMigration.missingWorkflow, true)
  assert.equal(menu.lifecycleMigration.missingDesignRole, false)
  assert.deepEqual(menu.lifecycleMigration.legacyDesignDocs, [{ taskId: 'MIG-2', path: 'docs/mig-2-design.md' }])
  assert.equal(menu.stage, 'migrate')
  assert.equal(menu.nextPrompt, '/carapace migrate')
  assert.equal(menu.options[0].command, '/carapace migrate')

  // Running a ticket before migrating raises BOTH lifecycle-migration-needed and requirements-not-locked (status: LEGACY).
  const runBeforeMigrate = readCarapaceStatus({ root, prompt: 'run MIG-2' })
  assert.equal(runBeforeMigrate.requirements.status, 'LEGACY')
  assert.equal(runBeforeMigrate.preflight.hasConflict, true)
  assert.ok(runBeforeMigrate.preflight.conflicts.some((c) => c.kind === 'lifecycle-migration-needed'))
  assert.ok(runBeforeMigrate.preflight.conflicts.some((c) => c.kind === 'requirements-not-locked'))

  // Executing a legacy Locked doc is blocked by execute-phase-not-approved (no legacyLocked bypass).
  const execBeforeMigrate = readCarapaceStatus({ root, prompt: 'execute MIG-2' })
  assert.ok(execBeforeMigrate.preflight.conflicts.some((c) => c.kind === 'lifecycle-migration-needed'))
  assert.ok(execBeforeMigrate.preflight.conflicts.some((c) => c.kind === 'execute-phase-not-approved'))

  // /carapace migrate and /carapace verify are NOT blocked by lifecycle-migration-needed.
  const migrateCmd = readCarapaceStatus({ root, prompt: 'migrate' })
  assert.equal(migrateCmd.action.kind, 'setup')
  assert.equal(migrateCmd.preflight.hasConflict, false)
  const verifyCmd = readCarapaceStatus({ root, prompt: 'verify' })
  assert.equal(verifyCmd.preflight.hasConflict, false)

  // After migrating config + adding Phase: planned to active doc (leaving DONE doc untouched):
  write(
    root,
    '.execution-plan-integrity.json',
    JSON.stringify({
      schema: 2,
      canonical: 'docs/execution-plan.md',
      completionProofs: { directory: 'docs/execution-proofs' },
      requiredGlobs: ['docs/**/*plan*.md'],
      roles: { design: ['docs/**/*design*.md'] },
      workflow: { yolo: false, inline: true, maxVerifyRetries: 1, maxRethinks: 1 },
    }),
  )
  write(
    root,
    'docs/mig-2-design.md',
    [
      '<!-- execution-role: design -->',
      'Phase: planned',
      'Revision: 1',
      'Approval: pending',
      'This is the authority for `MIG-2`.',
      '### REQ-M2 — Active requirement',
    ].join('\n'),
  )
  const afterMigrate = readCarapaceStatus({ root, prompt: 'run MIG-2' })
  assert.equal(afterMigrate.lifecycleMigration.needed, false)
  assert.deepEqual(afterMigrate.lifecycleMigration.legacyDesignDocs, [])
  assert.equal(afterMigrate.stage, 'run')
  assert.equal(afterMigrate.nextPrompt, '/carapace plan MIG-2')
  // Still stops at plan in discuss mode until approved!
  assert.deepEqual(afterMigrate.preflight.conflicts.map((c) => c.kind), ['requirements-not-locked'])
})

test('local-only worktree audit classifies all 4 buckets, surfaces stale cleanup option, and routes help/cleanup/pause/sharpen/challenge with read-only exemptions (REQ-WAS-1..REQ-WAS-4)', () => {
  // Static guard: git.mjs must never invoke git fetch, pull, or push
  const gitSource = readFileSync(new URL('./git.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(gitSource, /['"](?:fetch|pull|push)['"]/, 'git.mjs must stay 100% local-only (no fetch/pull/push)')

  const root = tempRepo()
  const git = (cwd, ...args) => {
    const run = spawnSync('git', args, { cwd, encoding: 'utf8' })
    assert.equal(run.status, 0, `git ${args.join(' ')} failed in ${cwd}: ${run.stderr}`)
    return run.stdout
  }

  write(root, '.gitignore', '.worktree/\n')
  write(root, 'README.md', 'baseline\n')
  write(
    root,
    '.execution-plan-integrity.json',
    JSON.stringify({
      schema: 2,
      canonical: 'docs/execution-plan.md',
      profile: 'backend',
      completionProofs: { directory: 'docs/execution-proofs' },
      requiredGlobs: ['docs/**/*plan*.md'],
      roles: { design: ['docs/**/*design*.md'] },
      workflow: { yolo: false, inline: true, maxVerifyRetries: 1, maxRethinks: 1 },
    }),
  )
  write(
    root,
    'docs/execution-plan.md',
    [
      '<!-- execution-role: canonical -->',
      '<!-- execution-register:start -->',
      '`NOW`: `WAS-BATCH`',
      '',
      '| Order | ID | Kind | State | Work and completion boundary | Source or evidence |',
      '| --- | --- | --- | --- | --- | --- |',
      '| 1 | `WAS-BATCH` | `VALIDATION` | `NOW` | Batch: from `HEAD`; active applies `WAS-A` on branch `batch/active` in worktree `.worktree/active`, owning `src/a.js`. | Test batch |',
      '| 2 | `WAS-A` | `IMPLEMENTATION` | `QUEUED` | Active slice (`src/a.js`). | Authority |',
      '<!-- execution-register:end -->',
    ].join('\n'),
  )
  mkdirSync(join(root, 'docs/execution-proofs'), { recursive: true })

  // No remote configured: proves local-only merge detection works with zero network
  git(root, 'init', '-b', 'main')
  git(root, 'config', 'user.name', 'Carapace Test')
  git(root, 'config', 'user.email', 'test@carapace.local')
  git(root, 'config', 'commit.gpgsign', 'false')
  git(root, 'config', 'core.hooksPath', '/dev/null')
  git(root, 'add', '.')
  git(root, 'commit', '-m', 'init')

  // 1. Active batch worktree (.worktree/active on branch batch/active)
  const activeWt = join(root, '.worktree', 'active')
  git(root, 'worktree', 'add', '-b', 'batch/active', activeWt, 'HEAD')

  // When only active-batch worktree exists: staleCount === 0, no stale cleanup option in menu
  const onlyActive = readCarapaceStatus({ root })
  assert.equal(onlyActive.gitState.worktreeAudit.totalLinked, 1)
  assert.equal(onlyActive.gitState.worktreeAudit.staleCount, 0)
  assert.equal(onlyActive.gitState.worktreeAudit.counts['active-batch'], 1)
  assert.equal(onlyActive.gitState.worktreeAudit.worktrees[0].inActiveBatch, true)
  assert.equal(onlyActive.gitState.worktreeAudit.worktrees[0].bucket, 'active-batch')
  assert.equal(onlyActive.options.some((opt) => opt.id === 'cleanup-worktrees'), false)

  // 2. Clean merged worktree (.worktree/merged) -> safe-to-prune
  const mergedWt = join(root, '.worktree', 'merged')
  git(root, 'worktree', 'add', '-b', 'feat/merged', mergedWt, 'HEAD')
  write(mergedWt, 'merged.txt', 'done\n')
  git(mergedWt, 'add', 'merged.txt')
  git(mergedWt, 'commit', '-m', 'merged work')
  git(root, 'merge', '--no-ff', 'feat/merged', '-m', 'merge feat/merged')

  // 2b. Merged worktree with an untracked file (.worktree/untracked) -> conservatively review-wip (REQ-RH-3)
  const untrackedWt = join(root, '.worktree', 'untracked')
  git(root, 'worktree', 'add', '-b', 'feat/untracked', untrackedWt, 'HEAD')
  write(untrackedWt, 'new-work.ts', 'export const wip = true\n')

  // 3. Dirty tracked worktree (.worktree/wip) -> review-wip
  const wipWt = join(root, '.worktree', 'wip')
  git(root, 'worktree', 'add', '-b', 'feat/wip', wipWt, 'HEAD')
  write(wipWt, 'README.md', 'dirty tracked edit\n')

  // 4. Unmerged clean worktree (.worktree/unmerged) -> review-unmerged
  const unmergedWt = join(root, '.worktree', 'unmerged')
  git(root, 'worktree', 'add', '-b', 'feat/unmerged', unmergedWt, 'HEAD')
  write(unmergedWt, 'unmerged.txt', 'ahead of main\n')
  git(unmergedWt, 'add', 'unmerged.txt')
  git(unmergedWt, 'commit', '-m', 'unmerged commit')

  // 5. Detached HEAD worktree with an unmerged commit -> conservatively review-unmerged
  const detachedWt = join(root, '.worktree', 'detached')
  git(root, 'worktree', 'add', '--detach', detachedWt, 'HEAD')
  write(detachedWt, 'detached.txt', 'detached commit\n')
  git(detachedWt, 'add', 'detached.txt')
  git(detachedWt, 'commit', '-m', 'detached work')

  const audited = readCarapaceStatus({ root })
  const wa = audited.gitState.worktreeAudit
  assert.equal(wa.totalLinked, 6)
  assert.equal(wa.staleCount, 5)
  assert.deepEqual(wa.counts, {
    'active-batch': 1,
    'safe-to-prune': 1,
    'review-wip': 2,
    'review-unmerged': 2,
  })

  const byBranchOrName = (name) => wa.worktrees.find((w) => w.path.endsWith(`/${name}`) || w.path.endsWith(`\\${name}`))
  const activeEntry = byBranchOrName('active')
  assert.equal(activeEntry.branch, 'batch/active')
  assert.equal(activeEntry.inActiveBatch, true)
  assert.equal(activeEntry.bucket, 'active-batch')

  const mergedEntry = byBranchOrName('merged')
  assert.equal(mergedEntry.branch, 'feat/merged')
  assert.equal(mergedEntry.inActiveBatch, false)
  assert.equal(mergedEntry.merged, true)
  assert.equal(mergedEntry.trackedDirtyCount, 0)
  assert.equal(mergedEntry.untrackedCount, 0)
  assert.equal(mergedEntry.bucket, 'safe-to-prune')

  const untrackedEntry = byBranchOrName('untracked')
  assert.equal(untrackedEntry.branch, 'feat/untracked')
  assert.equal(untrackedEntry.merged, true)
  assert.equal(untrackedEntry.trackedDirtyCount, 0)
  assert.equal(untrackedEntry.untrackedCount, 1)
  assert.equal(untrackedEntry.bucket, 'review-wip')

  const wipEntry = byBranchOrName('wip')
  assert.equal(wipEntry.branch, 'feat/wip')
  assert.equal(wipEntry.trackedDirtyCount, 1)
  assert.equal(wipEntry.bucket, 'review-wip')

  const unmergedEntry = byBranchOrName('unmerged')
  assert.equal(unmergedEntry.branch, 'feat/unmerged')
  assert.equal(unmergedEntry.merged, false)
  assert.equal(unmergedEntry.trackedDirtyCount, 0)
  assert.equal(unmergedEntry.bucket, 'review-unmerged')

  const detachedEntry = byBranchOrName('detached')
  assert.equal(detachedEntry.branch, null)
  assert.equal(detachedEntry.merged, false)
  assert.equal(detachedEntry.bucket, 'review-unmerged')

  // REQ-WAS-2: stale worktrees surface human-gated cleanup option without auto-deleting any worktree
  const cleanupOpt = audited.options.find((opt) => opt.id === 'cleanup-worktrees')
  assert.ok(cleanupOpt, 'menu must surface Clean up stale worktrees when staleCount > 0')
  assert.equal(cleanupOpt.recommended, false)
  assert.equal(cleanupOpt.command, '/carapace clean up worktrees')
  assert.match(cleanupOpt.label, /Clean up stale worktrees/)
  assert.equal(existsSync(mergedWt), true, 'status inspection must never auto-delete worktrees')

  // REQ-WAS-3: deterministic routing + read-only conflict exemptions even with active NOW & uncommitted capability change
  write(
    root,
    '.execution-plan-integrity.json',
    JSON.stringify({
      schema: 2,
      canonical: 'docs/execution-plan.md',
      profile: 'docs-only',
      completionProofs: { directory: 'docs/execution-proofs' },
      requiredGlobs: ['docs/**/*plan*.md'],
      roles: { design: ['docs/**/*design*.md'] },
      workflow: { yolo: false, inline: true, maxVerifyRetries: 1, maxRethinks: 1 },
    }),
  )

  for (const [promptText, expectedKind] of [
    ['/carapace help', 'help'],
    ['/carapace help how do I audit performance?', 'help'],
    ['/carapace sharpen make search faster', 'sharpen'],
    ['/carapace reframe our caching layer', 'sharpen'],
    ['/carapace challenge this diff', 'challenge'],
    ['/carapace blast radius of config changes', 'challenge'],
    ['/carapace what could this break in status.mjs', 'challenge'],
    ['/carapace verify', 'verify-repo'],
  ]) {
    const res = readCarapaceStatus({ root, prompt: promptText })
    assert.equal(res.action.kind, expectedKind, `expected ${expectedKind} for ${promptText}`)
    assert.equal(res.preflight.hasConflict, false, `read-only ${promptText} must not raise preflight conflicts`)
    assert.deepEqual(res.preflight.conflicts, [])
  }

  // Cleanup & pause routing must NEVER self-block even during uncommitted capability changes or active NOW (REQ-RH-2)
  for (const cleanupPrompt of ['/carapace clean up worktrees', '/carapace prune worktrees', '/carapace worktree cleanup']) {
    const res = readCarapaceStatus({ root, prompt: cleanupPrompt })
    assert.equal(res.action.kind, 'cleanup', `expected cleanup for ${cleanupPrompt}`)
    assert.equal(res.preflight.hasConflict, false, `${cleanupPrompt} must not raise preflight conflicts`)
    assert.deepEqual(res.preflight.conflicts, [])
  }

  for (const pausePrompt of ['/carapace pause', '/carapace pause safely']) {
    const res = readCarapaceStatus({ root, prompt: pausePrompt })
    assert.equal(res.action.kind, 'pause', `expected pause for ${pausePrompt}`)
    assert.equal(res.preflight.hasConflict, false, `${pausePrompt} must not raise preflight conflicts`)
    assert.deepEqual(res.preflight.conflicts, [])
  }

  // Mutating command still raises uncommitted-capability-change while NOW is active
  const mutating = readCarapaceStatus({ root, prompt: '/carapace run WAS-BATCH' })
  assert.equal(mutating.preflight.hasConflict, true)
  assert.ok(mutating.preflight.conflicts.some((c) => c.kind === 'uncommitted-capability-change'))
})

test('OC-RUNTIME-HARDENING: structured discovery/decision parsing, pause/cleanup/bare-execute preflight, worktree self-exclusion & fail-closed status, and audit/panel strictness (REQ-RH-1..REQ-RH-5)', () => {
  // Static guard: audit.mjs must rely exclusively on checkRecords with no fallback JSON.parse (REQ-RH-4)
  const auditSource = readFileSync(new URL('./audit.mjs', import.meta.url), 'utf8')
  assert.equal(auditSource.includes('JSON.parse'), false, 'audit.mjs must not keep a fallback JSON.parse re-parser')

  // Static guard: core.mjs loads designDocs once per readCarapaceStatus call (REQ-RH-5)
  const coreSource = readFileSync(new URL('./core.mjs', import.meta.url), 'utf8')
  assert.equal((coreSource.match(/\bloadDesignDocs\(/g) ?? []).length, 1, 'core.mjs must invoke loadDesignDocs once')

  const root = tempRepo()
  const git = (cwd, ...args) => {
    const run = spawnSync('git', args, { cwd, encoding: 'utf8' })
    assert.equal(run.status, 0, `git ${args.join(' ')} failed in ${cwd}: ${run.stderr}`)
    return run.stdout
  }

  write(root, '.gitignore', '.worktree/\n')
  write(
    root,
    '.execution-plan-integrity.json',
    JSON.stringify({
      schema: 2,
      canonical: 'docs/execution-plan.md',
      profile: 'backend',
      completionProofs: { directory: 'docs/execution-proofs' },
      requiredGlobs: ['docs/**/*plan*.md'],
      roles: { design: ['docs/plans/*-design.md'] },
      workflow: { yolo: false, inline: true, maxVerifyRetries: 1, maxRethinks: 1 },
    }),
  )
  write(
    root,
    'docs/execution-plan.md',
    [
      '<!-- execution-role: canonical -->',
      '<!-- execution-register:start -->',
      '`NOW`: `RH-1`',
      '',
      '| Order | ID | Kind | State | Work and completion boundary | Source or evidence |',
      '| --- | --- | --- | --- | --- | --- |',
      '| 1 | `RH-1` | `IMPLEMENTATION` | `NOW` | Harden runtime. | Authority |',
      '<!-- execution-register:end -->',
    ].join('\n'),
  )
  mkdirSync(join(root, 'docs/execution-proofs'), { recursive: true })

  // REQ-RH-1: Prose "open" in resolved discovery does not block verify; prose "gap" without tag stays unclassified; nested decision bullets do not cause false warnings
  write(
    root,
    'docs/plans/RH-1-design.md',
    [
      '<!-- execution-role: design -->',
      'Phase: executed',
      'Revision: 1',
      'Approval: maintainer (2026-12-18)',
      'This is the authority for `RH-1`.',
      '',
      '## Frozen requirements',
      '### REQ-RH1-1 — Parser works',
      '',
      '## Decisions',
      '### D1. Choice with nested metadata',
      '1. Option A (Recommended): clean fit',
      '  - Reason: simplest contract',
      '  - Risk: low',
      '2. Option B: heavier',
      '',
      '## Discoveries',
      '- [gap] (resolved) Fixed open file handle leak in parser',
      '- **2026-12-18 (`deviation`, recorded)**: Added contract test for open sockets',
      '| Description | Class | Status |',
      '| --- | --- | --- |',
      '| Closed open socket timeout | follow-up | queued: RH-2 |',
    ].join('\n'),
  )

  const resolvedVerify = readCarapaceStatus({ root, prompt: 'verify RH-1' })
  assert.equal(resolvedVerify.ticketPlan.decisions.count, 1)
  assert.deepEqual(resolvedVerify.ticketPlan.decisions.issues, [])
  assert.equal(resolvedVerify.ticketPlan.discoveries.total, 3)
  assert.equal(resolvedVerify.ticketPlan.discoveries.open, 0)
  assert.equal(resolvedVerify.ticketPlan.discoveries.unclassified, 0)
  assert.equal(resolvedVerify.preflight.hasConflict, false)

  // Unclassified prose mentioning "gap" or "rethink" must still be flagged unclassified + open
  write(
    root,
    'docs/plans/RH-1-design.md',
    [
      '<!-- execution-role: design -->',
      'Phase: executed',
      'Revision: 1',
      'Approval: maintainer (2026-12-18)',
      'This is the authority for `RH-1`.',
      '## Frozen requirements',
      '### REQ-RH1-1 — Parser works',
      '## Discoveries',
      '- Noticed a gap in error wording and may need a rethink later',
    ].join('\n'),
  )
  const unclassifiedVerify = readCarapaceStatus({ root, prompt: 'verify RH-1' })
  assert.equal(unclassifiedVerify.ticketPlan.discoveries.unclassified, 1)
  assert.equal(unclassifiedVerify.ticketPlan.discoveries.open, 1)
  assert.equal(unclassifiedVerify.preflight.hasConflict, true)
  assert.equal(unclassifiedVerify.preflight.conflicts[0].kind, 'unresolved-discoveries')

  // REQ-RH-2: Menu plan commands have no trailing space or /carapace self-loop
  write(
    root,
    'docs/plans/RH-1-design.md',
    [
      '<!-- execution-role: design -->',
      'Phase: planned',
      'Revision: 1',
      'Approval: pending',
      'This is the authority for `RH-1`.',
      '## Frozen requirements',
      '### REQ-RH1-1 — Parser works',
    ].join('\n'),
  )
  const plannedMenu = readCarapaceStatus({ root })
  const runPlanOpt = plannedMenu.options.find((opt) => opt.id === 'plan')
  assert.equal(runPlanOpt?.command, '/carapace plan')

  // Approved plan + linked worktree + interrupted proof: bare execute, pause, and cleanup behave cleanly
  write(
    root,
    'docs/plans/RH-1-design.md',
    [
      '<!-- execution-role: design -->',
      'Phase: approved',
      'Revision: 1',
      'Approval: maintainer (2026-12-18)',
      'This is the authority for `RH-1`.',
      '## Frozen requirements',
      '### REQ-RH1-1 — Parser works',
    ].join('\n'),
  )
  git(root, 'init', '-b', 'main')
  git(root, 'config', 'user.name', 'Carapace Test')
  git(root, 'config', 'user.email', 'test@carapace.local')
  git(root, 'config', 'commit.gpgsign', 'false')
  git(root, 'config', 'core.hooksPath', '/dev/null')
  git(root, 'add', '.')
  git(root, 'commit', '-m', 'init')

  const linkedWt = join(root, '.worktree', 'other')
  git(root, 'worktree', 'add', '-b', 'feat/other', linkedWt, 'HEAD')

  // Bare `/carapace execute` targets NOW (RH-1) and must not raise active-batch-worktrees
  const bareExec = readCarapaceStatus({ root, prompt: '/carapace execute' })
  assert.deepEqual(bareExec.action, { kind: 'execute', taskId: 'RH-1' })
  assert.equal(bareExec.preflight.hasConflict, false)

  // Interrupted step on disk: menu offers cleanup, and both cleanup and pause run with zero preflight conflicts; bare run targeting NOW also passes interrupted-step
  write(root, 'docs/execution-proofs/RH-1.json', '{"taskId":"RH-1"}\n')
  const interruptedMenu = readCarapaceStatus({ root })
  assert.ok(interruptedMenu.options.some((opt) => opt.command === '/carapace clean up worktrees'))
  assert.equal(readCarapaceStatus({ root, prompt: '/carapace clean up worktrees' }).preflight.hasConflict, false)
  assert.equal(readCarapaceStatus({ root, prompt: '/carapace pause' }).preflight.hasConflict, false)
  assert.equal(
    readCarapaceStatus({ root, prompt: '/carapace run' }).preflight.conflicts.some((c) => c.kind === 'interrupted-step'),
    false,
  )

  // REQ-RH-3: Running status.mjs from INSIDE linkedWt excludes linkedWt itself from worktreeAudit
  const fromLinked = readCarapaceStatus({ root: linkedWt })
  assert.equal(fromLinked.gitState.worktreeAudit.totalLinked, 0)
  assert.deepEqual(fromLinked.gitState.worktreeAudit.worktrees, [])

  // REQ-RH-3: Fail-closed to review-wip when git status --porcelain fails inside a linked worktree
  const failedAudit = auditWorktrees(
    root,
    {
      isGitRepo: true,
      headCommit: 'abcdef1',
      worktrees: [
        { path: root, branch: 'main', head: 'abcdef1' },
        { path: linkedWt, branch: 'feat/other', head: 'abcdef1' },
      ],
    },
    [],
    {
      spawn: (_cmd, args) =>
        args[0] === 'status'
          ? { status: 128, stdout: '', stderr: 'fatal: lock failure' }
          : { status: 0, stdout: '', stderr: '' },
    },
  )
  assert.equal(failedAudit.counts['review-wip'], 1)
  assert.equal(failedAudit.counts['safe-to-prune'], 0)
  assert.equal(failedAudit.worktrees[0].bucket, 'review-wip')
})

test('OC-MIGRATE-AND-ENTROPY-AUDIT: lifecycleMigration detects old-contract drift and unslop routes cleanly (REQ-MEA-1, REQ-MEA-3, REQ-MEA-4)', () => {
  const root = tempRepo()
  write(
    root,
    '.execution-plan-integrity.json',
    JSON.stringify({
      schema: 2,
      canonical: 'docs/execution-plan.md',
      completionProofs: { directory: 'docs/execution-proofs' },
      requiredGlobs: ['docs/**/*.md'],
      roles: { design: ['docs/plans/*-design.md'] },
      workflow: { yolo: false, inline: true, maxVerifyRetries: 1, maxRethinks: 1 },
      agents: { tiers: { light: { effort: 'low' } }, packageManager: 'pnpm' },
    }),
  )
  const bloatedDone = Array.from({ length: 65 }, (_, i) => `word${i + 1}`).join(' ')
  write(
    root,
    'docs/execution-plan.md',
    [
      '<!-- execution-role: canonical -->',
      '# Execution Plan',
      '',
      '## Working notes',
      '- Inspected /Users/raouf/Desktop/demo/file.ts',
      '- substep: finish cleanup',
      '',
      '<!-- execution-register:start -->',
      '`NOW`: `M-2`',
      '',
      '| Order | ID | Kind | State | Work | Source or evidence |',
      '| ---: | --- | --- | --- | --- | --- |',
      `| 1 | \`M-1\` | \`IMPLEMENTATION\` | \`DONE\` | ${bloatedDone} | Completed 2026-12-01 |`,
      '| 2 | `M-2` | `IMPLEMENTATION` | `NOW` | Active work. | Plan |',
      '',
      '| ID | Kind | State | Work | Trigger or owner |',
      '| --- | --- | --- | --- | --- |',
      '| `M-3` | `IMPLEMENTATION` | `OPEN` | Unscheduled item. | Later |',
      '<!-- execution-register:end -->',
    ].join('\n'),
  )

  const before = readCarapaceStatus({ root })
  assert.equal(before.lifecycleMigration.needed, true)
  assert.equal(before.lifecycleMigration.hasLegacyAgentsTiers, true)
  assert.deepEqual(before.lifecycleMigration.legacyOpenTasks, ['M-3'])
  assert.deepEqual(before.lifecycleMigration.bloatedDoneTasks, ['M-1'])
  assert.ok(before.lifecycleMigration.canonicalIssues.some((f) => f.includes('## Working notes')))
  assert.ok(before.lifecycleMigration.canonicalIssues.some((f) => f.includes('machine-local absolute path')))
  assert.ok(before.lifecycleMigration.canonicalIssues.some((f) => f.includes('session scratch')))
  assert.equal(before.stage, 'migrate')
  assert.equal(before.nextPrompt, '/carapace migrate')

  // unslop is blocked when lifecycleMigration is needed, while migrate is allowed
  assert.equal(readCarapaceStatus({ root, prompt: 'migrate' }).preflight.hasConflict, false)
  const unslopBlocked = readCarapaceStatus({ root, prompt: 'unslop README.md' })
  assert.equal(unslopBlocked.action.kind, 'unslop')
  assert.equal(unslopBlocked.preflight.conflicts[0].kind, 'lifecycle-migration-needed')

  // After migrating config + canonical plan, lifecycleMigration clears and unslop / clean prose run cleanly without NOW lock conflict
  write(
    root,
    '.execution-plan-integrity.json',
    JSON.stringify({
      schema: 2,
      canonical: 'docs/execution-plan.md',
      completionProofs: { directory: 'docs/execution-proofs' },
      requiredGlobs: ['docs/**/*.md'],
      roles: { design: ['docs/plans/*-design.md'] },
      workflow: { yolo: false, inline: true, maxVerifyRetries: 1, maxRethinks: 1 },
      agents: { packageManager: 'pnpm' },
    }),
  )
  write(
    root,
    'docs/execution-plan.md',
    [
      '<!-- execution-role: canonical -->',
      '# Execution Plan',
      '',
      '<!-- execution-register:start -->',
      '`NOW`: `M-2`',
      '',
      '<!-- ordered-queue -->',
      '| Order | ID | Kind | State | Work | Source or evidence |',
      '| ---: | --- | --- | --- | --- | --- |',
      '| 1 | `M-1` | `IMPLEMENTATION` | `DONE` | Compact summary. | Completed 2026-12-01 |',
      '| 2 | `M-2` | `IMPLEMENTATION` | `NOW` | Active work. | Plan |',
      '',
      '<!-- deferred-backlog -->',
      '| ID | Kind | State | Work | Trigger or owner |',
      '| --- | --- | --- | --- | --- |',
      '| `M-3` | `IMPLEMENTATION` | `DEFERRED` | Unscheduled item. | Revisit after M-2 |',
      '<!-- execution-register:end -->',
    ].join('\n'),
  )

  const after = readCarapaceStatus({ root })
  assert.equal(after.lifecycleMigration.needed, false)
  assert.equal(after.lifecycleMigration.hasLegacyAgentsTiers, false)
  assert.deepEqual(after.lifecycleMigration.legacyOpenTasks, [])
  assert.deepEqual(after.lifecycleMigration.bloatedDoneTasks, [])
  assert.deepEqual(after.lifecycleMigration.canonicalIssues, [])

  for (const prompt of ['unslop README.md', 'clean prose docs/guide.md']) {
    const res = readCarapaceStatus({ root, prompt })
    assert.deepEqual(res.action, { kind: 'unslop', taskId: null })
    assert.equal(res.preflight.hasConflict, false, `${prompt} should not conflict on a migrated repo`)
  }
})

test('OC-JOURNEY-PLAYBOOK-AND-ROUTING: journey plain-English routing, active-NOW exemption, and capability gating (REQ-JP-2, REQ-JP-5)', () => {
  const makeRepo = (profile, capabilities = undefined) => {
    const root = tempRepo()
    write(
      root,
      '.execution-plan-integrity.json',
      JSON.stringify({
        schema: 2,
        canonical: 'docs/execution-plan.md',
        profile,
        ...(capabilities ? { capabilities } : {}),
        completionProofs: { directory: 'docs/execution-proofs' },
        requiredGlobs: ['docs/**/*.md'],
        roles: { design: ['docs/plans/*-design.md'] },
        workflow: { yolo: false, inline: true, maxVerifyRetries: 1, maxRethinks: 1 },
        agents: { packageManager: 'pnpm' },
      }),
    )
    write(
      root,
      'docs/execution-plan.md',
      [
        '<!-- execution-role: canonical -->',
        '# Execution Plan',
        '',
        '<!-- execution-register:start -->',
        '`NOW`: `TICKET-1`',
        '',
        '<!-- ordered-queue -->',
        '| Order | ID | Kind | State | Work | Source or evidence |',
        '| ---: | --- | --- | --- | --- | --- |',
        '| 1 | `TICKET-1` | `IMPLEMENTATION` | `NOW` | Active checkout flow task. | Plan |',
        '<!-- execution-register:end -->',
      ].join('\n'),
    )
    return root
  }

  // UI-capable repos (fullstack, frontend) allow read-only journey even with active NOW, interrupted proof, and undecided audit
  for (const profile of ['fullstack', 'frontend']) {
    const root = makeRepo(profile)
    // Add an interrupted proof artifact on disk for TICKET-1 to confirm read-only exemption
    write(root, 'docs/execution-proofs/TICKET-1.json', '{"schema":1,"taskId":"TICKET-1"}\n')

    const withId = readCarapaceStatus({ root, prompt: 'show what you built for TICKET-1' })
    assert.deepEqual(withId.action, { kind: 'journey', taskId: 'TICKET-1' })
    assert.equal(withId.preflight.hasConflict, false, `${profile}: journey must not be blocked by active NOW or interrupted step`)

    for (const [prompt, expectedTaskId] of [
      ['journey TICKET-1', 'TICKET-1'],
      ['show flow checkout', null],
      ['show me the user flow for TICKET-1', 'TICKET-1'],
      ['user flow onboarding', null],
      ['map the user flow', null],
      ['show what was built', null],
      ['journey', null],
    ]) {
      const res = readCarapaceStatus({ root, prompt })
      assert.deepEqual(res.action, { kind: 'journey', taskId: expectedTaskId }, `${profile}: prompt "${prompt}"`)
      assert.equal(res.preflight.hasConflict, false, `${profile}: prompt "${prompt}" should have no conflict`)
    }

    // Non-matching prompts mentioning "flow" must NOT be stolen by journey routing
    assert.equal(readCarapaceStatus({ root, prompt: 'fix the login flow timeout' }).action.kind, 'prompt')
    assert.equal(readCarapaceStatus({ root, prompt: 'implement checkout flow' }).action.kind, 'prompt')
    assert.equal(readCarapaceStatus({ root, prompt: 'plan the auth flow' }).action.kind, 'plan')
    assert.equal(readCarapaceStatus({ root, prompt: 'audit the checkout flow screens' }).action.kind, 'audit')
  }

  // Non-UI profiles (backend, docs-only) fail closed with capability-disabled naming capabilities.uiAudit and capabilities.devServer
  for (const profile of ['backend', 'docs-only']) {
    const root = makeRepo(profile)
    const blocked = readCarapaceStatus({ root, prompt: 'show what you built for TICKET-1' })
    assert.deepEqual(blocked.action, { kind: 'journey', taskId: 'TICKET-1' })
    assert.equal(blocked.preflight.hasConflict, true, `${profile}: journey must be gated by uiAudit/devServer`)
    assert.equal(blocked.preflight.conflicts.length, 1)
    assert.equal(blocked.preflight.conflicts[0].kind, 'capability-disabled')
    assert.match(blocked.preflight.conflicts[0].message, /capabilities\.uiAudit/)
    assert.match(blocked.preflight.conflicts[0].message, /capabilities\.devServer/)

    const bypassed = readCarapaceStatus({ root, prompt: 'proceed without capability: show what you built for TICKET-1' })
    assert.deepEqual(bypassed.action, { kind: 'journey', taskId: 'TICKET-1' })
    assert.equal(bypassed.preflight.hasConflict, false, `${profile}: explicit capability bypass must clear conflict`)
  }

  // Custom profile with devServer enabled (even if uiAudit is false) permits journey
  const customRoot = makeRepo('custom', {
    uiAudit: false,
    nonUiAudit: true,
    fanoutWorktrees: false,
    devServer: true,
    testGates: true,
  })
  const customRes = readCarapaceStatus({ root: customRoot, prompt: 'show flow checkout' })
  assert.deepEqual(customRes.action, { kind: 'journey', taskId: null })
  assert.equal(customRes.preflight.hasConflict, false)
})

test('OC-PLAN-UPDATE-WORKFLOW: update-plan routing, targeted exemptions, retained blocks, and preserved routes (REQ-PU-1, REQ-PU-4)', () => {
  const makeRepo = (extra = {}) => {
    const root = tempRepo()
    write(
      root,
      '.execution-plan-integrity.json',
      JSON.stringify({
        schema: 2,
        canonical: 'docs/execution-plan.md',
        profile: 'backend',
        completionProofs: { directory: 'docs/execution-proofs' },
        requiredGlobs: ['docs/**/*.md'],
        roles: { design: ['docs/plans/*-design.md'] },
        workflow: { yolo: false, inline: true, maxVerifyRetries: 1, maxRethinks: 1 },
        agents: { packageManager: 'pnpm' },
        ...extra,
      }),
    )
    write(
      root,
      'docs/execution-plan.md',
      [
        '<!-- execution-role: canonical -->',
        '# Execution Plan',
        '',
        '<!-- execution-register:start -->',
        '`NOW`: `TICKET-1`',
        '',
        '<!-- ordered-queue -->',
        '| Order | ID | Kind | State | Work | Source or evidence |',
        '| ---: | --- | --- | --- | --- | --- |',
        '| 1 | `TICKET-1` | `IMPLEMENTATION` | `NOW` | Active task. | Plan |',
        '<!-- execution-register:end -->',
      ].join('\n'),
    )
    return root
  }

  const root = makeRepo()
  const baseStatus = readCarapaceStatus({ root })

  // All target phrases parse to update-plan with taskId: null and pass with active NOW
  for (const prompt of [
    'update the plan',
    'update plan',
    'update the execution plan',
    'update execution plan',
    'lock in what we discussed',
    'lock in the requirements from what we discussed',
    'lock in from what we discussed',
    'update the plan with what we discussed',
    'update the plan for the checkout work',
    'update the plan from our discussion',
    'update the plan.',
    '/carapace update the plan',
  ]) {
    assert.deepEqual(parsePromptAction(prompt, baseStatus), { kind: 'update-plan', taskId: null }, prompt)
    const res = readCarapaceStatus({ root, prompt })
    assert.deepEqual(res.action, { kind: 'update-plan', taskId: null }, prompt)
    assert.equal(res.preflight.hasConflict, false, `${prompt} must be exempt from active-now-task`)
  }

  // Over-broad phrase guard and preserved routes
  for (const [prompt, expectedKind] of [
    ['update the plan viewer CSS', 'prompt'],
    ['update the plan parser', 'prompt'],
    ['plan TICKET-1', 'plan'],
    ['lock in the requirements for TICKET-1', 'plan'],
    ['execute TICKET-1', 'execute'],
    ['verify TICKET-1', 'verify'],
    ['verify', 'verify-repo'],
    ['run TICKET-1', 'run'],
    ['audit backend', 'audit'],
    ['decide api', 'decide'],
    ['help', 'help'],
    ['show flow checkout', 'journey'],
    ['unslop README.md', 'unslop'],
    ['sharpen my idea', 'sharpen'],
    ['challenge this', 'challenge'],
    ['pause safely', 'pause'],
    ['clean up worktrees', 'cleanup'],
  ]) {
    assert.equal(parsePromptAction(prompt, baseStatus).kind, expectedKind, `prompt "${prompt}"`)
  }

  // Non-matching prompt still hits active-now-task
  const viewerCss = readCarapaceStatus({ root, prompt: 'update the plan viewer CSS' })
  assert.equal(viewerCss.preflight.hasConflict, true)
  assert.ok(viewerCss.preflight.conflicts.some((c) => c.kind === 'active-now-task'))

  // Exempt from undecided-audit-findings (even when prompt mentions audit/fixes)
  write(
    root,
    'docs/audit/non-ui/api/config.json',
    JSON.stringify({
      format: 'app-slop-audit records 1',
      standards: {
        designAuthority: 'docs/design-authority.md',
        high: 'High',
        medium: 'Medium',
        low: 'Low',
      },
      areas: [{ letter: 'A', name: 'API', covers: 'API routes and guards' }],
    }),
  )
  write(
    root,
    'docs/audit/non-ui/api/v1.json',
    JSON.stringify({
      date: '2026-12-19',
      commit: '1111111',
      scope: 'API',
      report: 'docs/audit/non-ui/api/reports/v1/review.html',
      raised: [
        {
          id: 'A1',
          title: 'Open finding',
          kind: 'defect',
          severity: 'high',
          where: 'api',
          problem: 'Open defect',
          proposal: 'Fix it',
        },
      ],
    }),
  )
  const withUndecided = readCarapaceStatus({ root, prompt: 'update the plan with the audit fixes' })
  assert.equal(withUndecided.stage, 'decide')
  assert.deepEqual(withUndecided.action, { kind: 'update-plan', taskId: null })
  assert.equal(withUndecided.preflight.conflicts.some((c) => c.kind === 'undecided-audit-findings'), false)
  assert.equal(withUndecided.preflight.conflicts.some((c) => c.kind === 'active-now-task'), false)
  const mutatingWithUndecided = readCarapaceStatus({ root, prompt: 'fix login timeout' })
  assert.equal(mutatingWithUndecided.preflight.conflicts.some((c) => c.kind === 'undecided-audit-findings'), true)

  // Still blocked by lifecycle-migration-needed
  const legacyRoot = makeRepo({ agents: { packageManager: 'pnpm', tiers: { medium: { effort: 'medium' } } } })
  const migConflict = readCarapaceStatus({ root: legacyRoot, prompt: 'update the plan' })
  assert.deepEqual(migConflict.action, { kind: 'update-plan', taskId: null })
  assert.equal(migConflict.preflight.hasConflict, true)
  assert.ok(migConflict.preflight.conflicts.some((c) => c.kind === 'lifecycle-migration-needed'))

  // Still blocked by uninitialized-git-subdirectory
  const subConflict = evaluatePromptConflicts(
    {
      ...baseStatus,
      action: { kind: 'update-plan', taskId: null },
      gitState: { outerGitRoot: '/tmp/parent-repo', worktrees: [] },
    },
    'update the plan',
  )
  assert.equal(subConflict.hasConflict, true)
  assert.ok(subConflict.conflicts.some((c) => c.kind === 'uninitialized-git-subdirectory'))

  // Still blocked by legacy-canonical-path, unmigrated-queue, uncommitted-capability-change, and interrupted-step
  for (const [label, statusPatch, expectedKind] of [
    ['legacy-canonical-path', { legacyCanonical: 'PLAN.md' }, 'legacy-canonical-path'],
    ['unmigrated-queue', { unmigratedNow: 'STALE-1' }, 'unmigrated-queue'],
    [
      'uncommitted-capability-change',
      {
        capabilities: {
          ...baseStatus.capabilities,
          uncommittedChange: { changed: true, configPath: '.execution-plan-integrity.json', changedFields: ['profile'] },
        },
      },
      'uncommitted-capability-change',
    ],
    [
      'interrupted-step',
      { interruptedSteps: [{ id: 'TICKET-1', state: 'NOW', files: ['docs/execution-proofs/TICKET-1.json'] }] },
      'interrupted-step',
    ],
  ]) {
    const res = evaluatePromptConflicts(
      { ...baseStatus, ...statusPatch, action: { kind: 'update-plan', taskId: null } },
      'update the plan',
    )
    assert.equal(res.hasConflict, true, `${label} must remain active for update-plan`)
    assert.ok(res.conflicts.some((c) => c.kind === expectedKind), `${label} expected ${expectedKind}`)
  }
})

test('OC-PREFLIGHT-AND-MENU-FIXES: capability-gated audit menu options, task-already-done guard, action.kind-anchored regexes, and fail-closed --check (REQ-PM-1..REQ-PM-5)', () => {
  const makeConfig = (profile, extra = {}) =>
    JSON.stringify({
      schema: 2,
      canonical: 'docs/execution-plan.md',
      profile,
      completionProofs: { directory: 'docs/execution-proofs' },
      requiredGlobs: ['docs/**/*.md'],
      roles: { design: ['docs/plans/*-design.md'] },
      workflow: { yolo: false, inline: true, maxVerifyRetries: 1, maxRethinks: 1 },
      agents: { packageManager: 'pnpm' },
      ...extra,
    })

  // REQ-PM-1: docs-only & backend + nonUiAudit: false disable audit options on both missing-canonical and initialized repos
  for (const [label, profile, extra] of [
    ['docs-only', 'docs-only', {}],
    [
      'backend-nonUiAudit-false',
      'backend',
      { capabilities: { nonUiAudit: false } },
    ],
  ]) {
    const missingCanonical = tempRepo()
    write(missingCanonical, '.execution-plan-integrity.json', makeConfig(profile, extra))
    const mcStatus = readCarapaceStatus({ root: missingCanonical })
    const mcAudit = mcStatus.options.find((opt) => opt.id === 'audit')
    assert.ok(mcAudit, `${label} missing-canonical should include audit option`)
    assert.equal(mcAudit.disabled, true, `${label} missing-canonical audit option must be disabled`)
    assert.equal(mcAudit.reason, 'capabilities.nonUiAudit is disabled')
    assert.equal(mcAudit.command, '/carapace audit backend, data, and code')

    const initRepo = tempRepo()
    write(initRepo, '.execution-plan-integrity.json', makeConfig(profile, extra))
    write(
      initRepo,
      'docs/execution-plan.md',
      [
        '<!-- execution-role: canonical -->',
        '# Execution Plan',
        '',
        '<!-- execution-register:start -->',
        '`NOW`: `T-2`',
        '',
        '<!-- ordered-queue -->',
        '| Order | ID | Kind | State | Work | Source or evidence |',
        '| ---: | --- | --- | --- | --- | --- |',
        '| 1 | `T-1` | `IMPLEMENTATION` | `DONE` | Closed item. | Completed 2026-12-01 |',
        '| 2 | `T-2` | `IMPLEMENTATION` | `NOW` | Active item. | Plan |',
        '<!-- execution-register:end -->',
      ].join('\n'),
    )
    const initStatus = readCarapaceStatus({ root: initRepo })
    const initAudit = initStatus.options.find((opt) => opt.id === 'audit')
    assert.ok(initAudit, `${label} initialized should include audit option`)
    assert.equal(initAudit.disabled, true, `${label} initialized audit option must be disabled`)
    assert.equal(initAudit.reason, 'capabilities.nonUiAudit is disabled')
    assert.equal(initAudit.command, '/carapace audit backend, data, and code')
  }

  // Also verify all decide-stage audit options use scoped commands
  const decideRepo = tempRepo()
  write(decideRepo, '.execution-plan-integrity.json', makeConfig('backend', { capabilities: { nonUiAudit: false } }))
  write(
    decideRepo,
    'docs/execution-plan.md',
    [
      '<!-- execution-role: canonical -->',
      '# Execution Plan',
      '',
      '<!-- execution-register:start -->',
      '`NOW`: `IDLE`',
      '<!-- execution-register:end -->',
    ].join('\n'),
  )
  write(
    decideRepo,
    'docs/audit/non-ui/api/config.json',
    JSON.stringify({
      format: 'app-slop-audit records 1',
      standards: {
        designAuthority: 'docs/design-authority.md',
        high: 'High',
        medium: 'Medium',
        low: 'Low',
      },
      areas: [{ letter: 'A', name: 'API', covers: 'API routes and guards' }],
    }),
  )
  write(
    decideRepo,
    'docs/audit/non-ui/api/v1.json',
    JSON.stringify({
      date: '2026-12-19',
      commit: '1111111',
      scope: 'API',
      report: 'docs/audit/non-ui/api/reports/v1/review.html',
      raised: [
        {
          id: 'A1',
          title: 'Open finding',
          kind: 'defect',
          severity: 'high',
          where: 'api',
          problem: 'Open defect',
          proposal: 'Fix it',
        },
      ],
    }),
  )
  const decideStatus = readCarapaceStatus({ root: decideRepo })
  assert.equal(decideStatus.stage, 'decide')
  const decideAudit = decideStatus.options.find((opt) => opt.id === 'audit')
  assert.equal(decideAudit.disabled, true)
  assert.equal(decideAudit.reason, 'capabilities.nonUiAudit is disabled')

  // REQ-PM-2: task-already-done guard for plan/run/execute/verify on DONE ticket T-1
  const doneRepo = tempRepo()
  write(doneRepo, '.execution-plan-integrity.json', makeConfig('backend'))
  write(
    doneRepo,
    'docs/execution-plan.md',
    [
      '<!-- execution-role: canonical -->',
      '# Execution Plan',
      '',
      '<!-- execution-register:start -->',
      '`NOW`: `T-2`',
      '',
      '<!-- ordered-queue -->',
      '| Order | ID | Kind | State | Work | Source or evidence |',
      '| ---: | --- | --- | --- | --- | --- |',
      '| 1 | `T-1` | `IMPLEMENTATION` | `DONE` | Closed item. | Completed 2026-12-01 |',
      '| 2 | `T-2` | `IMPLEMENTATION` | `NOW` | Active item. | Plan |',
      '<!-- execution-register:end -->',
    ].join('\n'),
  )
  for (const prompt of ['plan T-1', 'run T-1', 'execute T-1', 'verify T-1']) {
    const res = readCarapaceStatus({ root: doneRepo, prompt })
    assert.equal(res.preflight.hasConflict, true, `${prompt} must conflict on DONE T-1`)
    const conflict = res.preflight.conflicts.find((c) => c.kind === 'task-already-done')
    assert.ok(conflict, `${prompt} must report task-already-done`)
    assert.equal(res.preflight.conflicts.length, 1, `${prompt} must not emit contradictory lifecycle conflicts`)
    assert.equal(conflict.options[0].command, '/carapace plan')
    assert.equal(conflict.options[1].command, '/carapace verify')
    assert.equal(conflict.options.some((o) => /\bT-1\b/.test(o.command)), false, `${prompt} must never recommend reopening T-1`)
  }
  const refPrompt = readCarapaceStatus({ root: doneRepo, prompt: 'add a follow-up referencing T-1' })
  assert.equal(refPrompt.action.kind, 'prompt')
  assert.equal(refPrompt.preflight.conflicts.some((c) => c.kind === 'task-already-done'), false)
  const bareVerify = readCarapaceStatus({ root: doneRepo, prompt: 'verify' })
  assert.equal(bareVerify.action.kind, 'verify-repo')
  assert.equal(bareVerify.preflight.hasConflict, false)

  // REQ-PM-3: action.kind-anchored regexes avoid false positives
  const idleRepo = tempRepo()
  write(idleRepo, '.execution-plan-integrity.json', makeConfig('backend'))
  write(
    idleRepo,
    'docs/execution-plan.md',
    [
      '<!-- execution-role: canonical -->',
      '# Execution Plan',
      '',
      '<!-- execution-register:start -->',
      '`NOW`: `IDLE`',
      '<!-- execution-register:end -->',
    ].join('\n'),
  )
  const decideUiPrompt = readCarapaceStatus({ root: idleRepo, prompt: 'add UI to decide refund eligibility' })
  assert.equal(decideUiPrompt.action.kind, 'prompt')
  assert.equal(decideUiPrompt.preflight.hasConflict, false, 'should not trigger no-undecided-findings')

  const planFixWithUndecided = readCarapaceStatus({ root: decideRepo, prompt: 'plan a step to fix login' })
  assert.equal(planFixWithUndecided.action.kind, 'plan')
  assert.equal(
    planFixWithUndecided.preflight.conflicts.some((c) => c.kind === 'undecided-audit-findings'),
    false,
    'plan prompt mentioning fix must not be blocked by undecided-audit-findings',
  )
  const mutatingFixWithUndecided = readCarapaceStatus({ root: decideRepo, prompt: 'fix login timeout' })
  assert.equal(
    mutatingFixWithUndecided.preflight.conflicts.some((c) => c.kind === 'undecided-audit-findings'),
    true,
    'mutating prompt must remain blocked by undecided-audit-findings',
  )

  // REQ-PM-4: status.mjs --check fails closed on empty/uninitialized dir and missing canonical; bare status.mjs exits 0
  const emptyDir = tempRepo()
  const missingCanonicalDir = tempRepo()
  write(missingCanonicalDir, '.execution-plan-integrity.json', makeConfig('backend'))

  for (const [label, dir, expectedPattern] of [
    ['empty-dir', emptyDir, /\.execution-plan-integrity\.json/],
    ['missing-canonical', missingCanonicalDir, /docs\/execution-plan\.md/],
  ]) {
    const bare = spawnSync(process.execPath, [CLI, '--root', dir], { encoding: 'utf8' })
    assert.equal(bare.status, 0, `${label} bare status.mjs must exit 0`)

    const textCheck = spawnSync(process.execPath, [CLI, '--root', dir, '--check'], { encoding: 'utf8' })
    assert.equal(textCheck.status, 1, `${label} text --check must exit 1`)
    assert.match(textCheck.stderr, expectedPattern)

    const jsonCheck = spawnSync(process.execPath, [CLI, '--root', dir, '--json', '--check'], { encoding: 'utf8' })
    assert.equal(jsonCheck.status, 1, `${label} --json --check must exit 1`)
    const payload = JSON.parse(jsonCheck.stdout)
    assert.equal(payload.ok, false)
    assert.ok(Array.isArray(payload.checkFindings) && payload.checkFindings.length > 0)
    assert.match(payload.checkFindings.join(' '), expectedPattern)
  }
})
