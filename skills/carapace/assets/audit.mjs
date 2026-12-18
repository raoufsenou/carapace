import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { readFolder } from '../../app-slop-audit/assets/checker/check-records.mjs'
import { checkRecords } from '../../app-slop-audit/assets/checker/records.mjs'
import { escapeRegExp } from './config.mjs'
import { listSubdirs } from './fs-utils.mjs'

function isTargetTrackedInRegister(activeRows, audit, target, targets) {
  const escapedTarget = escapeRegExp(target)
  const tokenPattern = new RegExp(
    `(?<![A-Za-z0-9._+-])${escapedTarget}(?![A-Za-z0-9_+-]|\\.[A-Za-z0-9])`,
    'i',
  )
  const hyphenIdPattern = new RegExp(`(?:^|-)${escapedTarget}(?:-|$)`, 'i')
  const targetLower = target.toLowerCase()
  const longerSiblingPatterns = targets
    .filter((other) => other !== target && other.length > target.length && other.toLowerCase().includes(targetLower))
    .sort((a, b) => b.length - a.length)
    .map((other) => new RegExp(escapeRegExp(other), 'gi'))

  for (const row of activeRows) {
    const rowText = `${row.id ?? ''} ${row.work ?? ''} ${row.source ?? ''}`
    if (audit === 'ui') {
      if (/(?:docs\/audit\/non-ui\b|\bnon-ui\b)/i.test(rowText) && !/(?:docs\/audit\/ui\b|(?<!non-)\bui\b)/i.test(rowText)) {
        continue
      }
    } else if (audit === 'non-ui') {
      if (
        /(?:docs\/audit\/ui\b|(?<!non-)\bui\s+audit\b|(?:^|-)ui-)/i.test(rowText) &&
        !/(?:docs\/audit\/non-ui\b|\bnon-ui\b)/i.test(rowText)
      ) {
        continue
      }
    }

    let maskedRowText = rowText
    let maskedId = row.id ?? ''
    for (const siblingPattern of longerSiblingPatterns) {
      maskedRowText = maskedRowText.replace(siblingPattern, ' ')
      maskedId = maskedId.replace(siblingPattern, ' ')
    }
    if (tokenPattern.test(maskedRowText)) return true
    if (hyphenIdPattern.test(maskedId)) return true
  }
  return false
}

function readTargetAuditSummary(targetDir, { audit = 'ui', shared = false } = {}) {
  const entries = existsSync(targetDir) ? readdirSync(targetDir) : []
  const hasVersionFile = entries.some((name) => /^v\d+\.json$/.test(name))
  if (!hasVersionFile) return null

  const files = readFolder(targetDir)
  const { records } = checkRecords(files, { audit, shared })
  const latestRecord = records.versions.at(-1)
  if (!latestRecord || latestRecord.date === null) return null

  const findings = [...records.findings.values()]
  const openCount = findings.filter((f) => f.status === 'open').length
  const triggeredCount = findings.filter((f) => f.status === 'triggered').length
  const acceptedPendingCount = findings.filter(
    (f) => f.status === 'accepted' || f.status === 'regressed',
  ).length
  const doneCount = findings.filter((f) => f.status === 'done').length
  const openReopens = [...latestRecord.proposals.entries()]
    .filter(([, p]) => !p.answer)
    .map(([target]) => target)
  const reconciledRefs = new Set(
    records.versions.flatMap((v) => v.reconciled.map((r) => `${r.app}@v${r.version}`)),
  )
  const principles = [...records.principles.values()]
    .filter((p) => !p.retired)
    .map((p) => ({ id: p.id, rule: p.rule }))

  return {
    latestVersion: latestRecord.number,
    commit: latestRecord.commit,
    verdictFileCount: latestRecord.rounds.length,
    raisedCount: latestRecord.raised.length,
    withdrawnCount: latestRecord.withdrawn.length,
    totalFindings: findings.length,
    doneCount,
    openCount,
    triggeredCount,
    openReopens,
    acceptedPendingCount,
    reconciledRefs,
    principles,
  }
}

export function inspectAuditState(root, registerRows = [], headCommit = null) {
  const auditRoot = join(root, 'docs', 'audit')
  const state = {
    hasAuditDir: existsSync(auditRoot),
    unreconciled: [],
    undecided: [],
    unappliedAccepted: [],
    principles: [],
    targets: [],
  }
  if (!state.hasAuditDir) return state

  const activeRows = registerRows.filter((row) => row.state === 'NOW' || row.state === 'QUEUED')

  for (const audit of ['ui', 'non-ui']) {
    const kindDir = join(root, 'docs', 'audit', audit)
    const targets = listSubdirs(kindDir).sort((a, b) =>
      a === 'shared' ? -1 : b === 'shared' ? 1 : a.localeCompare(b),
    )
    if (targets.length === 0) continue

    const summaries = new Map()
    for (const target of targets) {
      try {
        const summary = readTargetAuditSummary(join(kindDir, target), {
          audit,
          shared: target === 'shared',
        })
        if (summary) summaries.set(target, summary)
      } catch {
        // Malformed records are surfaced by --check.
      }
    }

    const sharedSummary = summaries.get('shared')
    const reconciledRefs = sharedSummary?.reconciledRefs ?? new Set()

    const unreconciledApps = []
    for (const [target, summary] of summaries.entries()) {
      if (target === 'shared') continue
      const ref = `${target}@v${summary.latestVersion}`
      const hasUndecidedOrNewWork =
        summary.openCount > 0 ||
        summary.triggeredCount > 0 ||
        summary.openReopens.length > 0 ||
        summary.raisedCount > 0 ||
        summary.withdrawnCount > 0
      if (summary.verdictFileCount === 0 && !reconciledRefs.has(ref) && hasUndecidedOrNewWork) {
        unreconciledApps.push(ref)
      }
    }
    if (unreconciledApps.length >= 2) {
      state.unreconciled.push({ audit, apps: unreconciledApps })
    }

    for (const [target, summary] of summaries.entries()) {
      for (const p of summary.principles) {
        state.principles.push({ audit, target, id: p.id, rule: p.rule })
      }
      if (summary.openCount + summary.triggeredCount + summary.openReopens.length > 0) {
        state.undecided.push({
          audit,
          target,
          version: summary.latestVersion,
          openCount: summary.openCount,
          triggeredCount: summary.triggeredCount,
          openReopens: summary.openReopens,
        })
      }
      if (summary.acceptedPendingCount > 0) {
        const trackedInRegister = isTargetTrackedInRegister(activeRows, audit, target, targets)
        state.unappliedAccepted.push({
          audit,
          target,
          version: summary.latestVersion,
          count: summary.acceptedPendingCount,
          trackedInRegister,
        })
      }
      if (target !== 'shared') {
        const needsPostFixReaudit =
          summary.openCount === 0 &&
          summary.triggeredCount === 0 &&
          summary.openReopens.length === 0 &&
          summary.acceptedPendingCount === 0 &&
          summary.doneCount > 0 &&
          summary.raisedCount > 0
        const isClean =
          summary.openCount === 0 &&
          summary.triggeredCount === 0 &&
          summary.openReopens.length === 0 &&
          summary.acceptedPendingCount === 0 &&
          !needsPostFixReaudit
        const matchesHead = Boolean(
          headCommit &&
            summary.commit &&
            (headCommit.startsWith(summary.commit) || summary.commit.startsWith(headCommit)),
        )
        state.targets.push({
          audit,
          target,
          version: summary.latestVersion,
          commit: summary.commit ?? null,
          totalFindings: summary.totalFindings,
          doneCount: summary.doneCount,
          openCount: summary.openCount,
          triggeredCount: summary.triggeredCount,
          openReopensCount: summary.openReopens.length,
          acceptedPendingCount: summary.acceptedPendingCount,
          needsPostFixReaudit,
          isClean,
          matchesHead,
        })
      }
    }
  }

  return state
}
