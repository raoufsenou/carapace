import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { extractBatchMembers } from './batch.mjs'
import {
  RESERVED_TASK_IDS,
  isFallbackTaskId,
  safeRelative,
  taskIdPattern,
} from './config.mjs'
import { listSubdirs } from './fs-utils.mjs'

const LOCKED_LINE = /^Locked\s+(\d{4}-\d{2}-\d{2})\b/
const PHASE_LINE = /^\s*(?:\*\*)?Phase(?:\*\*)?:\s*`?(planned|approved|executed|verified)`?\b/i
const REVISION_LINE = /^\s*(?:\*\*)?Revision(?:\*\*)?:\s*`?(\d+)`?\b/i
const APPROVAL_LINE = /^\s*(?:\*\*)?Approval(?:\*\*)?:\s*(.+)$/i
const AUTHORITY_CLAUSE = /\bauthority for\s+(.+?)(?:\.\s|$)/gi
const RUN_VERB_RE = /(?<![A-Za-z0-9._-])(?:run|plan|execute|verify)(?![A-Za-z0-9._-])/gi
const DISCOVERY_KINDS = new Set(['gap', 'deviation', 'amendment', 'follow-up', 'rethink'])
const DISCOVERY_CLASS_TAG_RE = /\[(gap|deviation|amendment|follow-up|rethink)\]|\bclass:\s*`?(gap|deviation|amendment|follow-up|rethink)`?\b/i
const DISCOVERY_PAREN_META_RE = /\(([^)]+)\)/g
const DISCOVERY_BRACKET_STATUS_RE = /\[(open|unresolved|pending|resolved|closed|fixed|recorded|amended|queued(?:\s*:[^\]]*)?|re-?planned|done)\]/i
const DISCOVERY_KV_STATUS_RE = /\bstatus:\s*`?(open|unresolved|pending|resolved|closed|fixed|recorded|amended|queued|re-?planned|done)`?\b/i
const DISCOVERY_OPEN_TOKEN_RE = /^(?:open|unresolved|pending)$/i
const DISCOVERY_RESOLVED_TOKEN_RE = /^(?:resolved|closed|fixed|recorded|amended|queued(?:\s*:.*)?|re-?planned|done)$/i
const PLACEHOLDER_RE = /^[_*]*(?:none(?:\s+yet)?|n\/a|-)[_*.\s]*$/i

function normalizeRelPath(value) {
  if (typeof value !== 'string') return null
  const rel = safeRelative(value.trim().replaceAll('\\', '/'))
  return rel && rel !== '.' ? rel : null
}

function parseDesignAuthorityPaths(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return []
  const backticked = [...raw.matchAll(/`([^`]+)`/g)]
  if (backticked.length > 0) {
    return backticked.map((match) => normalizeRelPath(match[1])).filter(Boolean)
  }
  const plain = raw.split(',')[0].replace(/\s*\([^)]*\)\s*$/, '').trim()
  const rel = normalizeRelPath(plain)
  return rel ? [rel] : []
}

function discoverAuditDesignAuthorities(root) {
  const paths = []
  for (const audit of ['ui', 'non-ui']) {
    const kindDir = join(root, 'docs', 'audit', audit)
    for (const target of listSubdirs(kindDir)) {
      let parsed
      try {
        parsed = JSON.parse(readFileSync(join(kindDir, target, 'config.json'), 'utf8'))
      } catch {
        continue
      }
      const raw = parsed?.standards?.designAuthority
      if (typeof raw === 'string') {
        paths.push(...parseDesignAuthorityPaths(raw))
      } else if (Array.isArray(raw)) {
        for (const item of raw) {
          if (typeof item === 'string') paths.push(...parseDesignAuthorityPaths(item))
        }
      }
    }
  }
  return paths
}

function roleFiles(root, patterns) {
  const files = new Set()
  for (const pattern of Array.isArray(patterns) ? patterns : []) {
    if (typeof pattern !== 'string') continue
    for (const file of globSync(pattern, { cwd: root })) {
      const rel = normalizeRelPath(file)
      if (rel) files.add(rel)
    }
  }
  return [...files].sort()
}

function parseReqDefinitionLine(line) {
  const prefixMatch = /^(?:#{2,4}\s+|\s*[-*]\s+)(.+)$/.exec(line)
  if (!prefixMatch) return null
  let body = prefixMatch[1].trim()
  if (body.startsWith('**') && body.endsWith('**') && !body.slice(2, -2).includes('**')) {
    body = body.slice(2, -2).trim()
  }

  let boldOpen = false
  if (body.startsWith('**')) {
    boldOpen = true
    body = body.slice(2)
  }

  const idMatch = body.startsWith('`')
    ? /^`(REQ-[A-Za-z0-9]+(?:[.-][A-Za-z0-9]+)*)`(.*)$/.exec(body)
    : /^(REQ-[A-Za-z0-9]+(?:[.-][A-Za-z0-9]+)*)(.*)$/.exec(body)
  if (!idMatch) return null

  const id = idMatch[1]
  let rest = idMatch[2]
  if (boldOpen && rest.startsWith('**')) {
    boldOpen = false
    rest = rest.slice(2)
  }

  const sepMatch = /^\s*(?:[—–:]|-\s+|-(?=\*\*\s))/.exec(rest)
  if (!sepMatch) return null
  rest = rest.slice(sepMatch[0].length)

  if (boldOpen && rest.startsWith('**')) {
    boldOpen = false
    rest = rest.slice(2)
  } else if (boldOpen && rest.includes('**')) {
    boldOpen = false
    rest = rest.replace('**', '')
  }

  const statement = rest.trim()
  if (!statement) return null
  return { id, statement }
}

function stripDiscoveryFormatting(value) {
  return value.trim().replace(/^(?:`|\*)+|(?:`|\*)+$/g, '').trim()
}

function parseDiscoveryStatusToken(token) {
  const cleaned = stripDiscoveryFormatting(token)
  if (DISCOVERY_OPEN_TOKEN_RE.test(cleaned)) return 'open'
  if (DISCOVERY_RESOLVED_TOKEN_RE.test(cleaned)) return 'resolved'
  return null
}

function parseDiscoveryEntry(text) {
  const trimmed = text.trim()
  if (!trimmed || PLACEHOLDER_RE.test(trimmed)) return null

  let kind = null
  let status = null

  const classTag = DISCOVERY_CLASS_TAG_RE.exec(trimmed)
  if (classTag) kind = (classTag[1] ?? classTag[2]).toLowerCase()

  const kvStatus = DISCOVERY_KV_STATUS_RE.exec(trimmed)
  if (kvStatus) status = parseDiscoveryStatusToken(kvStatus[1])

  if (!status) {
    const bracketStatus = DISCOVERY_BRACKET_STATUS_RE.exec(trimmed)
    if (bracketStatus) status = parseDiscoveryStatusToken(bracketStatus[1])
  }

  for (const parenMatch of trimmed.matchAll(DISCOVERY_PAREN_META_RE)) {
    const parts = parenMatch[1].split(',').map((part) => stripDiscoveryFormatting(part)).filter(Boolean)
    for (const part of parts) {
      const lower = part.toLowerCase()
      if (!kind && DISCOVERY_KINDS.has(lower)) {
        kind = lower
        continue
      }
      const parsedStatus = parseDiscoveryStatusToken(part)
      if (parsedStatus) {
        if (parsedStatus === 'open' || status === null) status = parsedStatus
      }
    }
  }

  return {
    text: trimmed,
    kind,
    status: status === 'resolved' ? 'resolved' : 'open',
  }
}

function parseDiscoveryTableCells(cells) {
  const joined = cells.join(' | ').trim()
  if (!joined || cells.every((c) => !c || PLACEHOLDER_RE.test(c))) return null

  let kind = null
  let status = null
  for (const rawCell of cells) {
    const cleaned = stripDiscoveryFormatting(rawCell)
    const lower = cleaned.toLowerCase()
    if (!kind && DISCOVERY_KINDS.has(lower)) {
      kind = lower
      continue
    }
    const kvClass = /^class:\s*`?(gap|deviation|amendment|follow-up|rethink)`?$/i.exec(cleaned)
    if (!kind && kvClass) {
      kind = kvClass[1].toLowerCase()
      continue
    }
    const parsedStatus = parseDiscoveryStatusToken(cleaned)
    if (parsedStatus) {
      if (parsedStatus === 'open' || status === null) status = parsedStatus
      continue
    }
    const kvStatus = /^status:\s*`?(open|unresolved|pending|resolved|closed|fixed|recorded|amended|queued|re-?planned|done)`?$/i.exec(cleaned)
    if (kvStatus) {
      const parsed = parseDiscoveryStatusToken(kvStatus[1])
      if (parsed && (parsed === 'open' || status === null)) status = parsed
    }
  }

  if (!kind || !status) {
    const fallback = parseDiscoveryEntry(joined)
    if (fallback) {
      if (!kind) kind = fallback.kind
      if (!status) status = fallback.status
    }
  }

  return {
    text: joined,
    kind,
    status: status === 'resolved' ? 'resolved' : 'open',
  }
}

function parseDesignDoc(file, text, { fromAuthority }) {
  const lines = text.split(/\r?\n/)
  const roles = []
  const authorityClauses = []
  const ids = []
  const seenIds = new Set()
  const nonGoals = []
  const decisionList = []
  const discoveryItems = []
  let lockedAt = null
  let phase = null
  let revision = null
  let approval = null
  let fence = null
  let section = null // { name: 'non-goals' | 'decisions' | 'discoveries', level: number }
  let currentDecision = null

  const flushDecision = () => {
    if (!currentDecision) return
    decisionList.push(currentDecision)
    currentDecision = null
  }

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx += 1) {
    const line = lines[lineIdx]
    if (fence) {
      if (new RegExp(`^\\s*${fence.char}{${fence.len},}\\s*$`).test(line)) fence = null
      continue
    }
    const fenceOpen = /^\s*(`{3,}|~{3,})/.exec(line)
    if (fenceOpen && (fenceOpen[1][0] === '~' || !line.slice(fenceOpen[0].length).includes('`'))) {
      fence = { char: fenceOpen[1][0], len: fenceOpen[1].length }
      continue
    }

    const roleMatch = /^\s*(?:<!--|\{\/\*)\s*execution-role:\s*([a-z-]+)\s*(?:-->|\*\/\})/i.exec(line)
    if (roleMatch) roles.push(roleMatch[1].toLowerCase())

    const heading = /^(#{1,6})\s+(.+)$/.exec(line)
    if (heading && section && heading[1].length <= section.level) {
      if (section.name === 'decisions') flushDecision()
      section = null
    }

    if (heading) {
      const level = heading[1].length
      const title = heading[2].trim()
      if (level >= 2 && level <= 3 && /^Non-goals\b/i.test(title)) {
        section = { name: 'non-goals', level }
        continue
      }
      if (level >= 2 && level <= 3 && /^Decisions\b/i.test(title)) {
        section = { name: 'decisions', level }
        continue
      }
      if (level >= 2 && level <= 3 && /^Discoveries\b/i.test(title)) {
        section = { name: 'discoveries', level }
        continue
      }
    }

    if (section?.name === 'non-goals') {
      if (/^\s*[-*]\s+/.test(line)) nonGoals.push(line.replace(/^\s*[-*]\s+/, '').trim())
      continue
    }

    if (section?.name === 'decisions') {
      const decMatch = /^(?:#{3,4}\s+|\*\*)?(D\d+)\b[\s.:—–-]*(.*)$/i.exec(line.trim())
      if (decMatch && !/^\s*\d+\.\s+/.test(line)) {
        flushDecision()
        currentDecision = { id: decMatch[1].toUpperCase(), optionsCount: 0, recommendedCount: 0, optionIndent: null }
        continue
      }
      const optionMatch = /^(\s*)(?:\d+\.\s+|[-*]\s+)(.+)$/.exec(line)
      if (currentDecision && optionMatch) {
        const indent = optionMatch[1].length
        if (currentDecision.optionIndent === null) currentDecision.optionIndent = indent
        if (indent <= currentDecision.optionIndent) {
          currentDecision.optionsCount += 1
          if (/\(Recommended\)/i.test(optionMatch[2])) currentDecision.recommendedCount += 1
        }
      }
      continue
    }

    if (section?.name === 'discoveries') {
      if (/^\s*[-*]\s+/.test(line)) {
        const entry = parseDiscoveryEntry(line.replace(/^\s*[-*]\s+/, ''))
        if (entry) discoveryItems.push(entry)
      } else if (/^\s*\|(.+)\|\s*$/.test(line)) {
        const cells = line.trim().slice(1, -1).split('|').map((c) => c.trim())
        const isSep = cells.every((c) => /^:?-+:?$/.test(c))
        const nextLine = lines[lineIdx + 1] ?? ''
        const nextIsSep =
          /^\s*\|(.+)\|\s*$/.test(nextLine) &&
          nextLine
            .trim()
            .slice(1, -1)
            .split('|')
            .every((c) => /^:?-+:?$/.test(c.trim()))
        const isHeader = nextIsSep || /^(?:discovery|finding|item|id|description)$/i.test(cells[0] ?? '')
        if (!isSep && !isHeader) {
          const entry = parseDiscoveryTableCells(cells)
          if (entry) discoveryItems.push(entry)
        }
      }
      continue
    }

    if (!phase) {
      const phaseMatch = PHASE_LINE.exec(line)
      if (phaseMatch) phase = phaseMatch[1].toLowerCase()
    }
    if (revision === null) {
      const revMatch = REVISION_LINE.exec(line)
      if (revMatch) revision = Number.parseInt(revMatch[1], 10)
    }
    if (!approval) {
      const appMatch = APPROVAL_LINE.exec(line)
      if (appMatch) approval = appMatch[1].trim()
    }

    if (!lockedAt) {
      const locked = LOCKED_LINE.exec(line)
      if (locked) lockedAt = locked[1]
    }

    for (const match of line.matchAll(AUTHORITY_CLAUSE)) {
      authorityClauses.push({ line: line.trim(), clause: match[1] })
    }

    const req = parseReqDefinitionLine(line)
    if (req && !seenIds.has(req.id)) {
      seenIds.add(req.id)
      ids.push({ id: req.id, statement: req.statement, source: { path: file, anchor: req.id } })
    }
  }
  flushDecision()

  if (roles.some((role) => role !== 'design')) return null
  if (!fromAuthority && !roles.includes('design')) return null

  if (!lockedAt && approval && phase && phase !== 'planned') {
    const dateMatch = /\b(\d{4}-\d{2}-\d{2})\b/.exec(approval)
    if (dateMatch) lockedAt = dateMatch[1]
  }

  const decisionIssues = []
  for (const decision of decisionList) {
    if (decision.optionsCount > 0 && decision.recommendedCount !== 1) {
      decisionIssues.push({
        id: decision.id,
        recommendedCount: decision.recommendedCount,
        message:
          decision.recommendedCount === 0
            ? `${decision.id} has no option marked (Recommended).`
            : `${decision.id} marks ${decision.recommendedCount} options (Recommended); exactly one is required.`,
      })
    }
  }

  const discoveries = {
    total: discoveryItems.length,
    open: discoveryItems.filter((item) => item.status !== 'resolved').length,
    unclassified: discoveryItems.filter((item) => !item.kind).length,
    hasOpenVerifyGaps: discoveryItems.some((item) => item.kind === 'gap' && item.status !== 'resolved'),
    items: discoveryItems,
  }

  return {
    file,
    authorityClauses,
    ids,
    nonGoals,
    lockedAt,
    phase,
    revision,
    approval,
    decisions: { count: decisionList.length, issues: decisionIssues },
    discoveries,
  }
}

export function loadDesignDocs(root, roles, designAuthorities = null) {
  const candidates = new Map()
  for (const file of roleFiles(root, roles?.design)) {
    candidates.set(file, { fromRole: true, fromAuthority: false })
  }
  const explicitPaths = [
    ...discoverAuditDesignAuthorities(root),
    ...(Array.isArray(designAuthorities)
      ? designAuthorities.flatMap((entry) => parseDesignAuthorityPaths(entry))
      : []),
  ]
  for (const file of explicitPaths) {
    const existing = candidates.get(file)
    candidates.set(file, { fromRole: existing?.fromRole ?? false, fromAuthority: true })
  }

  const docs = []
  for (const file of [...candidates.keys()].sort()) {
    let text
    try {
      text = readFileSync(join(root, file), 'utf8')
    } catch {
      continue
    }
    const parsed = parseDesignDoc(file, text, candidates.get(file))
    if (parsed) docs.push(parsed)
  }
  return docs
}

function extractFallbackRunTaskIds(prompt, knownByUpper) {
  const found = []
  for (const runMatch of prompt.matchAll(RUN_VERB_RE)) {
    let cursor = runMatch.index + runMatch[0].length
    const leadSpace = /^\s+/.exec(prompt.slice(cursor))
    if (!leadSpace) continue
    cursor += leadSpace[0].length

    let count = 0
    let afterAnd = false
    while (cursor < prompt.length) {
      const tokenMatch = /^([^\s,;]+)/.exec(prompt.slice(cursor))
      if (!tokenMatch) break
      const tokenIndex = cursor
      const raw = tokenMatch[1]
      cursor += raw.length

      if (count > 0 && !afterAnd && /^and$/i.test(raw)) {
        afterAnd = true
        const nextSep = /^\s+/.exec(prompt.slice(cursor))
        if (!nextSep) break
        cursor += nextSep[0].length
        continue
      }

      let cleaned = raw
      let endedSentence = false
      if (cleaned.endsWith('.')) {
        cleaned = cleaned.slice(0, -1)
        endedSentence = true
      }
      const backticked = /^`([^`]+)`$/.exec(cleaned)
      if (backticked) cleaned = backticked[1]

      const resolved = knownByUpper.get(cleaned.toUpperCase()) ?? (isFallbackTaskId(cleaned) ? cleaned : null)
      if (!resolved) break

      found.push({ id: resolved, index: tokenIndex })
      count += 1
      afterAnd = false
      if (endedSentence) break

      const sep = /^(?:\s*[,;]\s*|\s+)/.exec(prompt.slice(cursor))
      if (!sep) break
      cursor += sep[0].length
    }
  }
  return found
}

export function emptyRequirements(taskId = null, note = 'No task to brief.') {
  return { taskId, status: 'MISSING', source: null, ids: [], nonGoals: [], lockedAt: null, note }
}

export function targetTaskIds(status, prompt) {
  const knownIds = []
  const knownByUpper = new Map()
  for (const row of [...(status?.rows ?? []), ...(status?.unorderedRows ?? [])]) {
    if (typeof row?.id !== 'string' || !row.id || RESERVED_TASK_IDS.has(row.id)) continue
    const upper = row.id.toUpperCase()
    if (knownByUpper.has(upper)) continue
    knownByUpper.set(upper, row.id)
    knownIds.push(row.id)
  }

  if (typeof prompt === 'string' && prompt.trim()) {
    const hits = []
    for (const id of knownIds) {
      const match = taskIdPattern(id, 'i').exec(prompt)
      if (match) hits.push({ id, index: match.index })
    }
    hits.push(...extractFallbackRunTaskIds(prompt, knownByUpper))
    if (hits.length > 0) {
      hits.sort((a, b) => a.index - b.index)
      const ordered = []
      const seen = new Set()
      for (const hit of hits) {
        if (seen.has(hit.id)) continue
        seen.add(hit.id)
        ordered.push(hit.id)
      }
      return ordered
    }
  }

  const now = status?.now
  return typeof now === 'string' && now && !RESERVED_TASK_IDS.has(now) ? [now] : []
}

export function targetTaskId(status, prompt) {
  return targetTaskIds(status, prompt)[0] ?? null
}

function readSingleTaskBrief(taskId, docs) {
  const boundary = taskIdPattern(taskId)
  const matches = []
  for (const doc of docs) {
    const authority = doc.authorityClauses.find((entry) => boundary.test(entry.clause))
    if (!authority) continue
    matches.push({
      file: doc.file,
      authority: authority.line,
      ids: doc.ids,
      nonGoals: doc.nonGoals,
      lockedAt: doc.lockedAt,
      phase: doc.phase,
    })
  }

  if (matches.length === 0) {
    return emptyRequirements(taskId, `No design-role document names ${taskId} as its authority.`)
  }
  if (matches.length > 1) {
    return {
      ...emptyRequirements(taskId, `Multiple design-role documents claim authority for ${taskId}.`),
      status: 'AMBIGUOUS',
      candidates: matches.map((match) => match.file),
    }
  }
  const found = matches[0]
  const source = { path: found.file, anchor: found.ids[0]?.id ?? found.authority }
  if (found.ids.length === 0) {
    return { ...emptyRequirements(taskId, `${found.file} has no frozen REQ definitions.`), source }
  }
  if (found.phase === null) {
    return {
      ...emptyRequirements(
        taskId,
        `${found.file} is a legacy design doc without a Phase: line; migrate or approve it via /carapace plan ${taskId} before executing.`,
      ),
      status: 'LEGACY',
      source,
      ids: found.ids,
      nonGoals: found.nonGoals,
      lockedAt: found.lockedAt,
    }
  }
  if (found.phase === 'planned') {
    return {
      ...emptyRequirements(taskId, `${found.file} is in phase 'planned' and not yet approved.`),
      source,
      ids: found.ids,
      nonGoals: found.nonGoals,
    }
  }
  if (!found.lockedAt) {
    return {
      ...emptyRequirements(taskId, `${found.file} has no Locked date.`),
      source,
      ids: found.ids,
      nonGoals: found.nonGoals,
    }
  }
  return {
    taskId,
    status: 'LOCKED',
    source,
    ids: found.ids,
    nonGoals: found.nonGoals,
    lockedAt: found.lockedAt,
    note: null,
  }
}

function aggregateTaskBriefs(effectiveIds, tasks, batchId = null) {
  const status = tasks.some((task) => task.status === 'AMBIGUOUS')
    ? 'AMBIGUOUS'
    : tasks.some((task) => task.status === 'MISSING')
      ? 'MISSING'
      : tasks.some((task) => task.status === 'LEGACY')
        ? 'LEGACY'
        : tasks.some((task) => task.status !== 'LOCKED')
          ? 'MISSING'
          : 'LOCKED'

  const sources = []
  const seenSources = new Set()
  for (const task of tasks) {
    if (!task.source) continue
    const key = `${task.source.path}#${task.source.anchor ?? ''}`
    if (seenSources.has(key)) continue
    seenSources.add(key)
    sources.push(task.source)
  }

  const ids = []
  const seenIds = new Set()
  for (const task of tasks) {
    for (const item of task.ids ?? []) {
      const key = `${item.source?.path ?? ''}#${item.id}`
      if (seenIds.has(key)) continue
      seenIds.add(key)
      ids.push(item)
    }
  }

  const nonGoals = [...new Set(tasks.flatMap((task) => task.nonGoals ?? []))]
  const lockDates = tasks.map((task) => task.lockedAt).filter(Boolean).sort()
  const lockedAt = status === 'LOCKED' ? (lockDates.at(-1) ?? null) : null
  const note =
    status === 'LOCKED'
      ? null
      : tasks
          .filter((task) => task.status !== 'LOCKED')
          .map((task) => `${task.taskId}: ${task.note}`)
          .join(' ')

  const brief = {
    taskId: batchId ?? effectiveIds.join(', '),
    taskIds: effectiveIds,
    ...(batchId ? { batchId } : {}),
    status,
    source: sources[0] ?? null,
    sources,
    ids,
    nonGoals,
    lockedAt,
    note,
    tasks,
  }
  if (status === 'AMBIGUOUS') {
    brief.candidates = [...new Set(tasks.flatMap((task) => task.candidates ?? []))]
  }
  return brief
}

// Structural extraction only. The checker and the orchestrator still own the
// semantic judgment; this never decides whether a requirement is satisfied.
export function readRequirementsBrief({
  root,
  roles = {},
  taskId = null,
  taskIds = null,
  rows = [],
  designAuthorities = null,
  docs = null,
}) {
  const rawInput = Array.isArray(taskIds) ? taskIds : taskId ? [taskId] : []
  const requestedIds = []
  const seenRequested = new Set()
  for (const id of rawInput) {
    if (typeof id !== 'string' || !id || RESERVED_TASK_IDS.has(id) || seenRequested.has(id)) continue
    seenRequested.add(id)
    requestedIds.push(id)
  }
  if (requestedIds.length === 0) return emptyRequirements(null)

  const loadedDocs = Array.isArray(docs) ? docs : loadDesignDocs(root, roles, designAuthorities)
  const rowById = new Map((Array.isArray(rows) ? rows : []).filter((row) => row?.id).map((row) => [row.id, row]))

  if (requestedIds.length === 1) {
    const singleId = requestedIds[0]
    const row = rowById.get(singleId)
    const members = row ? extractBatchMembers(row.work) : []
    if (members.length > 0) {
      const memberBriefs = members.map((memberId) => readSingleTaskBrief(memberId, loadedDocs))
      if (memberBriefs.every((brief) => brief.status === 'MISSING')) {
        const direct = readSingleTaskBrief(singleId, loadedDocs)
        if (direct.status === 'LOCKED' || direct.status === 'AMBIGUOUS') return direct
      }
      return aggregateTaskBriefs(members, memberBriefs, singleId)
    }
    return readSingleTaskBrief(singleId, loadedDocs)
  }

  const effectiveIds = []
  const seenEffective = new Set()
  for (const id of requestedIds) {
    const row = rowById.get(id)
    const members = row ? extractBatchMembers(row.work) : []
    for (const expandedId of members.length > 0 ? members : [id]) {
      if (seenEffective.has(expandedId)) continue
      seenEffective.add(expandedId)
      effectiveIds.push(expandedId)
    }
  }
  if (effectiveIds.length === 1) return readSingleTaskBrief(effectiveIds[0], loadedDocs)
  const tasks = effectiveIds.map((id) => readSingleTaskBrief(id, loadedDocs))
  return aggregateTaskBriefs(effectiveIds, tasks)
}

export function emptyTicketPlan(taskId = null) {
  return {
    taskId,
    path: null,
    phase: null,
    revision: null,
    approval: null,
    hasOpenVerifyGaps: false,
    decisions: { count: 0, issues: [] },
    discoveries: { total: 0, open: 0, unclassified: 0, hasOpenVerifyGaps: false, items: [] },
  }
}

export function readTicketPlan({ root, roles = {}, taskId = null, designAuthorities = null, docs = null }) {
  if (typeof taskId !== 'string' || !taskId || RESERVED_TASK_IDS.has(taskId)) {
    return emptyTicketPlan(null)
  }
  const loadedDocs = Array.isArray(docs) ? docs : loadDesignDocs(root, roles, designAuthorities)
  const boundary = taskIdPattern(taskId)
  const matches = loadedDocs.filter((doc) => doc.authorityClauses.some((entry) => boundary.test(entry.clause)))
  if (matches.length !== 1) return emptyTicketPlan(taskId)
  const doc = matches[0]
  return {
    taskId,
    path: doc.file,
    phase: doc.phase,
    revision: doc.revision,
    approval: doc.approval,
    hasOpenVerifyGaps: doc.discoveries.hasOpenVerifyGaps,
    decisions: doc.decisions,
    discoveries: doc.discoveries,
  }
}

export function detectLegacyDesignDocs({
  root,
  roles = {},
  rows = [],
  unorderedRows = [],
  designAuthorities = null,
  docs = null,
}) {
  const activeIds = []
  const seen = new Set()
  for (const row of [...(Array.isArray(rows) ? rows : []), ...(Array.isArray(unorderedRows) ? unorderedRows : [])]) {
    if (typeof row?.id !== 'string' || !row.id) continue
    if (RESERVED_TASK_IDS.has(row.id.toUpperCase())) continue
    if (String(row.state ?? '').toUpperCase() === 'DONE') continue
    if (/^Batch:\s+/i.test(row.work ?? '')) continue
    if (seen.has(row.id)) continue
    seen.add(row.id)
    activeIds.push(row.id)
  }
  if (activeIds.length === 0) return []
  const loadedDocs = Array.isArray(docs) ? docs : loadDesignDocs(root, roles, designAuthorities)
  const legacy = []
  for (const taskId of activeIds) {
    const boundary = taskIdPattern(taskId)
    const matches = loadedDocs.filter((doc) => doc.authorityClauses.some((entry) => boundary.test(entry.clause)))
    if (matches.length !== 1) continue
    if (matches[0].phase === null) {
      legacy.push({ taskId, path: matches[0].file })
    }
  }
  return legacy
}
