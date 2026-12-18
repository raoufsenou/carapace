import { namedBatchMembers } from '../../execution-plan-integrity/assets/checker/execution-register.mjs'
import { RESERVED_TASK_IDS } from './config.mjs'

function extractBatchMembers(work) {
  if (!/^Batch:\s+/i.test(work ?? '')) return []
  const appliesClauses = [
    ...work.matchAll(/\bapplies\s+([^;]+?)(?=\s+on\s+branch\b|\s+in\s+worktree\b|,?\s+owning\b|;|\.?\s*$)/gi),
  ]
  if (appliesClauses.length > 0) {
    const members = []
    const seen = new Set()
    for (const clause of appliesClauses) {
      const cleaned = clause[1].replace(/\([^)]*\)/g, '')
      for (const idMatch of cleaned.matchAll(/`([A-Z][A-Z0-9]*(?:[.-][A-Z0-9]+)*)`/g)) {
        const id = idMatch[1]
        if (id.length >= 2 && !RESERVED_TASK_IDS.has(id) && !seen.has(id)) {
          seen.add(id)
          members.push(id)
        }
      }
    }
    if (members.length > 0) return members
  }
  return namedBatchMembers(work) ?? []
}
export { extractBatchMembers }
