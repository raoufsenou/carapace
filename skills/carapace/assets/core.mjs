import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runChecks } from '../../app-slop-audit/assets/checker/check-records.mjs'
import {
  CANONICAL_PLAN_PATH,
  checkCanonicalStructure,
  checkExecutionProject,
  readConfigObject,
} from '../../execution-plan-integrity/assets/checker/check-execution-plan.mjs'
import {
  DONE_WORK_WORD_LIMIT,
  REGISTER_END,
  REGISTER_START,
} from '../../execution-plan-integrity/assets/checker/execution-register.mjs'
import {
  DEFAULT_CONFIG,
  DEFAULT_PROOF_DIR,
  resolveAgents,
  resolveCapabilities,
  resolveWorkflow,
  safeRelative,
} from './config.mjs'
import { renderBar } from './render.mjs'
import { parseRegisterStatus } from './register.mjs'
import { inspectAuditState } from './audit.mjs'
import { detectAppProfile } from './app-profile.mjs'
import { auditWorktrees, detectUncommittedCapabilityChange, readGitState } from './git.mjs'
import { detectInterruptedSteps } from './proofs.mjs'
import {
  buildStageAndOptions,
  evaluatePromptConflicts,
  optionCapability,
  parseInlineFlag,
  parsePromptAction,
  parseYoloFlag,
} from './prompt.mjs'
import {
  detectLegacyDesignDocs,
  emptyRequirements,
  emptyTicketPlan,
  loadDesignDocs,
  readRequirementsBrief,
  readTicketPlan,
  targetTaskIds,
} from './requirements.mjs'

function emptyLifecycleMigration() {
  return {
    needed: false,
    missingWorkflow: false,
    missingDesignRole: false,
    legacyDesignDocs: [],
    hasLegacyAgentsTiers: false,
    legacyOpenTasks: [],
    bloatedDoneTasks: [],
    canonicalIssues: [],
    reasons: [],
  }
}

function findLegacyOpenTasks(markdown) {
  if (!markdown) return []
  const start = markdown.indexOf(REGISTER_START)
  const end = markdown.indexOf(REGISTER_END)
  if (start === -1 || end === -1 || end <= start) return []
  const block = markdown.slice(start + REGISTER_START.length, end)
  const ids = []
  const seen = new Set()
  const stripCode = (value) => (value ?? '').trim().replace(/^`+|`+$/g, '').trim()
  for (const raw of block.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line.startsWith('|') || !line.endsWith('|')) continue
    const cells = line.slice(1, -1).split('|').map((c) => c.trim())
    if (cells.length < 5) continue
    const isOrdered = /^\d+$/.test(cells[0])
    const id = stripCode(isOrdered ? cells[1] : cells[0])
    const state = stripCode(isOrdered ? cells[3] : cells[2])
    if (id && state === 'OPEN' && !seen.has(id)) {
      seen.add(id)
      ids.push(id)
    }
  }
  return ids
}

function detectLifecycleMigration({
  config,
  root,
  canonical = CANONICAL_PLAN_PATH,
  canonicalText = '',
  rows = [],
  unorderedRows = [],
  docs = null,
}) {
  const missingWorkflow = !(
    config?.workflow &&
    typeof config.workflow === 'object' &&
    !Array.isArray(config.workflow)
  )
  const missingDesignRole = !Array.isArray(config?.roles?.design) || config.roles.design.length === 0
  const legacyDesignDocs = detectLegacyDesignDocs({
    root,
    roles: config?.roles ?? {},
    rows,
    unorderedRows,
    docs,
  })
  const hasLegacyAgentsTiers = Boolean(
    config?.agents &&
      typeof config.agents === 'object' &&
      !Array.isArray(config.agents) &&
      Object.prototype.hasOwnProperty.call(config.agents, 'tiers'),
  )
  const legacyOpenTasks = findLegacyOpenTasks(canonicalText)
  const bloatedDoneTasks = rows
    .filter((row) => row.state === 'DONE' && (row.work ?? '').split(/\s+/).filter(Boolean).length > DONE_WORK_WORD_LIMIT)
    .map((row) => row.id)
  const canonicalIssues = canonicalText ? checkCanonicalStructure(canonicalText, canonical) : []

  const reasons = []
  if (missingWorkflow) reasons.push('missing workflow block in .execution-plan-integrity.json')
  if (missingDesignRole) reasons.push('missing roles.design glob in .execution-plan-integrity.json')
  if (hasLegacyAgentsTiers) reasons.push('removed agents.tiers block in .execution-plan-integrity.json')
  if (legacyOpenTasks.length > 0) {
    reasons.push(`removed OPEN state on register row(s) (${legacyOpenTasks.join(', ')})`)
  }
  if (bloatedDoneTasks.length > 0) {
    reasons.push(`DONE row(s) exceeding ${DONE_WORK_WORD_LIMIT}-word Work limit (${bloatedDoneTasks.join(', ')})`)
  }
  if (canonicalIssues.length > 0) {
    reasons.push(`non-canonical ${canonical} structure (${canonicalIssues.length} issue(s))`)
  }
  if (legacyDesignDocs.length > 0) {
    reasons.push(
      `legacy design doc(s) without Phase: line (${legacyDesignDocs.map((d) => `${d.taskId}: ${d.path}`).join(', ')})`,
    )
  }
  return {
    needed: reasons.length > 0,
    missingWorkflow,
    missingDesignRole,
    legacyDesignDocs,
    hasLegacyAgentsTiers,
    legacyOpenTasks,
    bloatedDoneTasks,
    canonicalIssues,
    reasons,
  }
}

function applyOptionCapabilities(rawOptions, recommendedNextPrompt, capabilities) {
  const options = rawOptions.map((option) => {
    const key = optionCapability(option.command)
    return key && capabilities.values[key]?.enabled === false
      ? { ...option, disabled: true, reason: `capabilities.${key} is disabled` }
      : { ...option }
  })
  let recommended = recommendedNextPrompt
  if (options.find((option) => option.recommended)?.disabled) {
    const firstEnabled = options.find((option) => !option.disabled)
    for (const option of options) {
      const isNext = option === firstEnabled
      option.recommended = isNext
      const baseLabel = option.label.replace(/\s+\(Recommended\)\s*$/i, '')
      option.label = isNext ? `${baseLabel} (Recommended)` : baseLabel
    }
    recommended = firstEnabled?.command ?? '/carapace'
  }
  return { options, recommendedNextPrompt: recommended }
}

function buildGate(workflow, { yolo, inline, prompt }) {
  const flagYolo = typeof yolo === 'boolean' ? yolo : parseYoloFlag(prompt)
  const flagInline = typeof inline === 'boolean' ? inline : parseInlineFlag(prompt)
  return {
    yolo: flagYolo !== null ? flagYolo : workflow.yolo.value,
    yoloSource: flagYolo !== null ? 'flag' : workflow.yolo.source,
    inline: flagInline !== null ? flagInline : workflow.inline.value,
    inlineSource: flagInline !== null ? 'flag' : workflow.inline.source,
    maxVerifyRetries: workflow.maxVerifyRetries.value,
    maxRethinks: workflow.maxRethinks.value,
  }
}

export function readCarapaceStatus({
  root = process.cwd(),
  configPath = DEFAULT_CONFIG,
  prompt = null,
  check = false,
  yolo = undefined,
  inline = undefined,
} = {}) {
  const relConfig = safeRelative(configPath)
  if (!relConfig) throw new Error('Config path must be a non-empty repository-relative path.')
  const absConfig = join(root, relConfig)
  const detectedAppProfile = detectAppProfile(root)
  const rawGitState = readGitState(root)

  if (!existsSync(absConfig)) {
    const gitState = { ...rawGitState, worktreeAudit: auditWorktrees(root, rawGitState, []) }
    const workflow = resolveWorkflow({})
    const gate = buildGate(workflow, { yolo, inline, prompt })
    const legacyPlanCandidate = ['PLAN.md', 'docs/PLAN.md'].find((p) => existsSync(join(root, p))) ?? null
    const auditState = inspectAuditState(root, [], gitState.headCommit)
    const base = {
      initialized: false,
      legacyCanonical: legacyPlanCandidate,
      now: 'SETUP',
      label: 'SETUP',
      isBatch: false,
      done: 0,
      total: 0,
      pct: 0,
      bar: renderBar(0, 0),
      nextPrompt: '/carapace setup',
      auditState,
      interruptedSteps: [],
      appProfile: detectedAppProfile,
      gitState,
      capabilities: {
        ...resolveCapabilities({}, detectedAppProfile, rawGitState),
        uncommittedChange: {
          changed: false,
          configPath: relConfig,
          headProfile: null,
          currentProfile: null,
          changedFields: [],
        },
      },
      agents: resolveAgents({}),
      workflow,
      lifecycleMigration: emptyLifecycleMigration(),
      requirements: emptyRequirements(),
      ticketPlan: emptyTicketPlan(),
    }
    const { stage, options } = buildStageAndOptions(base)
    const action = parsePromptAction(prompt, base)
    const preflight = evaluatePromptConflicts({ ...base, stage, options, gate, action }, prompt)
    const result = { ...base, stage, options, action, preflight, gate }
    if (check) {
      result.ok = false
      result.checkFindings = [`Missing execution-plan config: ${relConfig}`]
    }
    return result
  }

  const config = readConfigObject(root, relConfig)
  const capabilities = resolveCapabilities(config, detectedAppProfile, rawGitState)
  capabilities.uncommittedChange = detectUncommittedCapabilityChange(root, relConfig, config, rawGitState)
  const agents = resolveAgents(config)
  const workflow = resolveWorkflow(config)
  const gate = buildGate(workflow, { yolo, inline, prompt })
  const canonical = safeRelative(config?.canonical)
  if (!canonical) throw new Error(`Invalid canonical path in ${relConfig}`)
  const legacyCanonical = canonical !== CANONICAL_PLAN_PATH ? canonical : null
  const proofDir = safeRelative(config?.completionProofs?.directory ?? DEFAULT_PROOF_DIR) ?? DEFAULT_PROOF_DIR
  const absCanonical = join(root, canonical)
  if (!existsSync(absCanonical)) {
    const gitState = { ...rawGitState, worktreeAudit: auditWorktrees(root, rawGitState, []) }
    const auditState = inspectAuditState(root, [], gitState.headCommit)
    const base = {
      initialized: false,
      legacyCanonical,
      now: 'SETUP',
      label: 'SETUP',
      isBatch: false,
      done: 0,
      total: 0,
      pct: 0,
      bar: renderBar(0, 0),
      nextPrompt: '/carapace setup',
      auditState,
      interruptedSteps: [],
      appProfile: detectedAppProfile,
      gitState,
      capabilities,
      agents,
      workflow,
      lifecycleMigration: emptyLifecycleMigration(),
      requirements: emptyRequirements(),
      ticketPlan: emptyTicketPlan(),
    }
    const { stage, recommendedNextPrompt, options: rawOptions } = buildStageAndOptions(base)
    const { options, recommendedNextPrompt: recommended } = applyOptionCapabilities(
      rawOptions,
      recommendedNextPrompt,
      capabilities,
    )
    const nextPrompt = recommended ?? base.nextPrompt
    const action = parsePromptAction(prompt, base)
    const preflight = evaluatePromptConflicts({ ...base, stage, options, nextPrompt, gate, action }, prompt)
    const result = { ...base, stage, options, nextPrompt, action, preflight, gate }
    if (check) {
      result.ok = false
      result.checkFindings = [`Missing canonical execution plan: ${canonical}`]
    }
    return result
  }

  const canonicalText = readFileSync(absCanonical, 'utf8')
  const parsed = parseRegisterStatus(canonicalText)
  if (!parsed) throw new Error(`Cannot parse execution register in ${canonical}`)

  const gitState = { ...rawGitState, worktreeAudit: auditWorktrees(root, rawGitState, parsed.rows) }
  const auditState = inspectAuditState(root, parsed.rows, gitState.headCommit)
  const interruptedSteps = detectInterruptedSteps(root, proofDir, parsed.rows, parsed.now, parsed.isBatch)
  const action = parsePromptAction(prompt, parsed)
  const resolvedTaskIds = targetTaskIds(
    { now: parsed.now, rows: parsed.rows, unorderedRows: parsed.unorderedRows },
    prompt,
  )
  const planTaskId = action.taskId ?? resolvedTaskIds[0] ?? null
  const designDocs = loadDesignDocs(root, config?.roles ?? {})
  const ticketPlan = readTicketPlan({
    root,
    roles: config?.roles ?? {},
    taskId: planTaskId,
    docs: designDocs,
  })
  const lifecycleMigration = detectLifecycleMigration({
    config,
    root,
    canonical,
    canonicalText,
    rows: parsed.rows,
    unorderedRows: parsed.unorderedRows,
    docs: designDocs,
  })
  const base = {
    initialized: true,
    canonical,
    legacyCanonical,
    proofDir,
    ...parsed,
    auditState,
    interruptedSteps,
    appProfile: detectedAppProfile,
    gitState,
    capabilities,
    agents,
    workflow,
    lifecycleMigration,
    requirements: readRequirementsBrief({
      root,
      roles: config?.roles ?? {},
      taskIds: resolvedTaskIds,
      rows: parsed.rows,
      docs: designDocs,
    }),
    ticketPlan,
  }
  const { stage, recommendedNextPrompt, options: rawOptions } = buildStageAndOptions(base)
  const { options, recommendedNextPrompt: recommended } = applyOptionCapabilities(
    rawOptions,
    recommendedNextPrompt,
    capabilities,
  )
  const nextPrompt = recommended ?? parsed.nextPrompt
  const label = legacyCanonical
    ? `${parsed.label} (migrate ${legacyCanonical} -> ${CANONICAL_PLAN_PATH})`
    : parsed.label
  const withStage = { ...base, label, nextPrompt, stage, options, action, gate }
  const preflight = evaluatePromptConflicts(withStage, prompt)
  const result = { ...withStage, preflight }

  if (check) {
    const auditCheckResults = auditState.hasAuditDir ? runChecks({ root }) : []
    const auditErrors = auditCheckResults.flatMap((entry) =>
      entry.errors.map((err) => `${entry.records}: ${err}`),
    )
    const checkFindings = [
      ...checkExecutionProject({ root, configPath: relConfig }),
      ...auditErrors,
    ]
    result.ok = checkFindings.length === 0
    result.checkFindings = checkFindings
  }

  return result
}
