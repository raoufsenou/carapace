import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { commandPlan, install, validateOpenCodeAgent } from './install.mjs'

const CLI = join(dirname(fileURLToPath(import.meta.url)), 'install.mjs')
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
description: Advisor.
mode: subagent
permissions:
  - action: edit
    resource: "*"
    effect: deny
  - action: subagent
    resource: "*"
    effect: deny
---

You inherit the orchestrator's live model because OpenCode subagents inherit the parent session model.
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

You inherit the orchestrator's live model because OpenCode subagents inherit the parent session model.
`

function demo() {
  const root = temporaryRoot()
  const checkout = join(root, 'checkout')
  write(
    checkout,
    'skills/carapace/SKILL.md',
    '---\nname: carapace\ndescription: Orchestrates flow.\n---\n\n# Carapace\n\nTask from the user: $ARGUMENTS\n',
  )
  write(checkout, 'skills/carapace/assets/status.mjs', 'export {}\n')
  write(checkout, 'skills/carapace/assets/.DS_Store', 'system\n')
  write(checkout, 'agents/carapace-advisor.md', DEMO_ADVISOR_AGENT)
  write(checkout, 'agents/carapace-challenger.md', DEMO_CHALLENGER_AGENT)
  write(checkout, 'agents/carapace-verifier.md', DEMO_VERIFIER_AGENT)
  write(checkout, 'agents/carapace-worker.md', DEMO_WORKER_AGENT)
  return {
    checkout,
    opencodeHome: join(root, 'opencode'),
  }
}

test('commandPlan accepts only bare or --replace and rejects legacy --target or unknown flags (REQ-NC-4)', () => {
  assert.deepEqual(commandPlan([]), { replace: false })
  assert.deepEqual(commandPlan(['--replace']), { replace: true })
  assert.throws(() => commandPlan(['--force']), /Usage: node scripts\/install\.mjs \[--replace\]/)
  assert.throws(() => commandPlan(['--target', 'opencode']), /Usage: node scripts\/install\.mjs \[--replace\]/)
  assert.throws(() => commandPlan(['--target', 'all']), /Usage: node scripts\/install\.mjs \[--replace\]/)
  assert.throws(() => commandPlan(['--replace', '--replace']), /Usage: node scripts\/install\.mjs \[--replace\]/)
})

test('the default install populates OpenCode drop-in skills, native V2 agents, and command, and a second run reports current', () => {
  const { checkout, opencodeHome } = demo()
  const first = install({ checkout, opencodeHome })
  assert.deepEqual(first.map((r) => [r.target, r.action]), [
    ['opencode', 'installed'],
    ['opencode', 'installed'],
  ])
  assert.deepEqual(readdirSync(join(opencodeHome, 'skills')).sort(), ['carapace'])
  assert.deepEqual(readdirSync(join(opencodeHome, 'agents')).sort(), [
    'carapace-advisor.md',
    'carapace-challenger.md',
    'carapace-verifier.md',
    'carapace-worker.md',
  ])
  assert.deepEqual(readdirSync(join(opencodeHome, 'commands')), ['carapace.md'])
  assert.equal(existsSync(join(opencodeHome, 'opencode.json')), false)
  assert.equal(existsSync(join(opencodeHome, 'opencode.jsonc')), false)

  const command = readFileSync(join(opencodeHome, 'commands', 'carapace.md'), 'utf8')
  assert.match(command, /@carapace/)
  assert.match(command, /\$ARGUMENTS/)

  const second = install({ checkout, opencodeHome })
  assert.deepEqual(second.map((r) => [r.target, r.action]), [
    ['opencode', 'current'],
    ['opencode', 'current'],
  ])
})

test('CLI installs to OPENCODE_CONFIG_HOME with all 3 skills and 4 native OpenCode V2 agents', () => {
  const root = temporaryRoot()
  const env = {
    ...process.env,
    OPENCODE_CONFIG_HOME: join(root, 'opencode'),
  }
  const run = (...args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env })

  const first = run()
  assert.equal(first.status, 0, first.stderr)
  assert.match(first.stdout, /\[opencode\] Installed carapace /)
  assert.match(first.stdout, /\[opencode\] Installed execution-plan-integrity /)
  assert.match(first.stdout, /\[opencode\] Installed app-slop-audit /)
  assert.match(first.stdout, /\[opencode\] Installed carapace-advisor /)
  assert.match(first.stdout, /\[opencode\] Installed carapace-challenger /)
  assert.match(first.stdout, /\[opencode\] Installed carapace-verifier /)
  assert.match(first.stdout, /\[opencode\] Installed carapace-worker /)
  assert.deepEqual(readdirSync(join(env.OPENCODE_CONFIG_HOME, 'skills')).sort(), [
    'app-slop-audit',
    'carapace',
    'execution-plan-integrity',
  ])
  assert.deepEqual(readdirSync(join(env.OPENCODE_CONFIG_HOME, 'agents')).sort(), [
    'carapace-advisor.md',
    'carapace-challenger.md',
    'carapace-verifier.md',
    'carapace-worker.md',
  ])
  assert.deepEqual(readdirSync(join(env.OPENCODE_CONFIG_HOME, 'commands')), ['carapace.md'])
  assert.equal(existsSync(join(env.OPENCODE_CONFIG_HOME, 'skills', 'carapace', 'agents')), false)

  const journeyRoot = join(env.OPENCODE_CONFIG_HOME, 'skills', 'carapace', 'assets', 'journey')
  for (const rel of [
    'image.mjs',
    'layout.mjs',
    'builder.mjs',
    'cli.mjs',
    'journey.test.mjs',
    'viewer/runtime.js',
    'viewer/viewer.css',
    'viewer/mona-sans.woff2',
  ]) {
    assert.equal(existsSync(join(journeyRoot, rel)), true, `installed carapace must include assets/journey/${rel}`)
  }
  const sourceFont = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'skills/carapace/assets/journey/viewer/mona-sans.woff2'))
  const installedFont = readFileSync(join(journeyRoot, 'viewer/mona-sans.woff2'))
  assert.equal(installedFont.equals(sourceFont), true, 'installed mona-sans.woff2 must match source bytes verbatim')

  const second = run()
  assert.equal(second.status, 0, second.stderr)
  assert.match(second.stdout, /\[opencode\] carapace at .* already matches this checkout/)

  assert.equal(run('--bad-flag').status, 2)
  assert.equal(run('--target', 'opencode').status, 2)
})

test('validateOpenCodeAgent enforces native OpenCode V2 frontmatter and fails before writing to disk (REQ-NC-4)', () => {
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
      'challenger missing edit deny permission',
      'carapace-challenger',
      '---\ndescription: Challenger.\nmode: subagent\npermissions:\n  - action: subagent\n    resource: "*"\n    effect: deny\n---\n\nBody.\n',
      /must deny edit/,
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

    const { checkout, opencodeHome } = demo()
    write(checkout, `agents/${name}.md`, content)
    assert.throws(() => install({ checkout, opencodeHome }), pattern, `install must reject ${label}`)
    assert.equal(existsSync(opencodeHome), false, `install must not create opencodeHome on ${label}`)
  }
})

test('opencode command, agents, and skills are replace-gated and installed copies stay independent', () => {
  const { checkout, opencodeHome } = demo()
  install({ checkout, opencodeHome })
  const sourceSkill = readFileSync(join(checkout, 'skills', 'carapace', 'SKILL.md'))

  write(opencodeHome, 'commands/carapace.md', 'hand edited\n')
  assert.throws(
    () => install({ checkout, opencodeHome }),
    /carapace\.md \(changed\)[\s\S]*Rerun with --replace/,
  )
  install({ checkout, opencodeHome, replace: true })

  write(opencodeHome, 'agents/carapace-worker.md', 'hand edited\n')
  assert.throws(
    () => install({ checkout, opencodeHome }),
    /carapace-worker\.md \(changed\)[\s\S]*Rerun with --replace/,
  )
  install({ checkout, opencodeHome, replace: true })

  write(opencodeHome, 'skills/carapace/SKILL.md', 'hand edited\n')
  assert.throws(
    () => install({ checkout, opencodeHome }),
    /SKILL\.md \(changed\)[\s\S]*Rerun with --replace/,
  )
  assert.deepEqual(readFileSync(join(checkout, 'skills', 'carapace', 'SKILL.md')), sourceSkill)

  install({ checkout, opencodeHome, replace: true })
  const current = install({ checkout, opencodeHome })
  assert.deepEqual(current.map((result) => result.action), ['current', 'current'])
})

test('real checkout ships 4 native OpenCode V2 agents with zero legacy Claude/pstack leaks (REQ-AR-1, REQ-AR-7)', () => {
  const checkoutRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
  const expectedFiles = [
    'carapace-advisor.md',
    'carapace-challenger.md',
    'carapace-verifier.md',
    'carapace-worker.md',
  ]
  const readOnlyFiles = new Set(['carapace-advisor.md', 'carapace-challenger.md', 'carapace-verifier.md'])
  assert.deepEqual(readdirSync(join(checkoutRoot, 'agents')).sort(), expectedFiles)

  for (const file of expectedFiles) {
    const content = readFileSync(join(checkoutRoot, 'agents', file), 'utf8')
    const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(content)
    assert.ok(match, `${file} must have YAML frontmatter`)
    const [, frontmatter, body] = match
    assert.doesNotMatch(frontmatter, /^(name|model|tools|effort):/m, `${file} must be native OpenCode V2 without legacy frontmatter`)
    assert.match(frontmatter, /^mode: subagent$/m, `${file} must declare mode: subagent`)
    assert.match(frontmatter, /action: subagent/, `${file} must deny subagent`)
    assert.match(frontmatter, /effect: deny/)
    if (readOnlyFiles.has(file)) {
      assert.match(frontmatter, /action: edit/, `${file} must deny edit`)
    }
    assert.doesNotMatch(content, /mcp__carapace__step|model: inherit|carapace:\*|worker\.md|Always use `pnpm`/i, `${file} must have zero legacy/leaked prose`)
    if (file === 'carapace-worker.md') {
      assert.ok(body.includes('agents.packageManager'), `${file} must honor agents.packageManager`)
      assert.match(body, /The bar in the brief is the whole bar/i, `${file} must keep scope bar rule`)
      assert.match(body, /report pre-existing base problems in one line/i, `${file} must keep base-problem rule`)
      assert.match(body, /During `execute`.*never.*write `<completionProofs\.directory>\/<STEP>\.json`/i, `${file} must enforce execute/verify proof boundary`)
    }
  }

  const opencodeHome = join(temporaryRoot(), 'opencode-real')
  const results = install({ checkout: checkoutRoot, opencodeHome })
  assert.deepEqual(results.map((r) => [r.target, r.action]), [
    ['opencode', 'installed'],
    ['opencode', 'installed'],
  ])
  assert.deepEqual(readdirSync(join(opencodeHome, 'agents')).sort(), expectedFiles)
  for (const file of expectedFiles) {
    assert.equal(
      readFileSync(join(opencodeHome, 'agents', file), 'utf8'),
      readFileSync(join(checkoutRoot, 'agents', file), 'utf8'),
      `installed ${file} must match native V2 source verbatim`,
    )
  }
})
