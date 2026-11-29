#!/usr/bin/env node

// Installs the carapace plugin into Claude Code (~/.claude) by default, with Codex, Cursor, OpenCode, and agy opt-in.
// OpenCode receives drop-in skills and agents under its config home; no opencode.json is written.
// Antigravity CLI (agy) receives harness-transformed skills, agents, and command so no harness-specific
// placeholder or unsupported tool grant survives into its config home.
// Existing installs that differ from this checkout are refused unless --replace is passed.
// Tests: node --test scripts/install.test.mjs

import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const CHECKOUT = fileURLToPath(new URL('..', import.meta.url))
const SKILL_PARTS = ['SKILL.md', 'agents', 'assets', 'references']
const TARGET_NAMES = ['claude', 'codex', 'cursor', 'opencode', 'agy']
const DEFAULT_TARGET_NAMES = ['claude']
const USAGE = 'Usage: node scripts/install.mjs [--replace] [--target all|claude|codex|cursor|opencode|agy]'
// AGY (Antigravity CLI) target handling constants
const AGY_HOME_ENV = 'AGY_HOME'
const AGY_DEFAULT_HOME = join(homedir(), '.gemini', 'antigravity-cli')
// agy injects SKILL.md verbatim: it resolves neither harness placeholders nor $ARGUMENTS.
const AGY_SKILL_PATH_TOKEN = '<carapace-skill-path>'
const AGY_ARGUMENTS_TOKEN = '$ARGUMENTS'
const AGY_TASK_LINE = 'Task from the user: $ARGUMENTS'
const AGY_TASK_LINE_REPLACEMENT = "Task from the user: the message that invoked this skill (the user's request, including any action and ID)."

export function commandPlan(args) {
  let replace = false
  const selected = []
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]
    if (arg === '--replace') {
      if (replace) throw new Error(USAGE)
      replace = true
      continue
    }
    if (arg === '--target') {
      const value = args[++index]
      if (!value || value.startsWith('-')) throw new Error(USAGE)
      for (const item of value.split(',').map((part) => part.trim()).filter(Boolean)) {
        if (item === 'all') {
          for (const target of TARGET_NAMES) if (!selected.includes(target)) selected.push(target)
        } else if (TARGET_NAMES.includes(item)) {
          if (!selected.includes(item)) selected.push(item)
        } else {
          throw new Error(USAGE)
        }
      }
      continue
    }
    throw new Error(USAGE)
  }
  return {
    replace,
    targets: selected.length > 0 ? selected : [...DEFAULT_TARGET_NAMES],
  }
}

function frontmatterName(path, kind) {
  if (!existsSync(path)) throw new Error(`Missing ${kind} file: ${path}`)
  const front = /^---\n([\s\S]*?)\n---\n/.exec(readFileSync(path, 'utf8'))?.[1] ?? ''
  const name = /^name: *(.*?) *$/m.exec(front)?.[1]?.trim() ?? ''
  if (!/^[a-z0-9-]+$/.test(name)) {
    throw new Error(`${path} names no ${kind}: its front matter needs a name of lowercase letters, digits, and hyphens`)
  }
  return name
}

function collect(root, path, files = new Map(), { includeHidden = false } = {}) {
  const stats = lstatSync(path, { throwIfNoEntry: false })
  if (!stats) return files
  if (stats.isDirectory()) {
    for (const name of readdirSync(path)) {
      if (includeHidden || !name.startsWith('.')) collect(root, join(path, name), files, { includeHidden })
    }
  } else if (stats.isFile()) {
    files.set(relative(root, path).split(sep).join('/'), readFileSync(path))
  } else {
    throw new Error(`${path} is neither a file nor a folder`)
  }
  return files
}

function differences(files, destination, options) {
  const installed = collect(destination, destination, new Map(), options)
  return [...new Set([...files.keys(), ...installed.keys()])].sort().flatMap((path) => {
    if (!installed.has(path)) return [`${path} (added)`]
    if (!files.has(path)) return [`${path} (removed)`]
    return files.get(path).equals(installed.get(path)) ? [] : [`${path} (changed)`]
  })
}

const within = (path, folder) => path === folder || path.startsWith(`${folder}${sep}`)
const listed = (changes) => changes.map((change) => `- ${change}`).join('\n')

function collectCheckoutSkills(checkout) {
  const skillsDir = join(checkout, 'skills')
  if (!existsSync(skillsDir)) throw new Error(`Skills directory not found at ${skillsDir}`)
  const entries = readdirSync(skillsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort()
  if (entries.length === 0) throw new Error(`No skills found under ${skillsDir}`)

  return entries.map((folder) => {
    const root = join(skillsDir, folder)
    const name = frontmatterName(join(root, 'SKILL.md'), 'skill')
    const files = new Map()
    for (const part of SKILL_PARTS) collect(root, join(root, part), files)
    return { name, root, files }
  })
}

function collectCheckoutAgents(checkout) {
  const agentsDir = join(checkout, 'agents')
  if (!existsSync(agentsDir)) return []
  const entries = readdirSync(agentsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md') && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort()

  return entries.map((file) => {
    const path = join(agentsDir, file)
    const name = frontmatterName(path, 'agent')
    return { name, file: `${name}.md`, path, content: readFileSync(path) }
  })
}

function installSkillFolder({ skill, skillsRoot, replace }) {
  const { name, root, files } = skill
  const destination = join(skillsRoot, name)
  const prefix = `.${name}-install-`
  const left = (existsSync(skillsRoot) ? readdirSync(skillsRoot) : [])
    .filter((entry) => entry.startsWith(prefix))
    .map((entry) => join(skillsRoot, entry))
  if (left.length > 0) {
    throw new Error(
      `An install of ${name} is still running or stopped part-way, leaving ${left.join(' and ')}: next/ holds its new copy and, in a replacement, previous/ the old one. If no install is running, move previous/ back to ${destination} when that is missing, delete the folder, and rerun.`,
    )
  }
  const present = lstatSync(destination, { throwIfNoEntry: false })
  if (present && !present.isDirectory()) {
    throw new Error(`${destination} is not a folder: move it away to install ${name} there`)
  }
  if (present && within(realpathSync(root), realpathSync(destination))) {
    throw new Error(`This checkout is in ${destination}: install from a checkout kept elsewhere`)
  }
  const changes = present ? differences(files, destination) : []
  if (present && changes.length === 0) return { kind: 'skill', name, destination, action: 'current', changes }
  if (present && !replace) {
    throw new Error(`${destination} differs from this checkout:\n${listed(changes)}\nRerun with --replace to replace it.`)
  }
  mkdirSync(skillsRoot, { recursive: true })
  const work = mkdtempSync(join(skillsRoot, prefix))
  const next = join(work, 'next')
  const previous = join(work, 'previous')
  try {
    for (const [path, content] of files) {
      mkdirSync(dirname(join(next, path)), { recursive: true })
      writeFileSync(join(next, path), content)
    }
    if (present) renameSync(destination, previous)
    renameSync(next, destination)
  } catch (error) {
    if (existsSync(previous) && !existsSync(destination)) renameSync(previous, destination)
    if (!existsSync(previous)) rmSync(work, { recursive: true, force: true })
    throw error
  }
  rmSync(work, { recursive: true, force: true })
  return { kind: 'skill', name, destination, action: present ? 'replaced' : 'installed', changes }
}

function installAgentFile({ agent, agentsRoot, replace }) {
  const destination = join(agentsRoot, agent.file)
  const present = lstatSync(destination, { throwIfNoEntry: false })
  if (present && !present.isFile()) {
    throw new Error(`${destination} is not a file: move it away to install ${agent.name} there`)
  }
  if (present) {
    const existing = readFileSync(destination)
    if (existing.equals(agent.content)) {
      return { kind: 'agent', name: agent.name, destination, action: 'current', changes: [] }
    }
    const changes = [`${agent.file} (changed)`]
    if (!replace) {
      throw new Error(`${destination} differs from this checkout:\n${listed(changes)}\nRerun with --replace to replace it.`)
    }
    mkdirSync(agentsRoot, { recursive: true })
    const temp = join(agentsRoot, `.${agent.name}-install-${process.pid}-${Date.now()}.tmp`)
    writeFileSync(temp, agent.content)
    renameSync(temp, destination)
    return { kind: 'agent', name: agent.name, destination, action: 'replaced', changes }
  }
  mkdirSync(agentsRoot, { recursive: true })
  const temp = join(agentsRoot, `.${agent.name}-install-${process.pid}-${Date.now()}.tmp`)
  writeFileSync(temp, agent.content)
  renameSync(temp, destination)
  return { kind: 'agent', name: agent.name, destination, action: 'installed', changes: [] }
}

const OPENCODE_ADVISOR = 'carapace-advisor'
// Each entry must match at least once across the agent set. A changed upstream phrase fails the
// install loudly instead of shipping an OpenCode agent that still talks about Claude-only tools or fields.
export const OPENCODE_BODY_REPLACEMENTS = [
  ["You run on the orchestrator's live model via frontmatter `model: inherit`.", 'You inherit the orchestrator\'s live model because OpenCode subagents inherit the parent session model.'],
  ['via `model: inherit`.', 'because OpenCode subagents inherit the parent session model.'],
  ['Your tool allowlist excludes `Agent`, so re-delegation is impossible.', 'OpenCode permissions deny the `subagent` action, so re-delegation is impossible.'],
  [
    'tell the orchestrator to spawn `carapace:*` agents **without** an Agent `model` parameter (omit it entirely) so workers inherit the orchestrator session model.',
    'tell the orchestrator to spawn `carapace:*` subagents **without** a `model` override so workers inherit the orchestrator session model.',
  ],
]

function transformOpenCodeAgentContent(agent, matched) {
  const text = agent.content.toString('utf8')
  const parts = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text)
  if (!parts) throw new Error(`${agent.path} has no Markdown frontmatter block`)
  const frontmatter = parts[1].split('\n').filter((line) => !/^(name|model|tools):/.test(line))
  const permissions = agent.name === OPENCODE_ADVISOR
    ? [
        '  - action: edit',
        '    resource: "*"',
        '    effect: deny',
        '  - action: subagent',
        '    resource: "*"',
        '    effect: deny',
      ]
    : ['  - action: subagent', '    resource: "*"', '    effect: deny']

  let body = parts[2]
  for (const [from, to] of OPENCODE_BODY_REPLACEMENTS) {
    if (body.includes(from)) {
      matched?.add(from)
      body = body.replaceAll(from, to)
    }
  }
  const lines = body.split('\n')
  const transformedBody = lines.filter((line) => !(line.startsWith('- **Progress reporting**:') && line.includes('mcp__carapace__step'))).join('\n')
  return `---\n${[...frontmatter, 'mode: subagent', 'permissions:', ...permissions].join('\n')}\n---\n${transformedBody}`
}

function finalizeOpenCodeAgent(agent, content) {
  if (/^(name|model|tools):/m.test(content.split('---\n')[1]) || content.includes('mcp__carapace__step') || content.includes('model: inherit')) {
    throw new Error(`${agent.path} transform left deprecated or Claude-only fields in the OpenCode output`)
  }
  return { ...agent, content: Buffer.from(content, 'utf8') }
}

export function toOpenCodeAgent(agent) {
  return finalizeOpenCodeAgent(agent, transformOpenCodeAgentContent(agent))
}

export function toOpenCodeAgents(agents) {
  const matched = new Set()
  const drafts = agents.map((agent) => ({ agent, content: transformOpenCodeAgentContent(agent, matched) }))
  const unmatched = OPENCODE_BODY_REPLACEMENTS.map(([from]) => from).filter((from) => !matched.has(from))
  if (unmatched.length > 0) {
    throw new Error(
      `OpenCode agent transform found unmatched OPENCODE_BODY_REPLACEMENTS entries (${unmatched.length}):\n${listed(unmatched)}`,
    )
  }
  return drafts.map(({ agent, content }) => finalizeOpenCodeAgent(agent, content))
}

// agy resolves neither `<carapace-skill-path>` nor `$ARGUMENTS` when it injects content, so both
// are resolved at install time against the real skill directory instead of being left as literals.
function resolveAgyPaths(text, resolvedDir) {
  const withPath = text.replaceAll(AGY_SKILL_PATH_TOKEN, resolvedDir)
  // Sibling-skill references use `<carapace-skill-path>/../<other-skill>`; collapse those to
  // real absolute paths so agy never has to interpret a placeholder-derived `..`.
  let resolved = withPath
  let base = resolvedDir
  while (resolved.includes(`${base}/../`)) {
    const parent = dirname(base)
    if (parent === base) break
    resolved = resolved.replaceAll(`${base}/../`, `${parent}/`)
    base = parent
  }
  return resolved
}

export function toAgySkills(skills, skillDir) {
  const resolvedDir = resolve(skillDir)
  return skills.map((skill) => {
    const rootSkillFile = skill.name === 'carapace' ? skill.files.get('SKILL.md') : undefined
    if (rootSkillFile) {
      const text = rootSkillFile.toString('utf8')
      if (!text.includes(AGY_SKILL_PATH_TOKEN)) {
        throw new Error(`${skill.root}/SKILL.md no longer contains ${AGY_SKILL_PATH_TOKEN}: the agy transform needs updating`)
      }
      if (!text.includes(AGY_TASK_LINE)) {
        throw new Error(`${skill.root}/SKILL.md no longer contains ${AGY_TASK_LINE}: the agy transform needs updating`)
      }
    }
    const files = new Map([...skill.files].map(([path, content]) => {
      const text = content.toString('utf8')
      if (!text.includes(AGY_SKILL_PATH_TOKEN) && !text.includes(AGY_ARGUMENTS_TOKEN)) return [path, content]
      if (!Buffer.from(text, 'utf8').equals(content)) {
        throw new Error(`${path} is binary and contains an agy placeholder: refusing to rewrite it`)
      }
      const resolved = resolveAgyPaths(text, resolvedDir)
        .replaceAll(AGY_TASK_LINE, AGY_TASK_LINE_REPLACEMENT)
        .replaceAll(AGY_ARGUMENTS_TOKEN, "the user's request")
      return [path, Buffer.from(resolved, 'utf8')]
    }))
    return { ...skill, files }
  })
}

// Claude tool grants have no meaning in agy. Map them to agy's native tool names (the same mapping
// Antigravity's own migrate-agent-settings skill uses); `mcp__carapace__step` has no equivalent and
// is dropped together with the progress-reporting lines below.
const AGY_TOOL_GRANTS = new Map([
  ['Read', ['read_file']],
  ['Glob', ['read_file']],
  ['Grep', ['read_file']],
  ['Edit', ['edit_file']],
  ['MultiEdit', ['edit_file']],
  ['Write', ['write_file']],
  ['Bash', ['run_command', 'manage_task']],
  ['WebFetch', ['search_web']],
  ['WebSearch', ['search_web']],
])
const AGY_DROPPED_TOOL_GRANTS = new Set(['mcp__carapace__step'])
// Backticked tool names in agent prose must be translated as well as frontmatter grants.
const AGY_BODY_TOOLS = new Map([
  ['MultiEdit', 'edit_file'],
  ['Bash', 'run_command'],
  ['Read', 'read_file'],
  ['Glob', 'read_file'],
  ['Grep', 'read_file'],
  ['Edit', 'edit_file'],
  ['Write', 'write_file'],
])

// Each entry must match at least once across the agent set, mirroring OPENCODE_BODY_REPLACEMENTS:
// a changed upstream phrase fails the install loudly instead of shipping an agy agent that still
// talks about `model: inherit` or Claude-only subagent mechanics.
export const AGY_BODY_REPLACEMENTS = [
  ["You run on the orchestrator's live model via frontmatter `model: inherit`.", "You inherit the orchestrator's live model because Antigravity subagents inherit the parent session model."],
  ['via `model: inherit`.', 'because Antigravity subagents inherit the parent session model.'],
  ['Your tool allowlist excludes `Agent`, so re-delegation is impossible.', 'Antigravity subagents cannot re-delegate; do the work yourself and return blockers to the orchestrator.'],
  [
    'tell the orchestrator to spawn `carapace:*` agents **without** an Agent `model` parameter (omit it entirely) so workers inherit the orchestrator session model.',
    'tell the orchestrator to delegate to `carapace:*` subagents without a model override so workers inherit the orchestrator session model.',
  ],
]

function toAgyTools(line) {
  const grants = line.slice(line.indexOf(':') + 1).split(',').map((part) => part.trim()).filter(Boolean)
  const tools = []
  for (const grant of grants) {
    if (AGY_DROPPED_TOOL_GRANTS.has(grant)) continue
    const mapped = AGY_TOOL_GRANTS.get(grant)
    if (!mapped) throw new Error(`Unmapped agy tool grant: ${grant}`)
    for (const tool of mapped) if (!tools.includes(tool)) tools.push(tool)
  }
  if (tools.length === 0) throw new Error(`No agy tools left after mapping: ${line}`)
  return `tools: [${tools.join(', ')}]`
}

function transformAgyAgentContent(agent, matched, resolvedDir) {
  const text = agent.content.toString('utf8')
  const parts = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text)
  if (!parts) throw new Error(`${agent.path} has no Markdown frontmatter block`)
  const frontmatter = parts[1].split('\n')
  for (const line of frontmatter) {
    if (!/^(name|model|description|tools|color|effort):/.test(line)) {
      throw new Error(`${agent.path} has unsupported agy frontmatter line: ${line}`)
    }
  }
  const kept = frontmatter.filter((line) => /^(name|description):/.test(line))
  if (kept.length !== 2) throw new Error(`${agent.path} must declare name and description for agy`)
  const toolsLine = frontmatter.find((line) => line.startsWith('tools:'))
  if (!toolsLine) throw new Error(`${agent.path} must declare tools: for agy`)

  let body = parts[2]
  if (body.includes(AGY_SKILL_PATH_TOKEN)) {
    if (!resolvedDir) throw new Error(`${agent.path} has ${AGY_SKILL_PATH_TOKEN} but no agy skill directory was supplied`)
    body = resolveAgyPaths(body, resolvedDir)
  }
  body = body.replaceAll(AGY_ARGUMENTS_TOKEN, "the user's request")
  for (const [from, to] of AGY_BODY_REPLACEMENTS) {
    if (body.includes(from)) {
      matched?.add(from)
      body = body.replaceAll(from, to)
    }
  }
  for (const [from, to] of AGY_BODY_TOOLS) body = body.replaceAll(`\`${from}\``, `\`${to}\``)
  // Glob and Grep both map to read_file; avoid a duplicated "read_file or read_file" in prose.
  body = body.replaceAll('`read_file` or `read_file`', '`read_file`')
  const transformedBody = body
    .split('\n')
    .filter((line) => !(line.startsWith('- **Progress reporting**:') && line.includes('mcp__carapace__step')))
    .join('\n')
  return `---\n${[...kept, 'subagent: true', 'mainAgent: false', toAgyTools(toolsLine)].join('\n')}\n---\n${transformedBody}`
}

function finalizeAgyAgent(agent, content) {
  const frontmatter = content.split('---\n')[1]
  if (/^(model|effort|color):/m.test(frontmatter) || /^tools:\s*Read\b/m.test(frontmatter) || !/^subagent: true$/m.test(frontmatter) || !/^mainAgent: false$/m.test(frontmatter)) {
    throw new Error(`${agent.path} agy transform left Claude-only fields or omitted subagent flags`)
  }
  if (content.includes(AGY_SKILL_PATH_TOKEN) || content.includes(AGY_ARGUMENTS_TOKEN) || content.includes('mcp__carapace__step') || content.includes('model: inherit')) {
    throw new Error(`${agent.path} agy transform left a harness placeholder or Claude-only reference`)
  }
  for (const from of AGY_BODY_TOOLS.keys()) {
    if (content.includes(`\`${from}\``)) throw new Error(`${agent.path} agy transform left a Claude tool name: ${from}`)
  }
  return { ...agent, content: Buffer.from(content, 'utf8') }
}

export function toAgyAgents(agents, skillDir) {
  const resolvedDir = skillDir ? resolve(skillDir) : undefined
  const matched = new Set()
  const drafts = agents.map((agent) => ({ agent, content: transformAgyAgentContent(agent, matched, resolvedDir) }))
  const unmatched = AGY_BODY_REPLACEMENTS.map(([from]) => from).filter((from) => !matched.has(from))
  if (unmatched.length > 0) {
    throw new Error(`unmatched AGY_BODY_REPLACEMENTS entries (${unmatched.length}):\n${listed(unmatched)}`)
  }
  return drafts.map(({ agent, content }) => finalizeAgyAgent(agent, content))
}

const OPENCODE_COMMAND = `---
description: Carapace orchestration - execution plans, audits, and worker batches
---

Load the \`@carapace\` skill and follow it for this request: $ARGUMENTS
`

// agy has no $ARGUMENTS substitution: the invoking user message stays in the conversation and the
// skill body points at it, so the command only needs to bind the skill to that request.
const AGY_COMMAND = `---
description: Carapace orchestration - execution plans, audits, and worker batches
---

Load the \`@carapace\` skill and apply it to the user's request that invoked this command, including any action and ID. Use that request as the skill task.
`

const openCodeCommandPath = (home) => join(home, 'commands', 'carapace.md')

function checkOpenCodeCommand(home, replace) {
  const destination = openCodeCommandPath(home)
  const present = lstatSync(destination, { throwIfNoEntry: false })
  if (!present) return false
  if (!present.isFile()) {
    throw new Error(`${destination} is not a file: move it away to install the carapace command there`)
  }
  const changed = !readFileSync(destination).equals(Buffer.from(OPENCODE_COMMAND))
  if (changed && !replace) {
    throw new Error(`${destination} differs from this checkout:\n- carapace.md (changed)\nRerun with --replace to replace it.`)
  }
  return changed
}

function installOpenCodeCommand({ home, replace, changed }) {
  const destination = openCodeCommandPath(home)
  if (!changed && existsSync(destination)) {
    const item = { kind: 'command', name: 'carapace', destination, action: 'current', changes: [] }
    return { target: 'opencode', home, action: 'current', items: [item] }
  }
  mkdirSync(dirname(destination), { recursive: true })
  const temp = join(dirname(destination), `.carapace-install-${process.pid}-${Date.now()}.tmp`)
  writeFileSync(temp, OPENCODE_COMMAND)
  renameSync(temp, destination)
  const action = changed ? 'replaced' : 'installed'
  const item = {
    kind: 'command',
    name: 'carapace',
    destination,
    action,
    changes: changed ? ['carapace.md (changed)'] : [],
  }
  return { target: 'opencode', home, action, items: [item] }
}

const agyCommandPath = (home) => join(home, 'commands', 'carapace.md')

function checkAgyCommand(home, replace) {
  const destination = agyCommandPath(home)
  const present = lstatSync(destination, { throwIfNoEntry: false })
  if (!present) return false
  if (!present.isFile()) {
    throw new Error(`${destination} is not a file: move it away to install the carapace command there`)
  }
  const changed = !readFileSync(destination).equals(Buffer.from(AGY_COMMAND))
  if (changed && !replace) {
    throw new Error(`${destination} differs from this checkout:\n- carapace.md (changed)\nRerun with --replace to replace it.`)
  }
  return changed
}

function installAgyCommand({ home, replace, changed }) {
  const destination = agyCommandPath(home)
  if (!changed && existsSync(destination)) {
    const item = { kind: 'command', name: 'carapace', destination, action: 'current', changes: [] }
    return { target: 'agy', home, action: 'current', items: [item] }
  }
  mkdirSync(dirname(destination), { recursive: true })
  const temp = join(dirname(destination), `.carapace-install-${process.pid}-${Date.now()}.tmp`)
  writeFileSync(temp, AGY_COMMAND)
  renameSync(temp, destination)
  const action = changed ? 'replaced' : 'installed'
  const item = {
    kind: 'command',
    name: 'carapace',
    destination,
    action,
    changes: changed ? ['carapace.md (changed)'] : [],
  }
  return { target: 'agy', home, action, items: [item] }
}

function installSkillAndAgentHarness({ target, home, skills, agents, replace }) {
  const skillsRoot = join(home, 'skills')
  const agentsRoot = join(home, 'agents')

  // Preflight all skills and agents before mutating anything in this harness.
  for (const skill of skills) {
    const destination = join(skillsRoot, skill.name)
    const prefix = `.${skill.name}-install-`
    const left = (existsSync(skillsRoot) ? readdirSync(skillsRoot) : [])
      .filter((entry) => entry.startsWith(prefix))
      .map((entry) => join(skillsRoot, entry))
    if (left.length > 0) {
      throw new Error(
        `An install of ${skill.name} is still running or stopped part-way, leaving ${left.join(' and ')}: next/ holds its new copy and, in a replacement, previous/ the old one. If no install is running, move previous/ back to ${destination} when that is missing, delete the folder, and rerun.`,
      )
    }
    const present = lstatSync(destination, { throwIfNoEntry: false })
    if (present && !present.isDirectory()) {
      throw new Error(`${destination} is not a folder: move it away to install ${skill.name} there`)
    }
    if (present && within(realpathSync(skill.root), realpathSync(destination))) {
      throw new Error(`This checkout is in ${destination}: install from a checkout kept elsewhere`)
    }
    if (present && !replace) {
      const changes = differences(skill.files, destination)
      if (changes.length > 0) {
        throw new Error(`${destination} differs from this checkout:\n${listed(changes)}\nRerun with --replace to replace it.`)
      }
    }
  }
  for (const agent of agents) {
    const destination = join(agentsRoot, agent.file)
    const present = lstatSync(destination, { throwIfNoEntry: false })
    if (present && !present.isFile()) {
      throw new Error(`${destination} is not a file: move it away to install ${agent.name} there`)
    }
    if (present && !replace && !readFileSync(destination).equals(agent.content)) {
      throw new Error(`${destination} differs from this checkout:\n- ${agent.file} (changed)\nRerun with --replace to replace it.`)
    }
  }

  const items = [
    ...skills.map((skill) => installSkillFolder({ skill, skillsRoot, replace })),
    ...agents.map((agent) => installAgentFile({ agent, agentsRoot, replace })),
  ]
  const action = items.some((item) => item.action === 'replaced')
    ? 'replaced'
    : items.some((item) => item.action === 'installed')
      ? 'installed'
      : 'current'
  return { target, home, action, items }
}

function readJsonOr(path, fallback) {
  if (!existsSync(path)) return fallback
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    throw new Error(`Cannot parse JSON at ${path}: ${error.message}`)
  }
}

function writeJsonAtomic(path, value) {
  mkdirSync(dirname(path), { recursive: true })
  const temp = `${path}.${process.pid}.${Date.now()}.tmp`
  writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`)
  renameSync(temp, path)
}

function installClaudeHome({ checkout, claudeHome, replace }) {
  const pluginManifestPath = join(checkout, '.claude-plugin', 'plugin.json')
  if (!existsSync(pluginManifestPath)) {
    throw new Error(`Missing Claude plugin manifest at ${pluginManifestPath}`)
  }
  const manifest = readJsonOr(pluginManifestPath, {})
  const pluginName = manifest.name || 'carapace'
  const version = manifest.version || '2.0.0'
  const pluginId = `${pluginName}@${pluginName}`
  const resolvedCheckout = resolve(checkout)

  const settingsPath = join(claudeHome, 'settings.json')
  const knownMarketplacesPath = join(claudeHome, 'plugins', 'known_marketplaces.json')
  const installedPluginsPath = join(claudeHome, 'plugins', 'installed_plugins.json')
  const cacheDir = join(claudeHome, 'plugins', 'cache', pluginName, pluginName, version)

  const settings = readJsonOr(settingsPath, {})
  const knownMarketplaces = readJsonOr(knownMarketplacesPath, {})
  const installedPlugins = readJsonOr(installedPluginsPath, { version: 2, plugins: {} })

  const existingMarketplace = knownMarketplaces[pluginName]
  const existingPath = existingMarketplace?.installLocation || existingMarketplace?.source?.path
  const existingSettingsPath = settings?.extraKnownMarketplaces?.[pluginName]?.source?.path
  const existingConflict =
    (existingPath && resolve(existingPath) !== resolvedCheckout) ||
    (existingSettingsPath && resolve(existingSettingsPath) !== resolvedCheckout)

  if (existingConflict && !replace) {
    const conflictPath = existingPath || existingSettingsPath
    throw new Error(
      `${claudeHome} already registers marketplace ${pluginName} at ${conflictPath} instead of ${resolvedCheckout}.\nRerun with --replace to replace it.`,
    )
  }

  const pluginFiles = new Map()
  for (const entry of ['.claude-plugin', 'agents', 'hooks', 'skills', 'types', 'package.json', 'tsconfig.json', 'README.md']) {
    collect(resolvedCheckout, join(resolvedCheckout, entry), pluginFiles)
  }
  const cacheChanges = differences(pluginFiles, cacheDir, { includeHidden: true })
  if (existsSync(cacheDir) && cacheChanges.length > 0 && !replace) {
    throw new Error(`${cacheDir} differs from this checkout:\n${listed(cacheChanges)}\nRerun with --replace to replace it.`)
  }

  const installedEntry = Array.isArray(installedPlugins?.plugins?.[pluginId])
    ? installedPlugins.plugins[pluginId][0]
    : null
  const alreadyCurrent =
    !existingConflict &&
    existingPath &&
    resolve(existingPath) === resolvedCheckout &&
    settings?.enabledPlugins?.[pluginId] === true &&
    settings?.extraKnownMarketplaces?.[pluginName]?.source?.path === resolvedCheckout &&
    installedEntry?.version === version &&
    cacheChanges.length === 0

  if (alreadyCurrent) {
    return {
      target: 'claude',
      home: claudeHome,
      action: 'current',
      items: [{ kind: 'plugin', name: pluginId, destination: claudeHome, action: 'current', changes: [] }],
    }
  }

  const nowIso = new Date().toISOString()
  const nextSettings = {
    ...settings,
    enabledPlugins: {
      ...(settings.enabledPlugins ?? {}),
      [pluginId]: true,
    },
    extraKnownMarketplaces: {
      ...(settings.extraKnownMarketplaces ?? {}),
      [pluginName]: {
        source: {
          source: 'directory',
          path: resolvedCheckout,
        },
      },
    },
  }
  const nextMarketplaces = {
    ...knownMarketplaces,
    [pluginName]: {
      source: {
        source: 'directory',
        path: resolvedCheckout,
      },
      installLocation: resolvedCheckout,
      lastUpdated: nowIso,
    },
  }
  const nextInstalled = {
    version: installedPlugins.version ?? 2,
    ...installedPlugins,
    plugins: {
      ...(installedPlugins.plugins ?? {}),
      [pluginId]: [
        {
          scope: 'user',
          installPath: cacheDir,
          version,
          installedAt: installedEntry?.installedAt ?? nowIso,
          lastUpdated: nowIso,
        },
      ],
    },
  }

  // Mirror the plugin files into cacheDir so Claude Code has both the directory marketplace and cache snapshot.
  mkdirSync(dirname(cacheDir), { recursive: true })
  const tempCache = mkdtempSync(join(dirname(cacheDir), `.${pluginName}-cache-`))
  try {
    for (const [relPath, content] of pluginFiles) {
      mkdirSync(dirname(join(tempCache, relPath)), { recursive: true })
      writeFileSync(join(tempCache, relPath), content)
    }
    rmSync(cacheDir, { recursive: true, force: true })
    renameSync(tempCache, cacheDir)
  } catch (error) {
    rmSync(tempCache, { recursive: true, force: true })
    throw error
  }

  writeJsonAtomic(settingsPath, nextSettings)
  writeJsonAtomic(knownMarketplacesPath, nextMarketplaces)
  writeJsonAtomic(installedPluginsPath, nextInstalled)

  const wasPresent = Boolean(existingMarketplace || installedEntry)
  const changes = existingConflict
    ? [`marketplace ${pluginName} (${existingPath || existingSettingsPath} -> ${resolvedCheckout})`]
    : wasPresent
      ? [`${pluginId} updated to ${version}`]
      : []

  return {
    target: 'claude',
    home: claudeHome,
    action: wasPresent ? 'replaced' : 'installed',
    items: [
      {
        kind: 'plugin',
        name: pluginId,
        destination: claudeHome,
        action: wasPresent ? 'replaced' : 'installed',
        changes,
      },
    ],
  }
}

function defaultOpenCodeHome() {
  if (process.env.OPENCODE_CONFIG_HOME) return process.env.OPENCODE_CONFIG_HOME
  return process.env.XDG_CONFIG_HOME
    ? join(process.env.XDG_CONFIG_HOME, 'opencode')
    : join(homedir(), '.config', 'opencode')
}

export function install({
  checkout = CHECKOUT,
  claudeHome = process.env.CLAUDE_HOME || process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'),
  codexHome = process.env.CODEX_HOME || join(homedir(), '.codex'),
  cursorHome = process.env.CURSOR_HOME || join(homedir(), '.cursor'),
  opencodeHome = defaultOpenCodeHome(),
  agyHome = process.env[AGY_HOME_ENV] || AGY_DEFAULT_HOME,
  replace = false,
  targets = DEFAULT_TARGET_NAMES,
} = {}) {
  const skills = collectCheckoutSkills(checkout)
  const agents = collectCheckoutAgents(checkout)
  const results = []

  for (const target of targets) {
    if (target === 'claude') {
      results.push(installClaudeHome({ checkout, claudeHome, replace }))
      const localClaudeHome = join(checkout, '.claude-home')
      if (
        !process.env.CLAUDE_HOME &&
        !process.env.CLAUDE_CONFIG_DIR &&
        existsSync(localClaudeHome) &&
        resolve(localClaudeHome) !== resolve(claudeHome)
      ) {
        results.push(installClaudeHome({ checkout, claudeHome: localClaudeHome, replace }))
      }
    } else if (target === 'codex') {
      results.push(installSkillAndAgentHarness({ target: 'codex', home: codexHome, skills, agents, replace }))
    } else if (target === 'cursor') {
      results.push(installSkillAndAgentHarness({ target: 'cursor', home: cursorHome, skills, agents, replace }))
    } else if (target === 'opencode') {
      const commandChanged = checkOpenCodeCommand(opencodeHome, replace)
      results.push(installSkillAndAgentHarness({
        target: 'opencode',
        home: opencodeHome,
        skills,
        agents: toOpenCodeAgents(agents),
        replace,
      }))
      results.push(installOpenCodeCommand({ home: opencodeHome, replace, changed: commandChanged }))
    } else if (target === 'agy') {
      const commandChanged = checkAgyCommand(agyHome, replace)
      results.push(installSkillAndAgentHarness({
        target: 'agy',
        home: agyHome,
        skills: toAgySkills(skills, join(agyHome, 'skills', 'carapace')),
        agents: toAgyAgents(agents, join(agyHome, 'skills', 'carapace')),
        replace,
      }))
      results.push(installAgyCommand({ home: agyHome, replace, changed: commandChanged }))
    } else {
      throw new Error(`Unknown target: ${target}`)
    }
  }
  return results
}

function formatResult(result) {
  const lines = []
  for (const item of result.items) {
    if (item.action === 'current') {
      lines.push(`[${result.target}] ${item.name} at ${item.destination} already matches this checkout`)
    } else if (item.action === 'installed') {
      lines.push(`[${result.target}] Installed ${item.name} at ${item.destination}`)
    } else if (item.changes.length > 0) {
      lines.push(`[${result.target}] Replaced ${item.name} at ${item.destination}:\n${listed(item.changes)}`)
    } else {
      lines.push(`[${result.target}] Replaced ${item.name} at ${item.destination}`)
    }
  }
  return lines.join('\n')
}

function main() {
  let plan
  try {
    plan = commandPlan(process.argv.slice(2))
  } catch (error) {
    process.stderr.write(`${error.message}\n`)
    return 2
  }
  try {
    const results = install(plan)
    process.stdout.write(`${results.map(formatResult).join('\n')}\n`)
    return 0
  } catch (error) {
    process.stderr.write(`${error.message}\n`)
    return 1
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main()
