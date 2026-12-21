#!/usr/bin/env node

// Drop-in multi-harness installer for carapace (opencode, claude, codex, agy).
// Requires explicit --target and --scope (zero silent defaults).
// Bundles all sibling skills together and translates agents into each harness's native format.
// Never reads, edits, or generates opencode.json(c), settings.json, or config.toml.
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
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const CHECKOUT = fileURLToPath(new URL('..', import.meta.url))
const SKILL_PARTS = ['SKILL.md', 'agents', 'assets', 'references']
const READ_ONLY_AGENTS = new Set(['carapace-advisor', 'carapace-challenger', 'carapace-verifier'])
export const TARGET_ORDER = Object.freeze(['opencode', 'claude', 'codex', 'agy'])
const TARGET_ALIASES = Object.freeze({
  opencode: 'opencode',
  claude: 'claude',
  'claude-code': 'claude',
  codex: 'codex',
  agy: 'agy',
  antigravity: 'agy',
})
const SCOPES = new Set(['global', 'project'])

const OPENCODE_COMMAND = `---
description: Carapace orchestration - execution plans, audits, and worker batches
---

Load the \`@carapace\` skill and follow it for this request: $ARGUMENTS
`

const USAGE_EXAMPLE = 'node scripts/install.mjs --target opencode --scope global'

function usageError(message) {
  return new Error(
    `${message}\nExample: ${USAGE_EXAMPLE}\nRun node scripts/install.mjs --help for usage, targets, paths, and examples.`,
  )
}

function normalizeNewlines(text) {
  return text.replace(/\r\n?/g, '\n')
}

function yamlDoubleQuote(value) {
  return JSON.stringify(normalizeNewlines(String(value)))
}

function escapeTomlBasicString(value) {
  let out = '"'
  for (const char of String(value)) {
    const code = char.codePointAt(0)
    if (char === '\\') out += '\\\\'
    else if (char === '"') out += '\\"'
    else if (char === '\b') out += '\\b'
    else if (char === '\f') out += '\\f'
    else if (char === '\n') out += '\\n'
    else if (char === '\r') out += '\\r'
    else if (char === '\t') out += '\\t'
    else if (code < 0x20 || code === 0x7f) out += `\\u${code.toString(16).padStart(4, '0')}`
    else out += char
  }
  return `${out}"`
}

function formatTomlMultiline(value) {
  const normalized = normalizeNewlines(String(value))
  let out = ''
  let quoteRun = 0
  for (let i = 0; i < normalized.length; i += 1) {
    const char = normalized[i]
    const code = char.codePointAt(0)
    if (char === '"') {
      quoteRun += 1
      if (quoteRun === 3) {
        out += '\\"'
        quoteRun = 0
      } else {
        out += '"'
      }
      continue
    }
    quoteRun = 0
    if (char === '\\') out += '\\\\'
    else if (char === '\b') out += '\\b'
    else if (char === '\f') out += '\\f'
    else if (char === '\t' || char === '\n') out += char
    else if (code < 0x20 || code === 0x7f) out += `\\u${code.toString(16).padStart(4, '0')}`
    else out += char
  }
  // Escape any trailing unescaped quote run (1 or 2) so it cannot merge with the closing """.
  if (quoteRun > 0) {
    out = `${out.slice(0, -quoteRun)}${'\\"'.repeat(quoteRun)}`
  }
  return `"""\n${out}"""`
}

function unquoteYamlScalar(raw) {
  const trimmed = raw.trim()
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      return JSON.parse(trimmed)
    } catch {
      return trimmed.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\')
    }
  }
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/''/g, "'")
  }
  return trimmed
}

function parseSourceAgent(agent) {
  const text = normalizeNewlines(agent.content.toString('utf8'))
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text)
  if (!match) throw new Error(`${agent.path} has no Markdown frontmatter block`)
  const [, frontmatter, body] = match
  const descMatch = /^description:\s*(.+)$/m.exec(frontmatter)
  const description = descMatch ? unquoteYamlScalar(descMatch[1]) : ''
  return {
    name: agent.name,
    file: agent.file,
    path: agent.path,
    description,
    frontmatter,
    body: body.replace(/^\n+/, ''),
    content: agent.content,
    readOnly: READ_ONLY_AGENTS.has(agent.name),
  }
}

export const TARGETS = Object.freeze({
  opencode: Object.freeze({
    name: 'opencode',
    globalHome: (env = process.env) => {
      if (env.OPENCODE_CONFIG_HOME) return env.OPENCODE_CONFIG_HOME
      return env.XDG_CONFIG_HOME
        ? join(env.XDG_CONFIG_HOME, 'opencode')
        : join(homedir(), '.config', 'opencode')
    },
    projectSubdir: '.opencode',
    agentExt: '.md',
    emitAgent: (agent) => agent.content,
    extraFiles: () => [
      {
        kind: 'command',
        name: 'carapace',
        relPath: join('commands', 'carapace.md'),
        fileLabel: 'carapace.md',
        content: Buffer.from(OPENCODE_COMMAND, 'utf8'),
      },
    ],
    postInstallHint: null,
  }),
  claude: Object.freeze({
    name: 'claude',
    globalHome: (env = process.env) => env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'),
    projectSubdir: '.claude',
    agentExt: '.md',
    emitAgent: (agent) => {
      const parsed = parseSourceAgent(agent)
      const disallowedTools = parsed.readOnly
        ? 'Agent, Edit, Write, MultiEdit, NotebookEdit'
        : 'Agent'
      const lines = [
        '---',
        `name: ${parsed.name}`,
        `description: ${yamlDoubleQuote(parsed.description)}`,
        'model: inherit',
        `disallowedTools: ${disallowedTools}`,
        '---',
        '',
        parsed.body,
      ]
      return Buffer.from(lines.join('\n'), 'utf8')
    },
    extraFiles: () => [],
    postInstallHint: null,
  }),
  codex: Object.freeze({
    name: 'codex',
    globalHome: (env = process.env) => env.CODEX_HOME || join(homedir(), '.codex'),
    projectSubdir: '.codex',
    agentExt: '.toml',
    emitAgent: (agent) => {
      const parsed = parseSourceAgent(agent)
      const content = [
        `name = ${escapeTomlBasicString(parsed.name)}`,
        `description = ${escapeTomlBasicString(parsed.description)}`,
        `developer_instructions = ${formatTomlMultiline(parsed.body)}`,
        '',
      ].join('\n')
      return Buffer.from(content, 'utf8')
    },
    extraFiles: () => [],
    postInstallHint:
      'Hint: keep [agents] max_depth = 1 in Codex config.toml to prevent recursive re-delegation (config.toml is never edited).',
  }),
  agy: Object.freeze({
    name: 'agy',
    globalHome: () => join(homedir(), '.gemini', 'config'),
    projectSubdir: '.agents',
    agentExt: '.md',
    emitAgent: (agent) => {
      const parsed = parseSourceAgent(agent)
      const tools = parsed.readOnly
        ? ['read_file', 'run_command', 'search_web', 'send_message', 'manage_task']
        : ['read_file', 'edit_file', 'write_file', 'run_command', 'search_web', 'send_message', 'manage_task']
      const disallowed = parsed.readOnly
        ? ['invoke_subagent', 'edit_file', 'write_file']
        : ['invoke_subagent']
      const lines = [
        '---',
        `name: ${parsed.name}`,
        `description: ${yamlDoubleQuote(parsed.description)}`,
        'model: inherit',
        'mainAgent: false',
        'subagent: true',
        'inheritCustomizations: true',
        'tools:',
        ...tools.map((tool) => `  - ${tool}`),
        'disallowedTools:',
        ...disallowed.map((tool) => `  - ${tool}`),
        '---',
        '',
        parsed.body,
      ]
      return Buffer.from(lines.join('\n'), 'utf8')
    },
    extraFiles: () => [],
    postInstallHint: null,
  }),
})

export function formatHelp() {
  return `carapace installer — drop-in skills, agents, and commands for multiple harnesses.
Installs real independent copies (never symlinks) and never edits harness config files
(opencode.json(c), settings.json, or config.toml).

Usage:
  node scripts/install.mjs --target <list> --scope <global|project> [options]

Required flags:
  -t, --target <list>     Target harness(es): opencode, claude, codex, agy, or all.
                          Comma-separated lists allowed (e.g. claude,agy).
                          Aliases: claude-code -> claude, antigravity -> agy.
  -s, --scope <scope>     Install scope: global or project (no silent default).

Options:
      --project-dir <dir> Repo root for --scope project (default: cwd; rejected with global).
      --replace           Replace existing files/folders that differ from this checkout.
      --dry-run           Run full preflight and print planned changes without writing.
  -q, --quiet             Errors and final summary line only (suppresses per-target lines and hints).
  -h, --help              Show this help and exit 0.

Target x Scope paths (all 3 sibling skills install together under <root>/skills/):
  Target    Global scope                                        Project scope       Extra output
  opencode  $OPENCODE_CONFIG_HOME / $XDG_CONFIG_HOME/opencode   <dir>/.opencode/    commands/carapace.md
            (fallback: ~/.config/opencode/)
  claude    $CLAUDE_CONFIG_DIR (fallback: ~/.claude/)           <dir>/.claude/      agents/*.md (model: inherit)
  codex     $CODEX_HOME (fallback: ~/.codex/)                   <dir>/.codex/       agents/*.toml (no model pin)
  agy       ~/.gemini/config/                                   <dir>/.agents/      agents/*.md (model: inherit)

Exit codes:
  0  Success or --help
  1  Preflight refusal or write error (zero partial writes across targets)
  2  CLI usage error

Examples:
  node scripts/install.mjs --target opencode --scope global
  node scripts/install.mjs --target claude,agy --scope project --project-dir ./my-app
  node scripts/install.mjs --target all --scope global --dry-run
  node scripts/install.mjs --target codex --scope global --replace
`
}

export function resolveTargets(raw) {
  const values = Array.isArray(raw) ? raw : String(raw ?? '').split(',')
  if (values.length === 0) throw usageError('Missing value for --target.')
  let sawAll = false
  const selected = new Set()
  for (const entry of values) {
    const token = String(entry).trim().toLowerCase()
    if (!token) throw usageError(`Empty target name in --target "${Array.isArray(raw) ? raw.join(',') : raw}".`)
    if (token === 'all') {
      sawAll = true
      continue
    }
    const mapped = TARGET_ALIASES[token]
    if (!mapped) {
      throw usageError(`Unknown target "${token}". Expected one of: opencode, claude, codex, agy, all (aliases: claude-code, antigravity).`)
    }
    selected.add(mapped)
  }
  if (sawAll && selected.size > 0) {
    throw usageError('Do not combine "all" with specific targets in --target.')
  }
  return sawAll ? [...TARGET_ORDER] : TARGET_ORDER.filter((name) => selected.has(name))
}

export function commandPlan(args) {
  if (args.includes('-h') || args.includes('--help')) {
    return { help: true }
  }

  let targetRaw = null
  let scope = null
  let projectDir = null
  let replace = false
  let dryRun = false
  let quiet = false

  const readValue = (index, flag, inlineValue) => {
    if (inlineValue !== undefined) {
      if (inlineValue.length === 0) throw usageError(`Missing value for ${flag}.`)
      return { value: inlineValue, consumed: 0 }
    }
    const next = args[index + 1]
    if (next === undefined || next.startsWith('-')) {
      throw usageError(`Missing value for ${flag}.`)
    }
    return { value: next, consumed: 1 }
  }

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]
    const eqIndex = arg.indexOf('=')
    const flag = eqIndex >= 0 ? arg.slice(0, eqIndex) : arg
    const inlineValue = eqIndex >= 0 ? arg.slice(eqIndex + 1) : undefined

    if (flag === '-t' || flag === '--target') {
      if (targetRaw !== null) throw usageError('Duplicate --target flag. Pass a comma-separated list instead.')
      const res = readValue(i, flag, inlineValue)
      targetRaw = res.value
      i += res.consumed
    } else if (flag === '-s' || flag === '--scope') {
      if (scope !== null) throw usageError('Duplicate --scope flag.')
      const res = readValue(i, flag, inlineValue)
      scope = res.value.trim().toLowerCase()
      i += res.consumed
    } else if (flag === '--project-dir') {
      if (projectDir !== null) throw usageError('Duplicate --project-dir flag.')
      const res = readValue(i, flag, inlineValue)
      projectDir = res.value
      i += res.consumed
    } else if (flag === '--replace' && inlineValue === undefined) {
      if (replace) throw usageError('Duplicate --replace flag.')
      replace = true
    } else if (flag === '--dry-run' && inlineValue === undefined) {
      if (dryRun) throw usageError('Duplicate --dry-run flag.')
      dryRun = true
    } else if ((flag === '-q' || flag === '--quiet') && inlineValue === undefined) {
      if (quiet) throw usageError(`Duplicate ${flag} flag.`)
      quiet = true
    } else if (arg.startsWith('-')) {
      throw usageError(`Unknown option "${arg}".`)
    } else {
      throw usageError(`Unexpected positional argument "${arg}".`)
    }
  }

  if (targetRaw === null) throw usageError('Missing required --target flag.')
  const targets = resolveTargets(targetRaw)

  if (scope === null) throw usageError('Missing required --scope flag (global or project).')
  if (!SCOPES.has(scope)) {
    throw usageError(`Invalid --scope "${scope}". Expected "global" or "project".`)
  }
  if (projectDir !== null && scope === 'global') {
    throw usageError('--project-dir cannot be used with --scope global.')
  }

  return {
    help: false,
    targets,
    scope,
    projectDir: scope === 'project' ? resolve(projectDir ?? process.cwd()) : null,
    explicitProjectDir: scope === 'project' && projectDir !== null,
    replace,
    dryRun,
    quiet,
  }
}

function frontmatterName(path, kind) {
  if (!existsSync(path)) throw new Error(`Missing ${kind} file: ${path}`)
  const front = /^---\n([\s\S]*?)\n---\n/.exec(normalizeNewlines(readFileSync(path, 'utf8')))?.[1] ?? ''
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
  const text = normalizeNewlines(agent.content.toString('utf8'))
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

export function emitAgentForTarget(targetName, agent) {
  const target = TARGETS[targetName]
  if (!target) throw new Error(`Unknown target "${targetName}"`)
  return target.emitAgent(agent)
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
  const conflict = present && changes.length > 0 && !replace
    ? { kind: 'skill', name: skill.name, destination, changes }
    : null
  return { kind: 'skill', name: skill.name, skill, destination, prefix, present: Boolean(present), changes, conflict }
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

function preflightFile({ kind, name, destination, fileLabel, content, notFileMessage, replace }) {
  const present = lstatSync(destination, { throwIfNoEntry: false })
  if (present && !present.isFile()) {
    throw new Error(notFileMessage)
  }
  const changed = Boolean(present) && !readFileSync(destination).equals(content)
  const changes = changed ? [`${fileLabel} (changed)`] : []
  const conflict = changed && !replace
    ? { kind, name, destination, changes }
    : null
  return { kind, name, destination, fileLabel, content, present: Boolean(present), changed, changes, conflict }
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

function commitFile({ kind, name, destination, content, present, changed, changes }) {
  if (present && !changed) {
    return { kind, name, destination, action: 'current', changes: [] }
  }
  writeFileAtomic({ destination, content, prefix: name })
  const action = present ? 'replaced' : 'installed'
  return { kind, name, destination, action, changes }
}

function dryRunItem({ kind, name, destination, present, changed, changes }) {
  const hasChange = kind === 'skill' ? changes.length > 0 : changed
  const action = !present ? 'would-install' : hasChange ? 'would-replace' : 'current'
  return { kind, name, destination, action, changes }
}

function summarizeAction(items, { dryRun }) {
  if (dryRun) {
    if (items.some((item) => item.action === 'would-replace')) return 'would-replace'
    if (items.some((item) => item.action === 'would-install')) return 'would-install'
    return 'current'
  }
  if (items.some((item) => item.action === 'replaced')) return 'replaced'
  if (items.some((item) => item.action === 'installed')) return 'installed'
  return 'current'
}

function shellQuoteIfNeeded(value) {
  return /[\s"'$`\\]/.test(value) ? JSON.stringify(value) : value
}

export function formatRerunCommand({ targets, scope, projectDir = null, explicitProjectDir = false }) {
  const parts = ['node', 'scripts/install.mjs', '--target', targets.join(','), '--scope', scope]
  if (scope === 'project' && explicitProjectDir && projectDir) {
    parts.push('--project-dir', shellQuoteIfNeeded(projectDir))
  }
  parts.push('--replace')
  return parts.join(' ')
}

function resolveTargetHome(targetName, { scope, projectDir, homes, env }) {
  if (homes && targetName in homes && homes[targetName]) return homes[targetName]
  const target = TARGETS[targetName]
  if (scope === 'project') return join(projectDir, target.projectSubdir)
  return target.globalHome(env)
}

function formatConflictError(conflictGroups, { targets, scope, projectDir, explicitProjectDir }) {
  const lines = ['Install refused because existing files differ from this checkout (nothing was written):']
  for (const group of conflictGroups) {
    lines.push(`[${group.target}] ${scope} (${displayPath(group.home, { scope, projectDir })}):`)
    for (const conflict of group.conflicts) {
      lines.push(`  - ${conflict.name} at ${conflict.destination}:`)
      for (const change of conflict.changes) {
        lines.push(`      ${change}`)
      }
    }
  }
  lines.push(`Rerun with: ${formatRerunCommand({ targets, scope, projectDir, explicitProjectDir })}`)
  return lines.join('\n')
}

export function install({
  checkout = CHECKOUT,
  targets: rawTargets,
  scope,
  projectDir = null,
  explicitProjectDir = false,
  homes = null,
  env = process.env,
  replace = false,
  dryRun = false,
} = {}) {
  const targets = resolveTargets(rawTargets)
  if (!SCOPES.has(scope)) {
    throw usageError(`Invalid or missing --scope "${scope ?? ''}". Expected "global" or "project".`)
  }
  if (projectDir !== null && scope === 'global') {
    throw usageError('--project-dir cannot be used with --scope global.')
  }
  const resolvedProjectDir = scope === 'project' ? resolve(projectDir ?? process.cwd()) : null

  const skills = collectCheckoutSkills(checkout)
  const agents = collectCheckoutAgents(checkout)

  // Preflight every target and item before mutating anything on disk.
  const targetPlans = []
  const conflictGroups = []
  for (const targetName of targets) {
    const target = TARGETS[targetName]
    const home = resolveTargetHome(targetName, { scope, projectDir: resolvedProjectDir, homes, env })
    const skillsRoot = join(home, 'skills')
    const agentsRoot = join(home, 'agents')

    const skillPlans = skills.map((skill) => preflightSkill({ skill, skillsRoot, replace }))
    const agentPlans = agents.map((agent) => {
      const fileLabel = `${agent.name}${target.agentExt}`
      const destination = join(agentsRoot, fileLabel)
      return preflightFile({
        kind: 'agent',
        name: agent.name,
        destination,
        fileLabel,
        content: target.emitAgent(agent),
        notFileMessage: `${destination} is not a file: move it away to install ${agent.name} there`,
        replace,
      })
    })
    const extraPlans = target.extraFiles().map((extra) => {
      const destination = join(home, extra.relPath)
      return preflightFile({
        kind: extra.kind,
        name: extra.name,
        destination,
        fileLabel: extra.fileLabel,
        content: extra.content,
        notFileMessage: `${destination} is not a file: move it away to install ${extra.name} there`,
        replace,
      })
    })

    const conflicts = [...skillPlans, ...agentPlans, ...extraPlans]
      .map((item) => item.conflict)
      .filter(Boolean)
    if (conflicts.length > 0) {
      conflictGroups.push({ target: targetName, home, conflicts })
    }
    targetPlans.push({ targetName, target, home, skillsRoot, skillPlans, agentPlans, extraPlans })
  }

  if (conflictGroups.length > 0) {
    throw new Error(formatConflictError(conflictGroups, {
      targets,
      scope,
      projectDir: resolvedProjectDir,
      explicitProjectDir,
    }))
  }

  return targetPlans.map(({ targetName, target, home, skillsRoot, skillPlans, agentPlans, extraPlans }) => {
    const items = dryRun
      ? [...skillPlans, ...agentPlans, ...extraPlans].map(dryRunItem)
      : [
          ...skillPlans.map((plan) => writeSkillFolder({ ...plan, skillsRoot })),
          ...agentPlans.map((plan) => commitFile(plan)),
          ...extraPlans.map((plan) => commitFile(plan)),
        ]
    const action = summarizeAction(items, { dryRun })
    const hint = !dryRun && (action === 'installed' || action === 'replaced') ? target.postInstallHint : null
    return { target: targetName, scope, home, action, items, hint }
  })
}

function displayPath(targetPath, { scope, projectDir }) {
  if (scope === 'project' && projectDir) {
    const rel = relative(projectDir, targetPath)
    if (rel && !rel.startsWith('..') && !isAbsolute(rel)) return rel.split(sep).join('/')
  }
  const home = homedir()
  if (home && (targetPath === home || targetPath.startsWith(`${home}${sep}`))) {
    return `~${targetPath.slice(home.length).split(sep).join('/')}`
  }
  return targetPath
}

function pluralize(count, singular, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`
}

function countByKind(items) {
  const counts = { skill: 0, agent: 0, command: 0 }
  for (const item of items) {
    if (item.kind in counts) counts[item.kind] += 1
  }
  const parts = []
  if (counts.skill > 0) parts.push(pluralize(counts.skill, 'skill'))
  if (counts.agent > 0) parts.push(pluralize(counts.agent, 'agent'))
  if (counts.command > 0) parts.push(pluralize(counts.command, 'command'))
  return parts.join(', ')
}

function formatChangedItems(items) {
  return items.map((item) => {
    if (item.changes && item.changes.length > 0) {
      if (item.changes.length === 1) {
        const change = item.changes[0]
        const singleFileMatch = /^([^ ]+) \((added|changed|removed)\)$/.exec(change)
        if (singleFileMatch && item.kind !== 'skill') {
          return `${item.name} (${singleFileMatch[2]})`
        }
        return `${item.name} (${change})`
      }
      return `${item.name} (${item.changes.length} changes)`
    }
    return item.name
  }).join(', ')
}

export function formatInstallReport(results, { scope, projectDir = null, dryRun = false, quiet = false } = {}) {
  const lines = []
  const counts = { installed: 0, replaced: 0, 'would-install': 0, 'would-replace': 0, current: 0 }

  for (const result of results) {
    counts[result.action] = (counts[result.action] ?? 0) + 1
    if (quiet) continue

    const prefix = dryRun ? '[dry-run] ' : ''
    const location = displayPath(result.home, { scope: result.scope ?? scope, projectDir })
    const header = `${prefix}[${result.target}] ${result.scope ?? scope} (${location})`

    if (result.action === 'current') {
      const label = dryRun ? 'would make no changes' : 'up to date'
      lines.push(`${header}: ${label} (${countByKind(result.items)})`)
      continue
    }

    const installed = result.items.filter((i) => i.action === 'installed' || i.action === 'would-install')
    const replaced = result.items.filter((i) => i.action === 'replaced' || i.action === 'would-replace')
    const unchanged = result.items.filter((i) => i.action === 'current')
    const clauses = []

    if (installed.length > 0) {
      clauses.push(`${dryRun ? 'would install' : 'installed'} ${countByKind(installed)}`)
    }
    if (replaced.length > 0) {
      clauses.push(`${dryRun ? 'would replace' : 'replaced'} ${formatChangedItems(replaced)}`)
    }
    if (unchanged.length > 0) {
      clauses.push(`${unchanged.length} up to date`)
    }

    lines.push(`${header}: ${clauses.join('; ')}`)
    if (result.hint) lines.push(`  ${result.hint}`)
  }

  const summaryParts = []
  if (dryRun) {
    if (counts['would-install'] > 0) summaryParts.push(`${counts['would-install']} would install`)
    if (counts['would-replace'] > 0) summaryParts.push(`${counts['would-replace']} would replace`)
    if (counts.current > 0) summaryParts.push(`${counts.current} up to date`)
    lines.push(summaryParts.length > 0 ? `Done (dry run): ${summaryParts.join(', ')}.` : 'Done (dry run): no changes needed.')
  } else {
    if (counts.installed > 0) summaryParts.push(`${counts.installed} installed`)
    if (counts.replaced > 0) summaryParts.push(`${counts.replaced} replaced`)
    if (counts.current > 0) summaryParts.push(`${counts.current} up to date`)
    lines.push(`Done: ${summaryParts.join(', ')}.`)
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
  if (plan.help) {
    process.stdout.write(formatHelp())
    return 0
  }
  try {
    const results = install(plan)
    process.stdout.write(`${formatInstallReport(results, plan)}\n`)
    return 0
  } catch (error) {
    process.stderr.write(`${error.message}\n`)
    return 1
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main()
