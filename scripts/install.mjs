#!/usr/bin/env node

// Installs carapace into OpenCode (~/.config/opencode or $OPENCODE_CONFIG_HOME / $XDG_CONFIG_HOME/opencode).
// OpenCode receives drop-in skills, native V2 subagents, and commands/carapace.md; no opencode.json(c) is written.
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
const READ_ONLY_AGENTS = new Set(['carapace-advisor', 'carapace-challenger', 'carapace-verifier'])
const USAGE = 'Usage: node scripts/install.mjs [--replace]'

const OPENCODE_COMMAND = `---
description: Carapace orchestration - execution plans, audits, and worker batches
---

Load the \`@carapace\` skill and follow it for this request: $ARGUMENTS
`

export function commandPlan(args) {
  if (args.length === 0) return { replace: false }
  if (args.length === 1 && args[0] === '--replace') return { replace: true }
  throw new Error(USAGE)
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

function hasDeniedPermission(frontmatter, action) {
  const pattern = new RegExp(
    `^\\s*-\\s*action:\\s*${action}\\s*\\n\\s*resource:\\s*"\\*"\\s*\\n\\s*effect:\\s*deny\\s*$`,
    'm',
  )
  return pattern.test(frontmatter)
}

export function validateOpenCodeAgent(agent) {
  const text = agent.content.toString('utf8')
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text)
  if (!match) throw new Error(`${agent.path} has no Markdown frontmatter block`)
  const [, frontmatter, body] = match

  if (/^(name|model|tools|effort):/m.test(frontmatter)) {
    throw new Error(`${agent.path} contains forbidden legacy frontmatter (name, model, tools, or effort)`)
  }
  if (!/^description:\s*\S/m.test(frontmatter)) {
    throw new Error(`${agent.path} frontmatter must declare description`)
  }
  if (!/^mode:\s*subagent\s*$/m.test(frontmatter)) {
    throw new Error(`${agent.path} frontmatter must declare mode: subagent`)
  }
  if (!hasDeniedPermission(frontmatter, 'subagent')) {
    throw new Error(`${agent.path} frontmatter permissions must deny subagent`)
  }
  if (READ_ONLY_AGENTS.has(agent.name) && !hasDeniedPermission(frontmatter, 'edit')) {
    throw new Error(`${agent.path} frontmatter permissions must deny edit`)
  }
  if (body.includes('mcp__carapace__step') || body.includes('model: inherit') || body.includes('carapace:*')) {
    throw new Error(`${agent.path} contains non-OpenCode legacy references (mcp__carapace__step, model: inherit, or carapace:*)`)
  }
  return agent
}

function collectCheckoutAgents(checkout) {
  const agentsDir = join(checkout, 'agents')
  if (!existsSync(agentsDir)) return []
  const entries = readdirSync(agentsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md') && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort()

  return entries.map((file) => {
    const name = file.slice(0, -'.md'.length)
    if (!/^[a-z0-9-]+$/.test(name)) {
      throw new Error(`agents/${file} has an invalid agent filename: use lowercase letters, digits, and hyphens`)
    }
    const path = join(agentsDir, file)
    return validateOpenCodeAgent({ name, file, path, content: readFileSync(path) })
  })
}

function preflightSkill({ skill, skillsRoot, replace }) {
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
  const changes = present ? differences(skill.files, destination) : []
  if (present && changes.length > 0 && !replace) {
    throw new Error(`${destination} differs from this checkout:\n${listed(changes)}\nRerun with --replace to replace it.`)
  }
  return { skill, destination, prefix, present: Boolean(present), changes }
}

function writeSkillFolder({ skill, skillsRoot, destination, prefix, present, changes }) {
  if (present && changes.length === 0) {
    return { kind: 'skill', name: skill.name, destination, action: 'current', changes }
  }
  mkdirSync(skillsRoot, { recursive: true })
  const work = mkdtempSync(join(skillsRoot, prefix))
  const next = join(work, 'next')
  const previous = join(work, 'previous')
  try {
    for (const [path, content] of skill.files) {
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
  return { kind: 'skill', name: skill.name, destination, action: present ? 'replaced' : 'installed', changes }
}

function preflightFile({ destination, fileLabel, content, replace, notFileMessage }) {
  const present = lstatSync(destination, { throwIfNoEntry: false })
  if (present && !present.isFile()) {
    throw new Error(notFileMessage)
  }
  const changed = Boolean(present) && !readFileSync(destination).equals(content)
  if (changed && !replace) {
    throw new Error(`${destination} differs from this checkout:\n- ${fileLabel} (changed)\nRerun with --replace to replace it.`)
  }
  return { destination, fileLabel, content, present: Boolean(present), changed }
}

function writeFileAtomic({ destination, content, prefix }) {
  mkdirSync(dirname(destination), { recursive: true })
  const temp = join(dirname(destination), `.${prefix}-install-${process.pid}-${Date.now()}.tmp`)
  try {
    writeFileSync(temp, content)
    renameSync(temp, destination)
  } catch (error) {
    rmSync(temp, { force: true })
    throw error
  }
}

function commitFile({ kind, name, destination, fileLabel, content, present, changed }) {
  if (present && !changed) {
    return { kind, name, destination, action: 'current', changes: [] }
  }
  writeFileAtomic({ destination, content, prefix: name })
  const action = present ? 'replaced' : 'installed'
  return { kind, name, destination, action, changes: changed ? [`${fileLabel} (changed)`] : [] }
}

function summarizeAction(items) {
  return items.some((item) => item.action === 'replaced')
    ? 'replaced'
    : items.some((item) => item.action === 'installed')
      ? 'installed'
      : 'current'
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
} = {}) {
  const skills = collectCheckoutSkills(checkout)
  const agents = collectCheckoutAgents(checkout)
  const skillsRoot = join(opencodeHome, 'skills')
  const agentsRoot = join(opencodeHome, 'agents')
  const commandDestination = join(opencodeHome, 'commands', 'carapace.md')
  const commandBuffer = Buffer.from(OPENCODE_COMMAND, 'utf8')

  // Preflight all skills, agents, and the slash command before mutating anything on disk.
  const skillPlans = skills.map((skill) => preflightSkill({ skill, skillsRoot, replace }))
  const agentPlans = agents.map((agent) => ({
    kind: 'agent',
    name: agent.name,
    ...preflightFile({
      destination: join(agentsRoot, agent.file),
      fileLabel: agent.file,
      content: agent.content,
      replace,
      notFileMessage: `${join(agentsRoot, agent.file)} is not a file: move it away to install ${agent.name} there`,
    }),
  }))
  const commandPlanItem = {
    kind: 'command',
    name: 'carapace',
    ...preflightFile({
      destination: commandDestination,
      fileLabel: 'carapace.md',
      content: commandBuffer,
      replace,
      notFileMessage: `${commandDestination} is not a file: move it away to install the carapace command there`,
    }),
  }

  const harnessItems = [
    ...skillPlans.map((plan) => writeSkillFolder({ ...plan, skillsRoot })),
    ...agentPlans.map((plan) => commitFile(plan)),
  ]
  const commandItem = commitFile(commandPlanItem)

  return [
    { target: 'opencode', home: opencodeHome, action: summarizeAction(harnessItems), items: harnessItems },
    { target: 'opencode', home: opencodeHome, action: commandItem.action, items: [commandItem] },
  ]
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
