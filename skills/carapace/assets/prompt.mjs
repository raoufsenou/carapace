import { CANONICAL_PLAN_PATH } from '../../execution-plan-integrity/assets/checker/check-execution-plan.mjs'
import {
  RESERVED_TASK_IDS,
  isFallbackTaskId,
  taskIdMatches,
  taskIdPattern,
} from './config.mjs'

function appendStaleWorktreeOption(result, gitState) {
  const audit = gitState?.worktreeAudit
  if (!audit || audit.staleCount <= 0) return result
  const parts = []
  if (audit.counts['safe-to-prune'] > 0) parts.push(`${audit.counts['safe-to-prune']} safe-to-prune`)
  if (audit.counts['review-wip'] > 0) parts.push(`${audit.counts['review-wip']} review-wip`)
  if (audit.counts['review-unmerged'] > 0) parts.push(`${audit.counts['review-unmerged']} review-unmerged`)
  const summary = parts.length > 0 ? ` (${parts.join(', ')})` : ''
  return {
    ...result,
    options: [
      ...(result.options ?? []),
      {
        id: 'cleanup-worktrees',
        label: `Clean up stale worktrees${summary}`,
        recommended: false,
        command: '/carapace clean up worktrees',
      },
    ],
  }
}

function buildStageAndOptions(status) {
  return appendStaleWorktreeOption(buildStageAndOptionsCore(status), status.gitState)
}

function buildStageAndOptionsCore(status) {
  const {
    initialized,
    legacyCanonical,
    now,
    isBatch,
    unmigratedNow,
    rows = [],
    unorderedRows = [],
    fanoutAnalysis,
    auditState,
    interruptedSteps = [],
    appProfile,
  } = status

  const auditCommand = appProfile?.hasUi
    ? '/carapace audit screens and UI'
    : '/carapace audit backend, data, and code'

  if (!initialized || legacyCanonical || unmigratedNow) {
    const setupLabel = legacyCanonical
      ? `Migrate canonical execution register from ${legacyCanonical} to ${CANONICAL_PLAN_PATH} (Recommended)`
      : unmigratedNow
        ? `Migrate live queue (${unmigratedNow}) into the canonical register in ${CANONICAL_PLAN_PATH} (Recommended)`
        : `Initialize canonical execution register in ${CANONICAL_PLAN_PATH} (Recommended)`
    return {
      stage: 'setup',
      recommendedNextPrompt: '/carapace setup',
      options: [
        {
          id: 'setup',
          label: setupLabel,
          recommended: true,
          command: '/carapace setup',
        },
        {
          id: 'audit',
          label: appProfile?.hasUi
            ? 'Audit screens & UI first'
            : 'Audit backend, data & code first',
          recommended: false,
          command: auditCommand,
        },
      ],
    }
  }

  if (status.lifecycleMigration?.needed) {
    const summary = status.lifecycleMigration.reasons.join('; ')
    return {
      stage: 'migrate',
      recommendedNextPrompt: '/carapace migrate',
      options: [
        {
          id: 'migrate-lifecycle',
          label: `Migrate repository to the ticket-lifecycle contract (${summary}) (Recommended)`,
          recommended: true,
          command: '/carapace migrate',
        },
        {
          id: 'verify',
          label: 'Run execution-plan and audit record verification checks without modifying files',
          recommended: false,
          command: '/carapace verify',
        },
      ],
    }
  }

  if (interruptedSteps.length > 0) {
    const step = interruptedSteps[0]
    return {
      stage: 'interrupted',
      recommendedNextPrompt: `/carapace run ${step.id}`,
      options: [
        {
          id: 'finish-interrupted',
          label: `Finish closing interrupted step ${step.id} (${step.files.join(', ')}) and advance NOW (Recommended)`,
          recommended: true,
          command: `/carapace run ${step.id}`,
        },
        {
          id: 'verify',
          label: 'Run execution-plan and audit record verification checks without modifying files',
          recommended: false,
          command: '/carapace verify',
        },
      ],
    }
  }

  if (auditState?.unreconciled?.length > 0) {
    const item = auditState.unreconciled[0]
    return {
      stage: 'reconcile',
      recommendedNextPrompt: '/carapace reconcile shared findings',
      options: [
        {
          id: 'reconcile',
          label: `Reconcile shared findings across ${item.apps.join(', ')} into docs/audit/${item.audit}/shared/ before per-app verdicts (Recommended)`,
          recommended: true,
          command: '/carapace reconcile shared findings',
        },
        ...(now !== 'NONE' && now !== 'IDLE'
          ? [
              {
                id: 'run-now',
                label: `Run current register step ${now}`,
                recommended: false,
                command: `/carapace run ${now}`,
              },
            ]
          : []),
      ],
    }
  }

  if (auditState?.undecided?.length > 0) {
    const item = auditState.undecided[0]
    const totalOpen = item.openCount + item.triggeredCount + item.openReopens.length
    return {
      stage: 'decide',
      recommendedNextPrompt: `/carapace decide ${item.target}`,
      options: [
        {
          id: 'decide',
          label: `Review and record verdicts for ${totalOpen} open finding(s) in ${item.target} (${item.audit} v${item.version}) (Recommended)`,
          recommended: true,
          command: `/carapace decide ${item.target}`,
        },
        ...(now !== 'NONE' && now !== 'IDLE'
          ? [
              {
                id: 'run-now',
                label: `Run current register step ${now}`,
                recommended: false,
                command: `/carapace run ${now}`,
              },
            ]
          : []),
        {
          id: 'audit',
          label: 'Run another audit',
          recommended: false,
          command: auditCommand,
        },
      ],
    }
  }

  if (isBatch) {
    return {
      stage: 'batch',
      recommendedNextPrompt: `/carapace run ${now}`,
      options: [
        {
          id: 'run-batch',
          label: `Execute or close active parallel batch ${now} across isolated worktrees (Recommended)`,
          recommended: true,
          command: `/carapace run ${now}`,
        },
        {
          id: 'verify-batch',
          label: 'Verify batch worktrees and execution-plan invariants',
          recommended: false,
          command: '/carapace verify',
        },
      ],
    }
  }

  if (now !== 'NONE' && now !== 'IDLE') {
    const nowRow = rows.find((row) => row.id === now)
    const summary = nowRow?.work ? nowRow.work.slice(0, 90) : now
    if (fanoutAnalysis?.mode === 'parallel-ready') {
      const parallelCmd = `/carapace run ${fanoutAnalysis.parallelIds.join(' ')} in parallel`
      return {
        stage: 'run',
        recommendedNextPrompt: parallelCmd,
        options: [
          {
            id: 'run-parallel',
            label: `Fan out disjoint steps (${fanoutAnalysis.parallelIds.join(', ')}) in parallel worktrees as a Batch: row (Recommended)`,
            recommended: true,
            command: parallelCmd,
          },
          {
            id: 'run-sequential',
            label: `Run only ${now} sequentially on the current branch`,
            recommended: false,
            command: `/carapace run ${now}`,
          },
          {
            id: 'audit',
            label: appProfile?.hasUi ? 'Audit screens & UI' : 'Audit backend, data & code',
            recommended: false,
            command: auditCommand,
          },
        ],
      }
    }
    if (fanoutAnalysis?.mode === 'after-now') {
      const prerequisite = fanoutAnalysis.prerequisiteId ?? now
      const ids = fanoutAnalysis.parallelIds.join(', ')
      const commands = fanoutAnalysis.parallelIds.join(' ')
      return {
        stage: 'run',
        recommendedNextPrompt: `/carapace run ${prerequisite}`,
        options: [
          {
            id: 'run-now',
            label: `Run ${prerequisite} first; ${ids} become fan-out ready after it closes (Recommended)`,
            recommended: true,
            command: `/carapace run ${prerequisite}`,
          },
          {
            id: 'fanout-after-now',
            label: `After ${prerequisite} closes, fan out ${ids} in parallel worktrees`,
            recommended: false,
            command: `/carapace run ${commands} in parallel`,
          },
          {
            id: 'audit',
            label: appProfile?.hasUi ? 'Audit screens & UI' : 'Audit backend, data & code',
            recommended: false,
            command: auditCommand,
          },
        ],
      }
    }
    if (fanoutAnalysis?.mode === 'hybrid') {
      return {
        stage: 'run',
        recommendedNextPrompt: `/carapace run ${now}`,
        options: [
          {
            id: 'run-hybrid',
            label: `Run shared prerequisite ${now} on main first, then fan out ${fanoutAnalysis.parallelIds.join(', ')} in parallel worktrees (Recommended)`,
            recommended: true,
            command: `/carapace run ${now}`,
          },
          {
            id: 'audit',
            label: appProfile?.hasUi ? 'Audit screens & UI' : 'Audit backend, data & code',
            recommended: false,
            command: auditCommand,
          },
        ],
      }
    }
    const phase = status.ticketPlan?.phase ?? null
    if (phase === 'executed') {
      return {
        stage: 'run',
        recommendedNextPrompt: `/carapace verify ${now}`,
        options: [
          {
            id: 'verify-now',
            label: `Verify ${now} against its plan and close the ticket (Recommended)`,
            recommended: true,
            command: `/carapace verify ${now}`,
          },
          {
            id: 'execute-now',
            label: `Re-execute ${now} if verification gaps remain`,
            recommended: false,
            command: `/carapace execute ${now}`,
          },
          {
            id: 'audit',
            label: appProfile?.hasUi ? 'Audit screens & UI' : 'Audit backend, data & code',
            recommended: false,
            command: auditCommand,
          },
        ],
      }
    }
    if (phase === 'approved') {
      return {
        stage: 'run',
        recommendedNextPrompt: `/carapace execute ${now}`,
        options: [
          {
            id: 'execute-now',
            label: `Execute ${now} against its approved plan: ${summary} (Recommended)`,
            recommended: true,
            command: `/carapace execute ${now}`,
          },
          {
            id: 'plan-now',
            label: `Revise the plan for ${now}`,
            recommended: false,
            command: `/carapace plan ${now}`,
          },
          {
            id: 'audit',
            label: appProfile?.hasUi ? 'Audit screens & UI' : 'Audit backend, data & code',
            recommended: false,
            command: auditCommand,
          },
        ],
      }
    }
    return {
      stage: 'run',
      recommendedNextPrompt: `/carapace plan ${now}`,
      options: [
        {
          id: 'plan-now',
          label: `${phase === 'planned' ? 'Review and approve plan for' : 'Plan'} ${now}: ${summary} (Recommended)`,
          recommended: true,
          command: `/carapace plan ${now}`,
        },
        {
          id: 'audit',
          label: appProfile?.hasUi ? 'Audit screens & UI' : 'Audit backend, data & code',
          recommended: false,
          command: auditCommand,
        },
        {
          id: 'plan',
          label: `Queue a new task in ${CANONICAL_PLAN_PATH}`,
          recommended: false,
          command: '/carapace plan',
        },
      ],
    }
  }

  const unqueuedAccepted = auditState?.unappliedAccepted?.find((entry) => !entry.trackedInRegister)
  if (unqueuedAccepted) {
    const cmd = `/carapace apply accepted findings for ${unqueuedAccepted.target}`
    return {
      stage: 'idle',
      recommendedNextPrompt: cmd,
      options: [
        {
          id: 'apply-accepted',
          label: `Queue and apply ${unqueuedAccepted.count} accepted finding(s) in ${unqueuedAccepted.target} (${unqueuedAccepted.audit} v${unqueuedAccepted.version}) (Recommended)`,
          recommended: true,
          command: cmd,
        },
        {
          id: 'audit',
          label: appProfile?.hasUi ? 'Audit screens & UI' : 'Audit backend, data & code',
          recommended: false,
          command: auditCommand,
        },
      ],
    }
  }

  const uiTargets = (auditState?.targets ?? []).filter((t) => t.audit === 'ui')
  const nonUiTargets = (auditState?.targets ?? []).filter((t) => t.audit === 'non-ui')
  const uiNeedsPostFixReaudit = uiTargets.some((t) => t.needsPostFixReaudit)
  const nonUiNeedsPostFixReaudit = nonUiTargets.some((t) => t.needsPostFixReaudit)
  const uiClean = uiTargets.length > 0 && uiTargets.every((t) => t.isClean)
  const nonUiClean = nonUiTargets.length > 0 && nonUiTargets.every((t) => t.isClean)
  const uiCleanSummary = uiTargets
    .map((t) => `${t.target} v${t.version}${t.commit ? ` @ ${t.commit}` : ''}`)
    .join(', ')
  const nonUiCleanSummary = nonUiTargets
    .map((t) => `${t.target} v${t.version}${t.commit ? ` @ ${t.commit}` : ''}`)
    .join(', ')

  const rawOptions = []
  if (appProfile?.hasUi && uiNeedsPostFixReaudit) {
    rawOptions.push({
      id: 'audit-ui',
      label: `Re-audit screens & UI to verify applied fixes (${uiCleanSummary})`,
      command: '/carapace audit screens and UI',
    })
  } else if (appProfile?.hasUi && !uiClean) {
    rawOptions.push({
      id: 'audit-ui',
      label: 'Audit screens & UI for rushed or inconsistent work',
      command: '/carapace audit screens and UI',
    })
  }
  if (nonUiNeedsPostFixReaudit) {
    rawOptions.push({
      id: 'audit-non-ui',
      label: `Re-audit backend, data & code to verify applied fixes (${nonUiCleanSummary})`,
      command: '/carapace audit backend, data, and code',
    })
  } else if (!nonUiClean) {
    rawOptions.push({
      id: 'audit-non-ui',
      label: 'Audit backend, data & code',
      command: '/carapace audit backend, data, and code',
    })
  }
  rawOptions.push({
    id: 'plan',
    label: `Plan and queue a new task in ${CANONICAL_PLAN_PATH}`,
    command: '/carapace plan',
  })
  for (const item of unorderedRows.slice(0, 2)) {
    const workPreview = item.work ? `: ${item.work.slice(0, 70)}` : ''
    rawOptions.push({
      id: `promote-${item.id.toLowerCase()}`,
      label: `Promote and run ${item.state} task ${item.id} once its trigger fires${workPreview}`,
      command: `/carapace run ${item.id}`,
    })
  }
  if (appProfile?.hasUi && uiClean) {
    rawOptions.push({
      id: 'reaudit-ui',
      label: `Re-audit screens & UI (${uiCleanSummary} verified clean, 0 open)`,
      command: '/carapace audit screens and UI',
    })
  }
  if (nonUiClean) {
    rawOptions.push({
      id: 'reaudit-non-ui',
      label: `Re-audit backend, data & code (${nonUiCleanSummary} verified clean, 0 open)`,
      command: '/carapace audit backend, data, and code',
    })
  }

  const options = rawOptions.map((opt, index) => ({
    ...opt,
    label: index === 0 ? `${opt.label} (Recommended)` : opt.label,
    recommended: index === 0,
  }))

  return {
    stage: 'idle',
    recommendedNextPrompt: options[0]?.command ?? '/carapace',
    options,
  }
}

// Mode flags (`--yolo`, `--discuss`, `--inline`, `--delegate`) are
// execution-mode instructions, not part of the request text. Each must appear as a
// standalone token; when both flags of a pair appear, the last one wins.
const YOLO_FLAGS_RE = /(?<=^|\s)(--yolo|--discuss)(?=\s|$)/gi
const INLINE_FLAGS_RE = /(?<=^|\s)(--inline|--delegate)(?=\s|$)/gi
const ALL_MODE_FLAGS_RE = /(?<=^|\s)(?:--yolo|--discuss|--inline|--delegate)(?=\s|$)/gi

export function parseYoloFlag(text) {
  if (typeof text !== 'string' || !text) return null
  let value = null
  for (const match of text.matchAll(YOLO_FLAGS_RE)) {
    value = match[1].toLowerCase() === '--yolo'
  }
  return value
}

export function parseInlineFlag(text) {
  if (typeof text !== 'string' || !text) return null
  let value = null
  for (const match of text.matchAll(INLINE_FLAGS_RE)) {
    value = match[1].toLowerCase() === '--inline'
  }
  return value
}

export function hasInlineFlag(text) {
  return parseInlineFlag(text) === true
}

function stripModeFlags(text) {
  return text.replace(ALL_MODE_FLAGS_RE, ' ').replace(/\s+/g, ' ').trim()
}

function normalizePromptInput(rawPrompt) {
  const text = (rawPrompt ?? '').trim()
  if (!text) return null
  const stripped = text.replace(/^\/carapace(?::carapace)?(?:\s+|$)/i, '').trim()
  if (!stripped) return null
  const commandText = stripped.replace(/^(?:proceed\s+with(?:out)?\b[^:]*:\s*)+/i, '').trim()
  const cleanCommand = stripModeFlags(commandText)
  if (!cleanCommand) return null
  return { stripped, cleanCommand }
}

function buildUninitializedGitSubdirConflict(outerGitRoot) {
  return {
    kind: 'uninitialized-git-subdirectory',
    message: `Target directory is not a git repository (.git is missing) and sits inside parent git repository ${outerGitRoot}. Running git or Carapace workflows here without initializing git first will traverse into ${outerGitRoot}.`,
    options: [
      {
        id: 'init-git-first',
        label: 'Initialize git repository and Carapace in this directory first (Recommended)',
        recommended: true,
        command: '/carapace setup',
      },
      {
        id: 'verify-only',
        label: 'Run read-only status check',
        recommended: false,
        command: '/carapace verify',
      },
    ],
  }
}

function buildLifecycleMigrationConflict(message) {
  return {
    kind: 'lifecycle-migration-needed',
    message,
    options: [
      {
        id: 'migrate-lifecycle',
        label: 'Migrate repository config, execution plan, and active plans to the current contract (Recommended)',
        recommended: true,
        command: '/carapace migrate',
      },
      {
        id: 'verify-only',
        label: 'Run read-only verification checks first',
        recommended: false,
        command: '/carapace verify',
      },
    ],
  }
}

const AUDIT_KEYWORDS_RE = /(?<![A-Za-z0-9_-])(?:re-?)?audit(?![A-Za-z0-9_-])/i
const UI_AUDIT_SCOPE_RE = /(?:(?<!non-)\bui\b|\b(?:screens?|layout|visual|frontend|rendered)\b)/i
const NON_UI_AUDIT_SCOPE_RE = /\b(?:backend|data|api|cli|code|non-?ui)\b/i
const PARALLEL_KEYWORDS_RE = /(?<![A-Za-z0-9_-])(?:parallel|fan[\s-]?out|batch|worktrees?)(?![A-Za-z0-9_-])/i
const DEV_SERVER_KEYWORDS_RE =
  /(?<![A-Za-z0-9_-])(?:dev server|serve|browser|capture|screenshot|rendered app)(?![A-Za-z0-9_-])/i
const JOURNEY_ACTION_RE =
  /^(?:(?:ui[\s-]+)?journey|user[\s-]+flow|(?:show|map|review)\s+(?:me\s+)?(?:the\s+)?(?:(?:ui|user)\s+)?flow|show\s+(?:me\s+)?what\s+(?:you|was|we)\s+built)\b/i
const UPDATE_PLAN_ACTION_RE =
  /^(?:update\s+(?:the\s+)?(?:execution\s+)?plan|lock\s+in\s+(?:the\s+)?(?:requirements\s+)?(?:from\s+)?what\s+we\s+discussed)(?:\s*[.!:]|\s*$|\s+(?:with|for|from)\b)/i

function hasRunnableNow(value) {
  return typeof value === 'string' && value.length > 0 && !RESERVED_TASK_IDS.has(value.toUpperCase())
}

function hasBypass(source, specificPattern) {
  return specificPattern.test(source) || /\bproceed\s+without\s*:/i.test(source)
}

function isBareTaskIdPrompt(command, knownIdSetUpper) {
  const body = command
    .replace(/\s+(?:in\s+parallel|parallel|in\s+worktrees?)$/i, '')
    .replace(/\.+$/, '')
    .trim()
  if (!body) return false
  const rawTokens = body.split(/(?:\s*,\s*|\s+)/).filter(Boolean)
  if (rawTokens.length === 0) return false
  const tokens = []
  let expectId = true
  for (const raw of rawTokens) {
    if (!expectId && /^and$/i.test(raw)) {
      expectId = true
      continue
    }
    const token = raw.replace(/^`([^`]+)`$/, '$1')
    if (!token) return false
    if (!knownIdSetUpper.has(token.toUpperCase()) && !isFallbackTaskId(token)) return false
    tokens.push(token)
    expectId = false
  }
  return tokens.length > 0 && !expectId
}

function extractFallbackTaskId(cleanCommand) {
  for (const raw of cleanCommand.split(/[\s,;]+/)) {
    const token = raw.replace(/^`([^`]+)`$/, '$1').replace(/[.?!:]+$/, '')
    if (isFallbackTaskId(token)) return token
  }
  return null
}

function extractFirstTaskIdFromCommand(cleanCommand, status) {
  const knownIds = []
  const knownByUpper = new Map()
  for (const row of [...(status?.rows ?? []), ...(status?.unorderedRows ?? [])]) {
    if (typeof row?.id !== 'string' || !row.id) continue
    const upper = row.id.toUpperCase()
    if (RESERVED_TASK_IDS.has(upper) || knownByUpper.has(upper)) continue
    knownByUpper.set(upper, row.id)
    knownIds.push(row.id)
  }
  const hits = []
  for (const id of knownIds) {
    const match = taskIdPattern(id, 'i').exec(cleanCommand)
    if (match) hits.push({ id, index: match.index })
  }
  if (hits.length > 0) {
    hits.sort((a, b) => a.index - b.index)
    return hits[0].id
  }
  const afterVerb = /^(?:plan|execute|verify|run|lock\s+in\s+(?:the\s+)?requirements?\s+(?:for\s+)?)\s+([^\s,;]+)/i.exec(cleanCommand)
  if (afterVerb) {
    const token = afterVerb[1].replace(/^`([^`]+)`$/, '$1').replace(/\.+$/, '')
    if (isFallbackTaskId(token)) return token
  }
  return null
}

export function parsePromptAction(rawPrompt, status = {}) {
  const normalized = normalizePromptInput(rawPrompt)
  if (!normalized) return { kind: 'menu', taskId: null }
  const { cleanCommand } = normalized

  const knownIdSetUpper = new Set()
  for (const row of [...(status?.rows ?? []), ...(status?.unorderedRows ?? [])]) {
    if (typeof row?.id !== 'string' || !row.id) continue
    const upper = row.id.toUpperCase()
    if (!RESERVED_TASK_IDS.has(upper)) knownIdSetUpper.add(upper)
  }
  const matchedId = extractFirstTaskIdFromCommand(cleanCommand, status)
  const fallbackNow = hasRunnableNow(status?.now) ? status.now : null

  if (/^help\b/i.test(cleanCommand)) {
    return { kind: 'help', taskId: null }
  }
  if (/^(?:(?:clean\s*up|prune)\s+(?:stale\s+)?worktrees?|worktree\s+cleanup)\b/i.test(cleanCommand)) {
    return { kind: 'cleanup', taskId: null }
  }
  if (/^pause\b/i.test(cleanCommand)) {
    return { kind: 'pause', taskId: matchedId ?? fallbackNow }
  }
  if (/^(?:sharpen|reframe)\b/i.test(cleanCommand)) {
    return { kind: 'sharpen', taskId: matchedId }
  }
  if (/^(?:challenge|interrogate|blast[\s-]+radius|what\s+could\s+this\s+break)\b/i.test(cleanCommand)) {
    return { kind: 'challenge', taskId: matchedId }
  }
  if (UPDATE_PLAN_ACTION_RE.test(cleanCommand)) {
    return { kind: 'update-plan', taskId: null }
  }
  if (/^(?:plan|lock\b.*\brequirements?)\b/i.test(cleanCommand)) {
    return { kind: 'plan', taskId: matchedId }
  }
  if (/^execute\b/i.test(cleanCommand)) {
    return { kind: 'execute', taskId: matchedId ?? fallbackNow }
  }
  if (/^verify\b/i.test(cleanCommand)) {
    if (matchedId) return { kind: 'verify', taskId: matchedId }
    return { kind: 'verify-repo', taskId: null }
  }
  if (/^(?:status|check)\b/i.test(cleanCommand)) {
    return { kind: 'verify-repo', taskId: null }
  }
  if (/^run\b/i.test(cleanCommand) || isBareTaskIdPrompt(cleanCommand, knownIdSetUpper)) {
    return { kind: 'run', taskId: matchedId ?? fallbackNow }
  }
  if (/^(?:unslop|clean\s+prose)\b/i.test(cleanCommand)) {
    return { kind: 'unslop', taskId: null }
  }
  if (JOURNEY_ACTION_RE.test(cleanCommand)) {
    return { kind: 'journey', taskId: matchedId ?? extractFallbackTaskId(cleanCommand) }
  }
  if (/^(?:setup|init|initialize|migrate)\b/i.test(cleanCommand)) {
    return { kind: 'setup', taskId: null }
  }
  if (/^(?:audit|re-?audit|reconcile|report)\b/i.test(cleanCommand)) {
    return { kind: 'audit', taskId: null }
  }
  if (/^(?:decide|verdicts?)\b/i.test(cleanCommand)) {
    return { kind: 'decide', taskId: null }
  }
  return { kind: 'prompt', taskId: matchedId }
}

export function evaluatePromptConflicts(status, rawPrompt) {
  const normalized = normalizePromptInput(rawPrompt)
  if (!normalized) return { hasConflict: false, conflicts: [], warnings: [] }
  const { stripped, cleanCommand } = normalized

  const conflicts = []
  const warnings = []
  const action = status?.action?.kind ? status.action : parsePromptAction(rawPrompt, status)
  const isSetup = /^(?:setup|init|initialize|migrate)\b/i.test(cleanCommand)
  const isVerifyOnly =
    action.kind === 'verify-repo' &&
    !/\b(?:run|execute|apply|fix|implement|build|add|refactor|create|update|change|remove|delete)\b/i.test(cleanCommand)
  const isReadOnlyAction =
    action.kind === 'help' ||
    action.kind === 'sharpen' ||
    action.kind === 'challenge' ||
    action.kind === 'pause' ||
    isVerifyOnly
  if (isReadOnlyAction) return { hasConflict: false, conflicts: [], warnings: [] }

  if (action.kind === 'journey') {
    const capabilities = status.capabilities?.values
    const bypassCapability = hasBypass(
      stripped,
      /\bproceed\s+without\s+(?:capability|engine|that\s+engine|uiAudit|devServer)\b/i,
    )
    if (
      capabilities &&
      !bypassCapability &&
      capabilities.uiAudit?.enabled === false &&
      capabilities.devServer?.enabled === false
    ) {
      conflicts.push({
        kind: 'capability-disabled',
        message:
          "uiAudit and devServer are disabled in this repository's capability profile. Set capabilities.uiAudit or capabilities.devServer to true in .execution-plan-integrity.json, then rerun; do not enable it silently.",
        options: [
          {
            id: 'verify-capability',
            label: 'Inspect state and the exact config key first (Recommended)',
            recommended: true,
            command: '/carapace verify',
          },
          {
            id: 'proceed-without-capability',
            label: 'Proceed without that engine (the requested action cannot run)',
            recommended: false,
            command: `/carapace proceed without capability: ${stripped}`,
          },
        ],
      })
    }
    return { hasConflict: conflicts.length > 0, conflicts, warnings: [] }
  }

  if (action.kind === 'cleanup' || action.kind === 'unslop') {
    if (status.gitState?.outerGitRoot) {
      conflicts.push(buildUninitializedGitSubdirConflict(status.gitState.outerGitRoot))
    }
    const bypassMigration = hasBypass(
      stripped,
      /\bproceed\s+without\s+(?:lifecycle\s+)?(?:migrating|migration)\b/i,
    )
    if (action.kind === 'unslop' && status.lifecycleMigration?.needed && !bypassMigration) {
      const reasons = status.lifecycleMigration.reasons.join('; ')
      conflicts.push(
        buildLifecycleMigrationConflict(
          `This repository has not been migrated to the current Carapace contract (${reasons}). Run /carapace migrate first before editing.`,
        ),
      )
    }
    return { hasConflict: conflicts.length > 0, conflicts, warnings: [] }
  }

  const activeNow = Boolean(status.initialized) && hasRunnableNow(status.now)
  if (activeNow && status.capabilities?.uncommittedChange?.changed === true) {
    const change = status.capabilities.uncommittedChange
    conflicts.push({
      kind: 'uncommitted-capability-change',
      message: `${change.configPath} has uncommitted capability changes (${change.changedFields.join(', ')}) while ${status.now} is active. Capability changes are maintainer decisions that must be committed (or reverted) in git before continuing; commit or revert the config change, then rerun /carapace.`,
      options: [
        {
          id: 'verify-capability-change',
          label: 'Inspect repository status and uncommitted capability changes before committing or reverting (Recommended)',
          recommended: true,
          command: '/carapace verify',
        },
        {
          id: 'open-menu',
          label: 'Open the Carapace status menu after committing or reverting the config change',
          recommended: false,
          command: '/carapace',
        },
      ],
    })
  }

  const knownIdSetUpper = new Set()
  for (const row of [...(status.rows ?? []), ...(status.unorderedRows ?? [])]) {
    if (typeof row?.id !== 'string' || !row.id) continue
    const upper = row.id.toUpperCase()
    if (!RESERVED_TASK_IDS.has(upper)) knownIdSetUpper.add(upper)
  }
  const mentionsKnownRow = (status.rows ?? []).some(
    (row) => typeof row?.id === 'string' && row.id && !RESERVED_TASK_IDS.has(row.id.toUpperCase()) && taskIdMatches(cleanCommand, row.id),
  )
  const mentionsKnownUnordered = (status.unorderedRows ?? []).some(
    (row) => typeof row?.id === 'string' && row.id && !RESERVED_TASK_IDS.has(row.id.toUpperCase()) && taskIdMatches(cleanCommand, row.id),
  )
  const mentionsKnownTask = mentionsKnownRow || mentionsKnownUnordered

  const capabilities = status.capabilities?.values
  const bypassCapability = hasBypass(
    stripped,
    /\bproceed\s+without\s+(?:capability|engine|that\s+engine|uiAudit|nonUiAudit|fanoutWorktrees|devServer|testGates)\b/i,
  )
  if (capabilities && !bypassCapability) {
    const needed = []
    const asksAudit = AUDIT_KEYWORDS_RE.test(cleanCommand)
    const asksUiAudit = asksAudit && UI_AUDIT_SCOPE_RE.test(cleanCommand)
    const asksNonUiAudit = asksAudit && NON_UI_AUDIT_SCOPE_RE.test(cleanCommand)
    if (asksUiAudit && capabilities.uiAudit?.enabled === false) needed.push('uiAudit')
    if (asksNonUiAudit && capabilities.nonUiAudit?.enabled === false) needed.push('nonUiAudit')
    if (
      asksAudit &&
      !asksUiAudit &&
      !asksNonUiAudit &&
      capabilities.uiAudit?.enabled === false &&
      capabilities.nonUiAudit?.enabled === false
    ) {
      needed.push('uiAudit', 'nonUiAudit')
    }
    if (
      action.kind !== 'cleanup' &&
      PARALLEL_KEYWORDS_RE.test(cleanCommand) &&
      capabilities.fanoutWorktrees?.enabled === false
    ) {
      needed.push('fanoutWorktrees')
    }
    if (DEV_SERVER_KEYWORDS_RE.test(cleanCommand) && capabilities.devServer?.enabled === false) {
      needed.push('devServer')
    }
    if (needed.length > 0) {
      const isBareBothAudits = needed.length === 2 && asksAudit && !asksUiAudit && !asksNonUiAudit
      const keysText = needed.map((key) => `capabilities.${key}`).join(isBareBothAudits ? ' or ' : ' and ')
      conflicts.push({
        kind: 'capability-disabled',
        message: `${needed.join(', ')} ${needed.length === 1 ? 'is' : 'are'} disabled in this repository's capability profile. Set ${keysText} to true in .execution-plan-integrity.json, then rerun; do not enable it silently.`,
        options: [
          {
            id: 'verify-capability',
            label: 'Inspect state and the exact config key first (Recommended)',
            recommended: true,
            command: '/carapace verify',
          },
          {
            id: 'proceed-without-capability',
            label: 'Proceed without that engine (the requested action cannot run)',
            recommended: false,
            command: `/carapace proceed without capability: ${stripped}`,
          },
        ],
      })
    }
  }

  if (status.gitState?.outerGitRoot && !isSetup) {
    conflicts.push(buildUninitializedGitSubdirConflict(status.gitState.outerGitRoot))
  }

  if (status.legacyCanonical && !isSetup) {
    conflicts.push({
      kind: 'legacy-canonical-path',
      message: `${status.legacyCanonical} is configured as canonical, but Carapace requires ${CANONICAL_PLAN_PATH}. Migrate ${status.legacyCanonical} into ${CANONICAL_PLAN_PATH} first so plan terminology stays unified.`,
      options: [
        {
          id: 'migrate-canonical-path',
          label: `Migrate ${status.legacyCanonical} to ${CANONICAL_PLAN_PATH} first (Recommended)`,
          recommended: true,
          command: '/carapace setup',
        },
        {
          id: 'verify-only',
          label: 'Run verification checks',
          recommended: false,
          command: '/carapace verify',
        },
      ],
    })
  }

  const bypassMigration = hasBypass(
    stripped,
    /\bproceed\s+without\s+(?:migrating|migration|queue\s+migration)\b/i,
  )
  if (status.unmigratedNow && !isSetup && !bypassMigration) {
    conflicts.push({
      kind: 'unmigrated-queue',
      message: `${CANONICAL_PLAN_PATH} contains an unmigrated live queue row (${status.unmigratedNow}) outside the canonical register.`,
      options: [
        {
          id: 'migrate-first',
          label: `Migrate ${status.unmigratedNow} into the canonical register first, then proceed (Recommended)`,
          recommended: true,
          command: '/carapace setup',
        },
        {
          id: 'proceed-anyway',
          label: 'Proceed without migrating the outside table',
          recommended: false,
          command: `/carapace proceed without migrating: ${stripped}`,
        },
      ],
    })
  }

  const bypassLifecycleMigration = hasBypass(
    stripped,
    /\bproceed\s+without\s+(?:lifecycle\s+)?(?:migrating|migration)\b/i,
  )
  if (status.lifecycleMigration?.needed && !isSetup && !bypassLifecycleMigration) {
    const reasons = status.lifecycleMigration.reasons.join('; ')
    conflicts.push(
      buildLifecycleMigrationConflict(
        `This repository has not been migrated to the current Carapace contract (${reasons}). Run /carapace migrate first so config, canonical plan structure, workflow defaults (yolo: false, inline: true), and plan phases are up to date before running tickets.`,
      ),
    )
  }

  if (status.interruptedSteps?.length > 0) {
    const step = status.interruptedSteps[0]
    const targetsStep =
      taskIdMatches(cleanCommand, step.id) ||
      (typeof action.taskId === 'string' && action.taskId.toUpperCase() === step.id.toUpperCase())
    if (!targetsStep) {
      conflicts.push({
        kind: 'interrupted-step',
        message: `Step ${step.id} already has closure artifacts on disk (${step.files.join(', ')}) while its register row is still ${step.state}. Starting other work now would leave the register and proofs out of sync.`,
        options: [
          {
            id: 'finish-interrupted',
            label: `Finish closing ${step.id} and advance NOW first, then run your request (Recommended)`,
            recommended: true,
            command: `/carapace run ${step.id}`,
          },
          {
            id: 'inspect-interrupted',
            label: `Inspect ${step.id} closure artifacts before deciding`,
            recommended: false,
            command: '/carapace verify',
          },
        ],
      })
    }
  }

  const extraWorktrees = (status.gitState?.worktrees ?? []).length > 1
  const targetsActiveNow =
    hasRunnableNow(status.now) &&
    (taskIdMatches(cleanCommand, status.now) ||
      (typeof action.taskId === 'string' && action.taskId.toUpperCase() === status.now.toUpperCase()))
  if ((status.isBatch || extraWorktrees) && !targetsActiveNow) {
    const asksMutation =
      /\b(?:run|execute|apply|fix|implement|build|add|refactor|create)\b/i.test(cleanCommand) ||
      isBareTaskIdPrompt(cleanCommand, knownIdSetUpper)
    if (asksMutation) {
      if (hasRunnableNow(status.now)) {
        conflicts.push({
          kind: 'active-batch-worktrees',
          message: `Batch ${status.now} or linked git worktrees are currently active. Mutating main or starting unrelated work before active worktrees are verified, merged, and closed risks merge conflicts and invalidates the batch base commit.`,
          options: [
            {
              id: 'finish-batch',
              label: `Verify, merge, and close ${status.now} first, then run your request (Recommended)`,
              recommended: true,
              command: `/carapace run ${status.now}`,
            },
            {
              id: 'inspect-batch',
              label: 'Inspect active worktrees and batch status',
              recommended: false,
              command: '/carapace verify',
            },
          ],
        })
      } else {
        conflicts.push({
          kind: 'active-batch-worktrees',
          message: `Linked git worktrees are currently active while NOW is ${status.now ?? 'unset'}. Mutating main or starting unrelated work before active worktrees are verified, merged, and removed risks merge conflicts.`,
          options: [
            {
              id: 'inspect-worktrees',
              label: 'Inspect active worktrees and repository status before merging or removing them (Recommended)',
              recommended: true,
              command: '/carapace verify',
            },
            {
              id: 'open-menu',
              label: 'Open the Carapace status menu',
              recommended: false,
              command: '/carapace',
            },
          ],
        })
      }
    }
  }

  if (status.auditState?.unreconciled?.length > 0) {
    const item = status.auditState.unreconciled[0]
    const bypassReconcile = hasBypass(
      stripped,
      /\bproceed\s+with(?:out)?\s+(?:shared\s+)?(?:reconcil(?:iation|ing)|single-app)\b/i,
    )
    const asksDecideOrFix =
      /\b(?:decide|verdicts?|run|apply|fix|implement|build|execute)\b/i.test(cleanCommand) &&
      !/\breconcile\b/i.test(cleanCommand)
    if (asksDecideOrFix && !bypassReconcile) {
      conflicts.push({
        kind: 'unreconciled-multi-app-audit',
        message: `Multiple apps (${item.apps.join(', ')}) have unreconciled ${item.audit} audit rounds. Deciding or fixing one app before reconciling docs/audit/${item.audit}/shared/ risks fixing shared code twice in incompatible ways.`,
        options: [
          {
            id: 'reconcile-first',
            label: `Reconcile shared findings into docs/audit/${item.audit}/shared/ first, then record verdicts (Recommended)`,
            recommended: true,
            command: '/carapace reconcile shared findings',
          },
          {
            id: 'proceed-single-app',
            label: 'Proceed with single-app verdicts without shared reconciliation',
            recommended: false,
            command: `/carapace proceed without reconciliation: ${stripped}`,
          },
        ],
      })
    }
  }

  if (status.auditState?.undecided?.length > 0) {
    const item = status.auditState.undecided[0]
    const totalOpen = item.openCount + item.triggeredCount + item.openReopens.length
    const bypassVerdicts = hasBypass(
      stripped,
      /\bproceed\s+without\s+(?:recording\s+)?verdicts?\b/i,
    )
    const asksApplyOrNewAudit =
      action.kind !== 'update-plan' &&
      action.kind !== 'plan' &&
      /\b(?:run|apply|fix|implement|build|execute|audit)\b/i.test(cleanCommand) &&
      !/\b(?:decide|verdicts?)\b/i.test(cleanCommand)
    if (asksApplyOrNewAudit && !bypassVerdicts) {
      conflicts.push({
        kind: 'undecided-audit-findings',
        message: `${item.target} (${item.audit} v${item.version}) still has ${totalOpen} undecided finding(s)/reopen proposal(s). Applying fixes or starting a new audit round before recording v${item.version} verdicts breaks audit continuity.`,
        options: [
          {
            id: 'decide-first',
            label: `Record verdicts for ${item.target} (${item.audit} v${item.version}) first (Recommended)`,
            recommended: true,
            command: `/carapace decide ${item.target}`,
          },
          {
            id: 'proceed-anyway',
            label: 'Proceed with your request without recording verdicts first',
            recommended: false,
            command: `/carapace proceed without verdicts: ${stripped}`,
          },
        ],
      })
    }
  } else if (
    action.kind === 'decide' &&
    !(status.auditState?.unreconciled?.length > 0)
  ) {
    const fallbackOptions =
      status.options?.length > 0
        ? status.options
        : [
            {
              id: 'audit',
              label: 'Run an audit first (Recommended)',
              recommended: true,
              command: '/carapace audit',
            },
          ]
    conflicts.push({
      kind: 'no-undecided-findings',
      message: 'No open audit findings or reopen proposals are awaiting verdicts in docs/audit/.',
      options: fallbackOptions,
    })
  }

  const isBareRunOrExecute = /^(?:run|execute)$/i.test(cleanCommand)
  const asksRunOrExecuteUnknown = !isBareRunOrExecute && /^(?:run|execute)\b/i.test(cleanCommand) && !mentionsKnownTask
  const isBareUnknownTaskId = isBareTaskIdPrompt(cleanCommand, knownIdSetUpper) && !mentionsKnownTask
  const noActiveNowTask =
    Boolean(status.initialized) &&
    (status.now === 'IDLE' || status.now === 'NONE') &&
    !(status.auditState?.undecided?.length > 0) &&
    !(status.auditState?.unreconciled?.length > 0) &&
    ((isBareRunOrExecute && !(status.auditState?.unappliedAccepted?.length > 0)) ||
      asksRunOrExecuteUnknown ||
      isBareUnknownTaskId)
  if (noActiveNowTask) {
    conflicts.push({
      kind: 'no-active-now-task',
      message: `NOW is currently ${status.now} in ${CANONICAL_PLAN_PATH}; there is no active NOW task to execute until a DEFERRED item is promoted or a new task is planned.`,
      options: status.options ?? [],
    })
  }

  const asksParallel = action.kind !== 'cleanup' && PARALLEL_KEYWORDS_RE.test(cleanCommand)
  if (asksParallel && status.fanoutAnalysis?.mode === 'hybrid') {
    conflicts.push({
      kind: 'shared-prerequisite-before-fanout',
      message: `Current step ${status.now} touches shared paths (${status.fanoutAnalysis.sharedReason}). Running it inside parallel worktrees would fail disjoint ownership (fanout.mjs owns).`,
      options: [
        {
          id: 'run-hybrid',
          label: `Run shared prerequisite ${status.now} on main first, then fan out ${status.fanoutAnalysis.parallelIds.join(', ')} in parallel worktrees (Recommended)`,
          recommended: true,
          command: `/carapace run ${status.now}`,
        },
        {
          id: 'run-sequential',
          label: 'Run all steps sequentially on the current branch',
          recommended: false,
          command: `/carapace run ${status.now}`,
        },
      ],
    })
  }

  if (asksParallel && status.fanoutAnalysis?.mode === 'after-now') {
    const prerequisite = status.fanoutAnalysis.prerequisiteId ?? status.now
    conflicts.push({
      kind: 'sequential-prerequisite-before-fanout',
      message: `${prerequisite} is still NOW and is not part of the parallel slice. Close it first; only then are ${status.fanoutAnalysis.parallelIds.join(', ')} fan-out ready.`,
      options: [
        {
          id: 'run-prerequisite',
          label: `Run ${prerequisite} on main first, then fan out ${status.fanoutAnalysis.parallelIds.join(', ')} (Recommended)`,
          recommended: true,
          command: `/carapace run ${prerequisite}`,
        },
        {
          id: 'verify-prerequisite',
          label: 'Inspect the register and worktree state before deciding',
          recommended: false,
          command: '/carapace verify',
        },
      ],
    })
  }

  if (asksParallel && status.fanoutAnalysis?.mode === 'sequential') {
    conflicts.push({
      kind: 'parallel-not-ready',
      message: 'The active register slice is sequential-only (steps overlap, lack explicit disjoint paths, or hit an intervening gate) and cannot safely fan out into parallel worktrees.',
      options: hasRunnableNow(status.now)
        ? [
            {
              id: 'run-sequential',
              label: `Run ${status.now} sequentially on the current branch (Recommended)`,
              recommended: true,
              command: `/carapace run ${status.now}`,
            },
            {
              id: 'verify-fanout',
              label: 'Inspect register state before planning parallel work',
              recommended: false,
              command: '/carapace verify',
            },
          ]
        : [
            {
              id: 'verify-fanout',
              label: 'Inspect register state before planning parallel work (Recommended)',
              recommended: true,
              command: '/carapace verify',
            },
          ],
    })
  }

  if (asksParallel && status.fanoutAnalysis?.mode === 'idle') {
    conflicts.push({
      kind: 'parallel-not-ready',
      message: `NOW is ${status.now ?? 'IDLE'} (fan-out mode: idle); there are no active register steps to fan out in parallel worktrees.`,
      options:
        status.options?.length > 0
          ? status.options
          : [
              {
                id: 'verify-fanout',
                label: 'Inspect register state before planning work (Recommended)',
                recommended: true,
                command: '/carapace verify',
              },
            ],
    })
  }

  const reqTask = hasRunnableNow(status.requirements?.taskId)
    ? status.requirements.taskId
    : hasRunnableNow(status.now)
      ? status.now
      : null
  const planTask = action.taskId ?? reqTask
  const ticketPlan = status.ticketPlan

  const doneRow =
    ['plan', 'run', 'execute', 'verify'].includes(action.kind) &&
    typeof action.taskId === 'string' &&
    action.taskId
      ? (status.rows ?? []).find(
          (row) =>
            row?.state === 'DONE' &&
            typeof row.id === 'string' &&
            row.id.toUpperCase() === action.taskId.toUpperCase(),
        ) ?? null
      : null
  const isTaskAlreadyDone = Boolean(doneRow)
  if (doneRow) {
    conflicts.push({
      kind: 'task-already-done',
      message: `${doneRow.id} is already DONE in ${CANONICAL_PLAN_PATH}. Never reopen a DONE ticket or rewrite its closure proof; create a new follow-up ticket instead.`,
      options: [
        {
          id: 'plan-followup',
          label: 'Create a new follow-up ticket (/carapace plan) (Recommended)',
          recommended: true,
          command: '/carapace plan',
        },
        {
          id: 'verify-repo',
          label: 'Run read-only repository-wide checks (/carapace verify)',
          recommended: false,
          command: '/carapace verify',
        },
      ],
    })
  }

  if (
    ticketPlan &&
    ticketPlan.decisions?.issues?.length > 0 &&
    ['plan', 'execute', 'verify', 'run'].includes(action.kind)
  ) {
    warnings.push({
      kind: 'plan-decision-recommendation',
      message: `${ticketPlan.path ?? planTask} has decision recommendation issue(s): ${ticketPlan.decisions.issues.map((i) => i.message).join(' ')}`,
    })
  }

  if (action.kind === 'execute' && planTask && !noActiveNowTask && !isTaskAlreadyDone) {
    const phase = ticketPlan?.phase ?? null
    const canExecute =
      phase === 'approved' ||
      (phase === 'executed' && ticketPlan?.hasOpenVerifyGaps === true)
    if (!canExecute) {
      const options =
        phase === 'executed'
          ? [
              {
                id: 'verify-ticket',
                label: `Verify ${planTask} against its plan and close the ticket (Recommended)`,
                recommended: true,
                command: `/carapace verify ${planTask}`,
              },
              {
                id: 'replan-ticket',
                label: `Revise the plan for ${planTask}`,
                recommended: false,
                command: `/carapace plan ${planTask}`,
              },
            ]
          : [
              {
                id: 'plan-ticket',
                label: `Plan and approve ${planTask} before executing (Recommended)`,
                recommended: true,
                command: `/carapace plan ${planTask}`,
              },
              {
                id: 'inspect-plan',
                label: 'Inspect repository status and current plan documents',
                recommended: false,
                command: '/carapace verify',
              },
            ]
      conflicts.push({
        kind: 'execute-phase-not-approved',
        message: `${planTask} cannot be executed because its plan phase is ${phase ?? 'missing'} (expected 'approved' or 'executed' with open verify gaps).`,
        options,
      })
    }
  }

  if (action.kind === 'verify' && planTask && !noActiveNowTask && !isTaskAlreadyDone) {
    const phase = ticketPlan?.phase ?? null
    if (phase !== 'executed') {
      const options =
        phase === 'approved'
          ? [
              {
                id: 'execute-first',
                label: `Execute ${planTask} against its approved plan before verifying (Recommended)`,
                recommended: true,
                command: `/carapace execute ${planTask}`,
              },
              {
                id: 'verify-repo',
                label: 'Run read-only repository-wide checks instead',
                recommended: false,
                command: '/carapace verify',
              },
            ]
          : phase === 'verified'
            ? [
                {
                  id: 'verify-repo',
                  label: 'Run read-only repository-wide checks (Recommended)',
                  recommended: true,
                  command: '/carapace verify',
                },
                {
                  id: 'open-menu',
                  label: 'Open the Carapace status menu',
                  recommended: false,
                  command: '/carapace',
                },
              ]
            : [
                {
                  id: 'plan-first',
                  label: `Plan and approve ${planTask} first (Recommended)`,
                  recommended: true,
                  command: `/carapace plan ${planTask}`,
                },
                {
                  id: 'verify-repo',
                  label: 'Run read-only repository-wide checks instead',
                  recommended: false,
                  command: '/carapace verify',
                },
              ]
      conflicts.push({
        kind: 'verify-phase-not-executed',
        message: `${planTask} cannot be verified because its plan phase is ${phase ?? 'missing'} (expected 'executed').`,
        options,
      })
    } else if (
      (ticketPlan?.discoveries?.unclassified ?? 0) > 0 ||
      (ticketPlan?.discoveries?.open ?? 0) > 0
    ) {
      const parts = []
      if (ticketPlan.discoveries.unclassified > 0) parts.push(`${ticketPlan.discoveries.unclassified} unclassified`)
      if (ticketPlan.discoveries.open > 0) parts.push(`${ticketPlan.discoveries.open} unresolved`)
      conflicts.push({
        kind: 'unresolved-discoveries',
        message: `${planTask} cannot pass verify while ${ticketPlan.path ?? 'its plan'} has ${parts.join(' and ')} discovery entry(ies) in Discoveries.`,
        options: [
          {
            id: 'resolve-discoveries',
            label: `Classify and resolve open discoveries for ${planTask} in execute first (Recommended)`,
            recommended: true,
            command: `/carapace execute ${planTask}`,
          },
          {
            id: 'replan-discoveries',
            label: `Re-plan ${planTask} if a discovery requires an amendment or rethink`,
            recommended: false,
            command: `/carapace plan ${planTask}`,
          },
        ],
      })
    }
  }

  const isLockOrPreempt = /^(?:lock|preempt|plan)\b/i.test(cleanCommand)
  const asksRunTask =
    !isLockOrPreempt &&
    action.kind !== 'execute' &&
    action.kind !== 'verify' &&
    (/^(?:run)\b/i.test(cleanCommand) ||
      (mentionsKnownTask && /(?<![A-Za-z0-9_-])(?:run)(?![A-Za-z0-9_-])/i.test(cleanCommand)) ||
      isBareTaskIdPrompt(cleanCommand, knownIdSetUpper))
  if (reqTask && !noActiveNowTask && !isTaskAlreadyDone && asksRunTask && status.requirements && status.requirements.status !== 'LOCKED') {
    const entry = {
      kind: 'requirements-not-locked',
      message: `${reqTask} has no locked requirements authority (status: ${status.requirements.status}). ${status.requirements.note ?? ''}`,
      options: [
        {
          id: 'plan-requirements',
          label: `Plan and approve ${reqTask} (locks its requirements) first (Recommended)`,
          recommended: true,
          command: `/carapace plan ${reqTask}`,
        },
        {
          id: 'inspect-authority',
          label: 'Inspect the current authority documents before deciding',
          recommended: false,
          command: '/carapace verify',
        },
      ],
    }
    if (status.gate?.yolo === false) conflicts.push(entry)
    else warnings.push({ ...entry, message: `${entry.message} Yolo will auto-approve the plan and proceed.` })
  }

  const isLifecycleCommand =
    action.kind === 'cleanup' ||
    action.kind === 'pause' ||
    action.kind === 'update-plan' ||
    /^(?:run|execute|setup|init|initialize|migrate|audit|re-?audit|reconcile|decide|verdicts?|verify|check|status|advise|next|prompt|plan|report|yolo|lock|requirements|preempt|promote|proceed\s+without|apply\s+accepted\s+findings)\b/i.test(
      cleanCommand,
    )
  if (activeNow && !mentionsKnownTask && !isLifecycleCommand) {
    conflicts.push({
      kind: 'active-now-task',
      message: `${status.now} is currently NOW in ${CANONICAL_PLAN_PATH}, and the canonical register allows only one NOW task at a time.`,
      options: [
        {
          id: 'queue-after-now',
          label: `Queue your new task after ${status.now} and finish ${status.now} first (Recommended)`,
          recommended: true,
          command: `/carapace run ${status.now}`,
        },
        {
          id: 'preempt-now',
          label: `Preempt ${status.now} (move ${status.now} to QUEUED and make your new task NOW)`,
          recommended: false,
          command: `/carapace preempt ${status.now}: ${stripped}`,
        },
      ],
    })
  }

  return {
    hasConflict: conflicts.length > 0,
    conflicts,
    warnings,
  }
}

export function optionCapability(command) {
  if (typeof command !== 'string') return null
  if (/\b(?:(?:clean\s*up|prune)\s+(?:stale\s+)?worktrees?|worktree\s+cleanup)\b/i.test(command)) return null
  if (AUDIT_KEYWORDS_RE.test(command) && UI_AUDIT_SCOPE_RE.test(command)) return 'uiAudit'
  if (AUDIT_KEYWORDS_RE.test(command) && NON_UI_AUDIT_SCOPE_RE.test(command)) return 'nonUiAudit'
  if (PARALLEL_KEYWORDS_RE.test(command)) return 'fanoutWorktrees'
  if (DEV_SERVER_KEYWORDS_RE.test(command)) return 'devServer'
  return null
}

export { buildStageAndOptions }
