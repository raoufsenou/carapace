#!/usr/bin/env node

// Installs carapace into OpenCode (~/.config/opencode or $OPENCODE_CONFIG_HOME / $XDG_CONFIG_HOME/opencode).
// OpenCode receives drop-in skills, transformed V2 agents, and commands/carapace.md; no opencode.json(c) is written.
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
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const CHECKOUT = fileURLToPath(new URL('..', import.meta.url))
const SKILL_PARTS = ['SKILL.md', 'agents', 'assets', 'references']
const TARGET_NAMES = ['opencode']
const DEFAULT_TARGET_NAMES = ['opencode']
const USAGE = 'Usage: node scripts/install.mjs [--replace] [--target opencode|all]'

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
// install loudly instead of shipping an OpenCode agent with stale frontmatter/tool prose.
export const OPENCODE_BODY_REPLACEMENTS = [
  ["You run on the orchestrator's live model via frontmatter `model: inherit`.", "You inherit the orchestrator's live model because OpenCode subagents inherit the parent session model."],
  ['via `model: inherit`.', 'because OpenCode subagents inherit the parent session model.'],
  ['Your tool allowlist excludes `Agent`, so re-delegation is impossible.', 'OpenCode permissions deny the `subagent` action, so re-delegation is impossible.'],
  [
    'tell the orchestrator to spawn `carapace:*` agents **without** an Agent `model` parameter (omit it entirely) so workers inherit the orchestrator session model.',
    'tell the orchestrator to spawn `carapace-*` subagents **without** a `model` override so workers inherit the orchestrator session model.',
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
  const transformedBody = body
    .split('\n')
    .filter((line) => !(line.startsWith('- **Progress reporting**:') && line.includes('mcp__carapace__step')))
    .join('\n')
  return `---\n${[...frontmatter, 'mode: subagent', 'permissions:', ...permissions].join('\n')}\n---\n${transformedBody}`
}

function finalizeOpenCodeAgent(agent, content) {
  if (/^(name|model|tools):/m.test(content.split('---\n')[1]) || content.includes('mcp__carapace__step') || content.includes('model: inherit')) {
    throw new Error(`${agent.path} transform left deprecated or non-OpenCode fields in the OpenCode output`)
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

const OPENCODE_COMMAND = `---
description: Carapace orchestration - execution plans, audits, and worker batches
---

Load the \`@carapace\` skill and follow it for this request: $ARGUMENTS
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

function defaultOpenCodeHome() {
  if (process.env.OPENCODE_CONFIG_HOME) return process.env.OPENCODE_CONFIG_HOME
  return process.env.XDG_CONFIG_HOME
    ? join(process.env.XDG_CONFIG_HOME, 'opencode')
    : join(homedir(), '.config', 'opencode')
}

export function install({
  checkout = CHECKOUT,
  opencodeHome = defaultOpenCodeHome(),
  replace = false,
  targets = DEFAULT_TARGET_NAMES,
} = {}) {
  const skills = collectCheckoutSkills(checkout)
  const agents = collectCheckoutAgents(checkout)
  const results = []

  for (const target of targets) {
    if (target === 'opencode') {
      const commandChanged = checkOpenCodeCommand(opencodeHome, replace)
      results.push(installSkillAndAgentHarness({
        target: 'opencode',
        home: opencodeHome,
        skills,
        agents: toOpenCodeAgents(agents),
        replace,
      }))
      results.push(installOpenCodeCommand({ home: opencodeHome, replace, changed: commandChanged }))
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
