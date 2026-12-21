import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  commandPlan,
  emitAgentForTarget,
  formatHelp,
  formatInstallReport,
  install,
  resolveTargets,
  TARGET_ORDER,
  TARGETS,
  validateOpenCodeAgent,
} from './install.mjs'

const CLI = join(dirname(fileURLToPath(import.meta.url)), 'install.mjs')
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const temporaryRoots = []

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function temporaryRoot() {
  const root = mkdtempSync(join(tmpdir(), 'carapace-install-'))
  temporaryRoots.push(root)
  return root
}

function write(root, path, text) {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), text)
}

const DEMO_ADVISOR_AGENT = `---
description: "Advisor: research & options."
mode: subagent
permissions:
  - action: edit
    resource: "*"
    effect: deny
  - action: subagent
    resource: "*"
    effect: deny
---

Read-only advisor. Never edit or re-delegate.
`

const DEMO_CHALLENGER_AGENT = `---
description: Challenger.
mode: subagent
permissions:
  - action: edit
    resource: "*"
    effect: deny
  - action: subagent
    resource: "*"
    effect: deny
---

Read-only proof-only adversarial challenger.
`

const DEMO_VERIFIER_AGENT = `---
description: Verifier.
mode: subagent
permissions:
  - action: edit
    resource: "*"
    effect: deny
  - action: subagent
    resource: "*"
    effect: deny
---

Read-only independent verifier.
`

const DEMO_WORKER_AGENT = `---
description: Worker.
mode: subagent
permissions:
  - action: subagent
    resource: "*"
    effect: deny
---

Execution worker.
`

const AGENT_FILES = [
  'carapace-advisor.md',
  'carapace-challenger.md',
  'carapace-verifier.md',
  'carapace-worker.md',
]

const READ_ONLY_NAMES = new Set(['carapace-advisor', 'carapace-challenger', 'carapace-verifier'])

function demo() {
  const root = temporaryRoot()
  const checkout = join(root, 'checkout')
  for (const skillName of ['carapace', 'execution-plan-integrity', 'app-slop-audit']) {
    write(
      checkout,
      `skills/${skillName}/SKILL.md`,
      `---\nname: ${skillName}\ndescription: ${skillName} skill.\n---\n\n# ${skillName}\n`,
    )
  }
  write(checkout, 'skills/carapace/assets/status.mjs', 'export {}\n')
  write(checkout, 'skills/carapace/assets/.DS_Store', 'system\n')
  write(checkout, 'agents/carapace-advisor.md', DEMO_ADVISOR_AGENT)
  write(checkout, 'agents/carapace-challenger.md', DEMO_CHALLENGER_AGENT)
  write(checkout, 'agents/carapace-verifier.md', DEMO_VERIFIER_AGENT)
  write(checkout, 'agents/carapace-worker.md', DEMO_WORKER_AGENT)
  return {
    root,
    checkout,
    projectDir: join(root, 'project'),
    homes: {
      opencode: join(root, 'home-opencode'),
      claude: join(root, 'home-claude'),
      codex: join(root, 'home-codex'),
      agy: join(root, 'home-agy'),
    },
  }
}

function unescapeTomlBasic(raw) {
  let out = ''
  for (let i = 0; i < raw.length; i += 1) {
    if (raw[i] !== '\\') {
      out += raw[i]
      continue
    }
    const next = raw[++i]
    if (next === '\\') out += '\\'
    else if (next === '"') out += '"'
    else if (next === 'b') out += '\b'
    else if (next === 'f') out += '\f'
    else if (next === 'n') out += '\n'
    else if (next === 'r') out += '\r'
    else if (next === 't') out += '\t'
    else if (next === 'u') {
      const hex = raw.slice(i + 1, i + 5)
      out += String.fromCodePoint(parseInt(hex, 16))
      i += 4
    } else {
      throw new Error(`Invalid TOML escape \\${next}`)
    }
  }
  return out
}

function parseSimpleToml(text) {
  const result = {}
  let rest = text
  while (rest.trim().length > 0) {
    rest = rest.replace(/^\s+/, '')
    const keyMatch = /^([a-z_]+)\s*=\s*/.exec(rest)
    assert.ok(keyMatch, `Unexpected TOML token at: ${rest.slice(0, 40)}`)
    const key = keyMatch[1]
    rest = rest.slice(keyMatch[0].length)
    if (rest.startsWith('"""\n')) {
      rest = rest.slice(4)
      let raw = ''
      let closed = false
      for (let i = 0; i < rest.length; i += 1) {
        if (rest[i] === '\\') {
          raw += rest[i] + (rest[i + 1] ?? '')
          i += 1
          continue
        }
        if (rest.startsWith('"""', i)) {
          rest = rest.slice(i + 3)
          closed = true
          break
        }
        raw += rest[i]
      }
      assert.equal(closed, true, `Unterminated multiline TOML string for ${key}`)
      result[key] = unescapeTomlBasic(raw)
    } else if (rest.startsWith('"')) {
      let raw = ''
      let closed = false
      for (let i = 1; i < rest.length; i += 1) {
        if (rest[i] === '\\') {
          raw += rest[i] + (rest[i + 1] ?? '')
          i += 1
          continue
        }
        if (rest[i] === '"') {
          rest = rest.slice(i + 1)
          closed = true
          break
        }
        raw += rest[i]
      }
      assert.equal(closed, true, `Unterminated basic TOML string for ${key}`)
      result[key] = unescapeTomlBasic(raw)
    } else {
      throw new Error(`Unsupported TOML value for ${key}: ${rest.slice(0, 40)}`)
    }
  }
  return result
}

test('commandPlan requires explicit --target and --scope, supports aliases, --dry-run, --quiet, and --help (REQ-MH-1, REQ-MH-2)', () => {
  assert.deepEqual(commandPlan(['--help']), { help: true })
  assert.deepEqual(commandPlan(['-h']), { help: true })

  assert.deepEqual(commandPlan(['-t', 'claude-code,antigravity,claude', '-s', 'global']), {
    help: false,
    targets: ['claude', 'agy'],
    scope: 'global',
    projectDir: null,
    explicitProjectDir: false,
    replace: false,
    dryRun: false,
    quiet: false,
  })

  assert.deepEqual(commandPlan(['--target=all', '--scope=project', '--project-dir=./demo', '--replace', '--dry-run', '-q']), {
    help: false,
    targets: [...TARGET_ORDER],
    scope: 'project',
    projectDir: resolve('./demo'),
    explicitProjectDir: true,
    replace: true,
    dryRun: true,
    quiet: true,
  })

  // Missing required flags, bad values, duplicates, and global + --project-dir fail with usage error.
  for (const [args, pattern] of [
    [[], /Missing required --target flag/],
    [['--target', 'opencode'], /Missing required --scope flag/],
    [['--scope', 'global'], /Missing required --target flag/],
    [['--target', 'opencode', '--scope', 'user'], /Invalid --scope/],
    [['--target', 'opencode', '--scope', 'global', '--project-dir', './x'], /--project-dir cannot be used with --scope global/],
    [['--target', 'all,claude', '--scope', 'global'], /Do not combine "all"/],
    [['--target', 'claude,', '--scope', 'global'], /Empty target name/],
    [['--target', 'cursor', '--scope', 'global'], /Unknown target "cursor"/],
    [['--target', 'claude', '--target', 'codex', '--scope', 'global'], /Duplicate --target flag/],
    [['--target', 'claude', '--scope', 'global', '--scope', 'project'], /Duplicate --scope flag/],
    [['--target', 'claude', '--scope', 'global', '--replace', '--replace'], /Duplicate --replace flag/],
    [['--target', 'claude', '--scope', 'global', '--dry-run', '--dry-run'], /Duplicate --dry-run flag/],
    [['--target', 'claude', '--scope', 'global', '-q', '--quiet'], /Duplicate --quiet flag/],
    [['--target', '--scope', 'global'], /Missing value for --target/],
    [['--target', 'claude', '--scope', 'global', '--force'], /Unknown option "--force"/],
    [['--target', 'claude', '--scope', 'global', 'extra'], /Unexpected positional argument/],
  ]) {
    assert.throws(() => commandPlan(args), (err) => {
      assert.match(err.message, pattern)
      assert.match(err.message, /Example:/)
      assert.match(err.message, /--help/)
      return true
    }, `expected failure for args ${JSON.stringify(args)}`)
  }

  assert.deepEqual(resolveTargets('agy,opencode,claude-code,codex'), [...TARGET_ORDER])
})

test('CLI --help and -h exit 0 with target x scope paths, env overrides, exit codes, and examples (REQ-MH-2)', () => {
  for (const flag of ['--help', '-h']) {
    const res = spawnSync(process.execPath, [CLI, flag], { encoding: 'utf8' })
    assert.equal(res.status, 0, res.stderr)
    assert.equal(res.stdout, formatHelp())
    for (const expected of [
      '--target',
      '--scope',
      '--project-dir',
      '--replace',
      '--dry-run',
      '--quiet',
      'OPENCODE_CONFIG_HOME',
      'XDG_CONFIG_HOME',
      'CLAUDE_CONFIG_DIR',
      'CODEX_HOME',
      '.opencode/',
      '.claude/',
      '.codex/',
      '.agents/',
      '~/.gemini/config/',
      'Exit codes:',
      'Examples:',
    ]) {
      assert.ok(res.stdout.includes(expected), `help output must document ${expected}`)
    }
  }

  const missing = spawnSync(process.execPath, [CLI], { encoding: 'utf8' })
  assert.equal(missing.status, 2)
  assert.match(missing.stderr, /Missing required --target flag/)
})

test('all 4 targets install cleanly in global and project scopes with sibling skills, copy independence, and smart grouped logs (REQ-MH-3, REQ-MH-5)', () => {
  const { checkout, projectDir, homes } = demo()

  const globalResults = install({
    checkout,
    targets: 'all',
    scope: 'global',
    homes,
  })
  assert.deepEqual(globalResults.map((r) => [r.target, r.action]), [
    ['opencode', 'installed'],
    ['claude', 'installed'],
    ['codex', 'installed'],
    ['agy', 'installed'],
  ])

  for (const targetName of TARGET_ORDER) {
    const home = homes[targetName]
    assert.deepEqual(readdirSync(join(home, 'skills')).sort(), [
      'app-slop-audit',
      'carapace',
      'execution-plan-integrity',
    ])
    for (const skill of ['app-slop-audit', 'carapace', 'execution-plan-integrity']) {
      assert.equal(lstatSync(join(home, 'skills', skill)).isSymbolicLink(), false)
    }
    assert.equal(existsSync(join(home, 'skills', 'carapace', 'assets', '.DS_Store')), false)
    assert.equal(existsSync(join(home, 'opencode.json')), false)
    assert.equal(existsSync(join(home, 'settings.json')), false)
    assert.equal(existsSync(join(home, 'config.toml')), false)

    const ext = targetName === 'codex' ? '.toml' : '.md'
    assert.deepEqual(
      readdirSync(join(home, 'agents')).sort(),
      AGENT_FILES.map((f) => f.replace(/\.md$/, ext)),
    )
  }
  assert.deepEqual(readdirSync(join(homes.opencode, 'commands')), ['carapace.md'])
  assert.equal(existsSync(join(homes.claude, 'commands')), false)
  assert.equal(existsSync(join(homes.codex, 'commands')), false)
  assert.equal(existsSync(join(homes.agy, 'commands')), false)

  const report = formatInstallReport(globalResults, { scope: 'global' })
  assert.match(report, /\[opencode\] global .*: installed 3 skills, 4 agents, 1 command/)
  assert.match(report, /\[claude\] global .*: installed 3 skills, 4 agents/)
  assert.match(report, /\[codex\] global .*: installed 3 skills, 4 agents/)
  assert.match(report, /Hint: keep \[agents\] max_depth = 1 in Codex config\.toml/)
  assert.match(report, /Done: 4 installed\./)

  // Second run reports up to date and suppresses Codex hint.
  const second = install({ checkout, targets: 'all', scope: 'global', homes })
  assert.deepEqual(second.map((r) => r.action), ['current', 'current', 'current', 'current'])
  const secondReport = formatInstallReport(second, { scope: 'global' })
  assert.match(secondReport, /\[opencode\] global .*: up to date \(3 skills, 4 agents, 1 command\)/)
  assert.equal(secondReport.includes('max_depth'), false)
  assert.match(secondReport, /Done: 4 up to date\./)

  // Quiet mode prints only the final summary line.
  const quietReport = formatInstallReport(globalResults, { scope: 'global', quiet: true })
  assert.equal(quietReport, 'Done: 4 installed.')

  // Project scope installs into .opencode, .claude, .codex, .agents under projectDir.
  const projResults = install({
    checkout,
    targets: 'all',
    scope: 'project',
    projectDir,
    explicitProjectDir: true,
  })
  assert.deepEqual(projResults.map((r) => r.home), [
    join(projectDir, '.opencode'),
    join(projectDir, '.claude'),
    join(projectDir, '.codex'),
    join(projectDir, '.agents'),
  ])
  const projReport = formatInstallReport(projResults, { scope: 'project', projectDir })
  assert.match(projReport, /\[opencode\] project \(\.opencode\): installed 3 skills, 4 agents, 1 command/)
  assert.match(projReport, /\[agy\] project \(\.agents\): installed 3 skills, 4 agents/)
})

test('CLI supports env overrides, --project-dir, --dry-run, --quiet, and clean exit codes (REQ-MH-3, REQ-MH-4, REQ-MH-5)', () => {
  const root = temporaryRoot()
  const env = {
    ...process.env,
    OPENCODE_CONFIG_HOME: join(root, 'oc'),
    CLAUDE_CONFIG_DIR: join(root, 'cl'),
    CODEX_HOME: join(root, 'cx'),
  }
  const run = (...args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env })

  // --dry-run creates zero files or directories.
  const dry = run('--target', 'opencode,claude,codex', '--scope', 'global', '--dry-run')
  assert.equal(dry.status, 0, dry.stderr)
  assert.match(dry.stdout, /\[dry-run\] \[opencode\] global .*: would install 3 skills, 4 agents, 1 command/)
  assert.match(dry.stdout, /Done \(dry run\): 3 would install\./)
  assert.equal(existsSync(env.OPENCODE_CONFIG_HOME), false)
  assert.equal(existsSync(env.CLAUDE_CONFIG_DIR), false)
  assert.equal(existsSync(env.CODEX_HOME), false)

  // Real install with env overrides (verifying journey assets bundled verbatim too).
  const first = run('--target', 'opencode,claude,codex', '--scope', 'global')
  assert.equal(first.status, 0, first.stderr)
  assert.match(first.stdout, /Hint: keep \[agents\] max_depth = 1 in Codex config\.toml/)
  assert.match(first.stdout, /Done: 3 installed\./)

  const journeyRoot = join(env.OPENCODE_CONFIG_HOME, 'skills', 'carapace', 'assets', 'journey')
  assert.equal(existsSync(join(journeyRoot, 'viewer/mona-sans.woff2')), true)
  const sourceFont = readFileSync(join(REPO_ROOT, 'skills/carapace/assets/journey/viewer/mona-sans.woff2'))
  assert.equal(readFileSync(join(journeyRoot, 'viewer/mona-sans.woff2')).equals(sourceFont), true)

  // Quiet install on project scope prints only the summary line.
  const projectDir = join(root, 'proj')
  const quiet = run('--target', 'agy', '--scope', 'project', '--project-dir', projectDir, '--quiet')
  assert.equal(quiet.status, 0, quiet.stderr)
  assert.equal(quiet.stdout.trim(), 'Done: 1 installed.')
  assert.equal(existsSync(join(projectDir, '.agents', 'skills', 'carapace', 'SKILL.md')), true)
  assert.equal(existsSync(join(projectDir, '.agents', 'agents', 'carapace-verifier.md')), true)

  // Conflict returns exit 1 and rerun command preserves --target, --scope, --project-dir, and adds --replace.
  write(projectDir, '.agents/agents/carapace-worker.md', 'hand edited\n')
  const conflict = run('--target', 'agy', '--scope', 'project', '--project-dir', projectDir)
  assert.equal(conflict.status, 1)
  assert.match(conflict.stderr, /\[agy\] project \(\.agents\):/)
  assert.match(conflict.stderr, /carapace-worker\.md \(changed\)/)
  assert.match(conflict.stderr, new RegExp(`--target agy --scope project --project-dir .* --replace`))
})

test('all-or-nothing preflight refuses writes to target #1 when target #2 conflicts, and rejects checkout-inside-dest / leftovers (REQ-MH-4)', () => {
  const { checkout, homes } = demo()

  // Seed a conflict only on target #2 (claude); target #1 (opencode) does not exist yet.
  write(homes.claude, 'agents/carapace-worker.md', 'hand edited\n')
  assert.throws(
    () => install({ checkout, targets: ['opencode', 'claude'], scope: 'global', homes }),
    (err) => {
      assert.match(err.message, /nothing was written/)
      assert.match(err.message, /\[claude\] global/)
      assert.equal(err.message.includes('[opencode]'), false)
      assert.match(err.message, /node scripts\/install\.mjs --target opencode,claude --scope global --replace/)
      return true
    },
  )
  assert.equal(existsSync(homes.opencode), false, 'preflight conflict on target #2 must leave target #1 untouched')

  // Replace succeeds across both.
  const replaced = install({ checkout, targets: ['opencode', 'claude'], scope: 'global', homes, replace: true })
  assert.deepEqual(replaced.map((r) => r.action), ['installed', 'replaced'])
  const replacedReport = formatInstallReport(replaced, { scope: 'global' })
  assert.match(replacedReport, /installed 3 skills, 3 agents; replaced carapace-worker \(changed\)/)

  // Editing one installed agent and replacing reports '; 6 up to date'.
  write(homes.claude, 'agents/carapace-worker.md', 'edited again\n')
  const secondReplace = install({ checkout, targets: 'claude', scope: 'global', homes, replace: true })
  const secondReplaceReport = formatInstallReport(secondReplace, { scope: 'global' })
  assert.match(secondReplaceReport, /replaced carapace-worker \(changed\); 6 up to date/)

  // Leftover staging directory blocks install.
  mkdirSync(join(homes.codex, 'skills', '.carapace-install-leftover'), { recursive: true })
  assert.throws(
    () => install({ checkout, targets: 'codex', scope: 'global', homes, replace: true }),
    /stopped part-way/,
  )

  // Checkout inside destination is refused.
  const nestedDest = join(checkout, 'skills')
  assert.throws(
    () => install({ checkout, targets: 'agy', scope: 'global', homes: { agy: checkout } }),
    /This checkout is in/,
  )
  assert.equal(existsSync(nestedDest), true)
})

test('emitters enforce D-MODEL-INHERIT, no re-delegation, read-only edit block (keeping shell), and TOML escaping (REQ-MH-3, REQ-MH-6)', () => {
  const { checkout } = demo()
  const agents = AGENT_FILES.map((file) => {
    const name = file.slice(0, -3)
    return {
      name,
      file,
      path: `agents/${file}`,
      content: readFileSync(join(checkout, 'agents', file)),
    }
  })

  for (const agent of agents) {
    const readOnly = READ_ONLY_NAMES.has(agent.name)

    const ocText = emitAgentForTarget('opencode', agent).toString('utf8')
    assert.equal(ocText, agent.content.toString('utf8'))

    const claudeText = emitAgentForTarget('claude', agent).toString('utf8')
    assert.match(claudeText, /^---\nname: carapace-/)
    assert.match(claudeText, /^model: inherit$/m)
    if (readOnly) {
      assert.match(claudeText, /^disallowedTools: Agent, Edit, Write, MultiEdit, NotebookEdit$/m)
      assert.doesNotMatch(claudeText, /disallowedTools:.*Bash/)
    } else {
      assert.match(claudeText, /^disallowedTools: Agent$/m)
    }

    const agyText = emitAgentForTarget('agy', agent).toString('utf8')
    assert.match(agyText, /^model: inherit$/m)
    assert.match(agyText, /^mainAgent: false$/m)
    assert.match(agyText, /^subagent: true$/m)
    assert.match(agyText, /^inheritCustomizations: true$/m)
    const agyToolsBlock = /^tools:\n([\s\S]*?)^disallowedTools:/m.exec(agyText)?.[1] ?? ''
    const agyDisallowedBlock = /^disallowedTools:\n([\s\S]*?)^---/m.exec(agyText)?.[1] ?? ''
    assert.match(agyToolsBlock, /  - read_file/)
    assert.match(agyToolsBlock, /  - run_command/)
    assert.match(agyToolsBlock, /  - send_message/)
    assert.doesNotMatch(agyToolsBlock, /  - invoke_subagent/)
    assert.match(agyDisallowedBlock, /  - invoke_subagent/)
    if (readOnly) {
      assert.doesNotMatch(agyToolsBlock, /  - edit_file/)
      assert.doesNotMatch(agyToolsBlock, /  - write_file/)
      assert.match(agyDisallowedBlock, /  - edit_file/)
      assert.match(agyDisallowedBlock, /  - write_file/)
      assert.doesNotMatch(agyDisallowedBlock, /run_command/)
    } else {
      assert.match(agyToolsBlock, /  - edit_file/)
      assert.match(agyToolsBlock, /  - write_file/)
      assert.doesNotMatch(agyDisallowedBlock, /edit_file/)
    }

    const codexText = emitAgentForTarget('codex', agent).toString('utf8')
    assert.doesNotMatch(codexText, /^model\s*=/m)
    const parsed = parseSimpleToml(codexText)
    assert.equal(parsed.name, agent.name)
    assert.ok(parsed.description.length > 0)
    assert.ok(parsed.developer_instructions.length > 0)
  }

  // TOML escaping edge cases: backslashes, quotes, triple quotes, trailing quotes, tabs, control chars.
  const trickyBody = 'Path C:\\temp\\foo\t"quoted" and """triple"""\nEnds with quote"'
  const trickyDouble = 'Ends with two quotes""'
  for (const body of [trickyBody, trickyDouble, 'Ends with triple"""', 'Ends with four""""', 'Ends with slash\\']) {
    const trickyAgent = {
      name: 'carapace-worker',
      file: 'carapace-worker.md',
      path: 'agents/carapace-worker.md',
      content: Buffer.from(`---\ndescription: "Desc with \\"quotes\\" and C:\\\\dir"\nmode: subagent\npermissions:\n  - action: subagent\n    resource: "*"\n    effect: deny\n---\n\n${body}`),
    }
    const toml = emitAgentForTarget('codex', trickyAgent).toString('utf8')
    const parsed = parseSimpleToml(toml)
    assert.equal(parsed.name, 'carapace-worker')
    assert.equal(parsed.description, 'Desc with "quotes" and C:\\dir')
    assert.equal(parsed.developer_instructions, body)
  }
})

test('validateOpenCodeAgent enforces source invariants and fails before creating any target directory', () => {
  const badCases = [
    [
      'legacy model: inherit frontmatter',
      'carapace-worker',
      '---\nmodel: inherit\ndescription: Worker.\nmode: subagent\npermissions:\n  - action: subagent\n    resource: "*"\n    effect: deny\n---\n\nBody.\n',
      /forbidden legacy frontmatter/,
    ],
    [
      'legacy tools: frontmatter',
      'carapace-worker',
      '---\ndescription: Worker.\ntools: Read\nmode: subagent\npermissions:\n  - action: subagent\n    resource: "*"\n    effect: deny\n---\n\nBody.\n',
      /forbidden legacy frontmatter/,
    ],
    [
      'missing mode: subagent',
      'carapace-worker',
      '---\ndescription: Worker.\npermissions:\n  - action: subagent\n    resource: "*"\n    effect: deny\n---\n\nBody.\n',
      /must declare mode: subagent/,
    ],
    [
      'missing subagent deny permission',
      'carapace-worker',
      '---\ndescription: Worker.\nmode: subagent\npermissions: []\n---\n\nBody.\n',
      /must deny subagent/,
    ],
    [
      'verifier missing edit deny permission',
      'carapace-verifier',
      '---\ndescription: Verifier.\nmode: subagent\npermissions:\n  - action: subagent\n    resource: "*"\n    effect: deny\n---\n\nBody.\n',
      /must deny edit/,
    ],
    [
      'legacy carapace:* reference in body',
      'carapace-worker',
      '---\ndescription: Worker.\nmode: subagent\npermissions:\n  - action: subagent\n    resource: "*"\n    effect: deny\n---\n\nNever spawn carapace:*.\n',
      /non-OpenCode legacy references/,
    ],
  ]

  for (const [label, name, content, pattern] of badCases) {
    assert.throws(
      () => validateOpenCodeAgent({ name, file: `${name}.md`, path: `agents/${name}.md`, content: Buffer.from(content) }),
      pattern,
      `validateOpenCodeAgent must reject ${label}`,
    )
    const { checkout, homes } = demo()
    write(checkout, `agents/${name}.md`, content)
    assert.throws(() => install({ checkout, targets: 'all', scope: 'global', homes }), pattern, `install must reject ${label}`)
    for (const targetName of TARGET_ORDER) {
      assert.equal(existsSync(homes[targetName]), false, `install must not create ${targetName} home on ${label}`)
    }
  }
})

test('real checkout ships 4 agents that emit cleanly for all 4 targets in temp dirs', () => {
  assert.deepEqual(readdirSync(join(REPO_ROOT, 'agents')).sort(), AGENT_FILES)
  const { homes } = demo()
  const results = install({ checkout: REPO_ROOT, targets: 'all', scope: 'global', homes })
  assert.deepEqual(results.map((r) => [r.target, r.action]), [
    ['opencode', 'installed'],
    ['claude', 'installed'],
    ['codex', 'installed'],
    ['agy', 'installed'],
  ])
  for (const file of AGENT_FILES) {
    assert.equal(
      readFileSync(join(homes.opencode, 'agents', file), 'utf8'),
      readFileSync(join(REPO_ROOT, 'agents', file), 'utf8'),
    )
    const tomlFile = file.replace(/\.md$/, '.toml')
    const parsed = parseSimpleToml(readFileSync(join(homes.codex, 'agents', tomlFile), 'utf8'))
    assert.equal(parsed.name, file.slice(0, -3))
    assert.ok(parsed.description.length > 0)
  }
  assert.equal(typeof TARGETS.agy.emitAgent, 'function')
})
