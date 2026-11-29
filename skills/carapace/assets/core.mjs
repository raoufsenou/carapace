import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runChecks } from '../../app-slop-audit/assets/checker/check-records.mjs'
import { CANONICAL_PLAN_PATH, checkExecutionProject, readConfigObject } from '../../execution-plan-integrity/assets/checker/check-execution-plan.mjs'
import { DEFAULT_CONFIG, DEFAULT_PROOF_DIR, resolveAgents, resolveCapabilities, safeRelative } from './config.mjs'
import { renderBar } from './render.mjs'
import { parseRegisterStatus } from './register.mjs'
import { inspectAuditState } from './audit.mjs'
import { detectAppProfile } from './app-profile.mjs'
import { detectUncommittedCapabilityChange, readGitState } from './git.mjs'
import { detectInterruptedSteps } from './proofs.mjs'
import { buildStageAndOptions, evaluatePromptConflicts, hasInlineFlag, optionCapability } from './prompt.mjs'
import { emptyRequirements, readRequirementsBrief, targetTaskIds } from './requirements.mjs'

export function readCarapaceStatus({
  root = process.cwd(),
  configPath = DEFAULT_CONFIG,
  prompt = null,
  check = false,
  yolo = true,
  inline = false,
} = {}) {
  const relConfig = safeRelative(configPath)
  if (!relConfig) throw new Error('Config path must be a non-empty repository-relative path.')
  const absConfig = join(root, relConfig)
  // The flag can be passed as its own argv item (plan.inline) or inside the prompt text the skill
  // builds from `$ARGUMENTS`. Either way the gate is deterministic and visible in `--json`.
  const gate = { yolo, inline: inline || hasInlineFlag(prompt) }
  const detectedAppProfile = detectAppProfile(root)
  const gitState = readGitState(root)
  const appProfile = {
    ...detectedAppProfile,
    isGitRepo: gitState.isGitRepo,
    hasWorktrees: gitState.worktrees.length > 1,
  }

  if (!existsSync(absConfig)) {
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
        ...resolveCapabilities({}, appProfile),
        uncommittedChange: {
          changed: false,
          configPath: relConfig,
          headProfile: null,
          currentProfile: null,
          changedFields: [],
        },
      },
      agents: resolveAgents({}),
      requirements: emptyRequirements(),
    }
    const { stage, options } = buildStageAndOptions(base)
    const preflight = evaluatePromptConflicts({ ...base, stage, options, gate }, prompt)
    return { ...base, stage, options, preflight, gate }
  }

  const config = readConfigObject(root, relConfig)
  const capabilities = resolveCapabilities(config, appProfile)
  capabilities.uncommittedChange = detectUncommittedCapabilityChange(root, relConfig, config, gitState)
  const agents = resolveAgents(config)
  const canonical = safeRelative(config?.canonical)
  if (!canonical) throw new Error(`Invalid canonical path in ${relConfig}`)
  const legacyCanonical = canonical !== CANONICAL_PLAN_PATH ? canonical : null
  const proofDir = safeRelative(config?.completionProofs?.directory ?? DEFAULT_PROOF_DIR) ?? DEFAULT_PROOF_DIR
  const absCanonical = join(root, canonical)
  if (!existsSync(absCanonical)) {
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
      requirements: emptyRequirements(),
    }
    const { stage, options } = buildStageAndOptions(base)
    const preflight = evaluatePromptConflicts({ ...base, stage, options, gate }, prompt)
    return { ...base, stage, options, preflight, gate }
  }

  const parsed = parseRegisterStatus(readFileSync(absCanonical, 'utf8'))
  if (!parsed) throw new Error(`Cannot parse execution register in ${canonical}`)

  const auditState = inspectAuditState(root, parsed.rows, gitState.headCommit)
  const interruptedSteps = detectInterruptedSteps(root, proofDir, parsed.rows, parsed.now, parsed.isBatch)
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
    requirements: readRequirementsBrief({
      root,
      roles: config?.roles ?? {},
      taskIds: targetTaskIds(
        { now: parsed.now, rows: parsed.rows, unorderedRows: parsed.unorderedRows },
        prompt,
      ),
      rows: parsed.rows,
    }),
  }
  const { stage, recommendedNextPrompt, options: rawOptions } = buildStageAndOptions(base)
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
  const nextPrompt = recommended ?? parsed.nextPrompt
  const label = legacyCanonical
    ? `${parsed.label} (migrate ${legacyCanonical} -> ${CANONICAL_PLAN_PATH})`
    : parsed.label
  const withStage = { ...base, label, nextPrompt, stage, options, gate }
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
