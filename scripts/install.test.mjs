import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { OPENCODE_BODY_REPLACEMENTS, commandPlan, install, toOpenCodeAgents } from './install.mjs'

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

const DEMO_ADVISOR_AGENT =
  '---\nname: carapace-advisor\nmodel: inherit\ndescription: Advisor.\ntools: Read, Glob, Grep, Bash\n---\n\n' +
  "3. **Model inheritance (`D-MODEL-INHERIT`)**: You inherit the orchestrator's live model via `model: inherit`. " +
  'Any copy-ready orchestration prompt you emit must tell the orchestrator to spawn `carapace:*` agents **without** an Agent `model` parameter (omit it entirely) so workers inherit the orchestrator session model.\n'

const DEMO_HEAVY_AGENT =
  '---\nname: carapace-heavy\nmodel: inherit\ndescription: Heavy.\ntools: Read, Write, Edit, Bash, Glob, Grep\n---\n\n' +
  "- **Model inheritance & no re-delegation**: You run on the orchestrator's live model via frontmatter `model: inherit`. " +
  'Your tool allowlist excludes `Agent`, so re-delegation is impossible.\n'

function demo() {
  const root = temporaryRoot()
  const checkout = join(root, 'checkout')
  write(checkout, 'skills/carapace/SKILL.md', '---\nname: carapace\ndescription: Orchestrates flow.\n---\n\n# Carapace\n\nTask from the user: $ARGUMENTS\n\nRun `node <carapace-skill-path>/assets/status.mjs --prompt "<$ARGUMENTS>"`.\n')
  write(checkout, 'skills/carapace/assets/status.mjs', 'export {}\n')
  write(checkout, 'skills/carapace/assets/.DS_Store', 'system\n')
  write(checkout, 'agents/carapace-advisor.md', DEMO_ADVISOR_AGENT)
  write(checkout, 'agents/carapace-heavy.md', DEMO_HEAVY_AGENT)
  return {
    checkout,
    opencodeHome: join(root, 'opencode'),
  }
}

test('commandPlan defaults to opencode, parses --replace and --target, and rejects unknown flags/targets', () => {
  assert.deepEqual(commandPlan([]), { replace: false, targets: ['opencode'] })
  assert.deepEqual(commandPlan(['--replace']), { replace: true, targets: ['opencode'] })
  assert.deepEqual(commandPlan(['--target', 'opencode']), { replace: false, targets: ['opencode'] })
  assert.deepEqual(commandPlan(['--target', 'all', '--replace']), { replace: true, targets: ['opencode'] })
  assert.throws(() => commandPlan(['--force']), /Usage: node scripts\/install\.mjs/)
  assert.throws(() => commandPlan(['--target', 'claude']), /Usage: node scripts\/install\.mjs/)
  assert.throws(() => commandPlan(['--target', 'vscode']), /Usage: node scripts\/install\.mjs/)
  assert.throws(() => commandPlan(['--replace', '--replace']), /Usage: node scripts\/install\.mjs/)
})

test('the default install populates OpenCode drop-in skills, agents, and command, and a second run reports current', () => {
  const { checkout, opencodeHome } = demo()
  const first = install({ checkout, opencodeHome })
  assert.deepEqual(first.map((r) => [r.target, r.action]), [
    ['opencode', 'installed'],
    ['opencode', 'installed'],
  ])
  assert.deepEqual(readdirSync(join(opencodeHome, 'skills')).sort(), ['carapace'])
  assert.deepEqual(readdirSync(join(opencodeHome, 'agents')).sort(), [
    'carapace-advisor.md',
    'carapace-heavy.md',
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

test('CLI defaults to OpenCode using OPENCODE_CONFIG_HOME without requiring .claude-plugin/plugin.json', () => {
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
  assert.deepEqual(readdirSync(join(env.OPENCODE_CONFIG_HOME, 'skills')).sort(), [
    'app-slop-audit',
    'carapace',
    'execution-plan-integrity',
  ])
  assert.deepEqual(readdirSync(join(env.OPENCODE_CONFIG_HOME, 'agents')).sort(), [
    'carapace-advisor.md',
    'carapace-careful.md',
    'carapace-fable.md',
    'carapace-heavy.md',
    'carapace-light.md',
    'carapace-medium.md',
  ])
  assert.deepEqual(readdirSync(join(env.OPENCODE_CONFIG_HOME, 'commands')), ['carapace.md'])

  const second = run('--target', 'opencode')
  assert.equal(second.status, 0, second.stderr)
  assert.match(second.stdout, /\[opencode\] carapace at .* already matches this checkout/)

  assert.equal(run('--bad-flag').status, 2)
})

test('opencode agent output drops legacy fields and permissions deny re-delegation', () => {
  const { checkout, opencodeHome } = demo()
  install({ checkout, opencodeHome })

  const source = readFileSync(join(checkout, 'agents/carapace-heavy.md'), 'utf8')
  assert.match(source, /^model: inherit$/m)
  const worker = readFileSync(join(opencodeHome, 'agents', 'carapace-heavy.md'), 'utf8')
  assert.doesNotMatch(worker, /^(name|model|tools):/m)
  assert.doesNotMatch(worker, /mcp__carapace__step|model: inherit|via frontmatter/)
  assert.match(worker, /^mode: subagent$/m)
  assert.match(worker, /action: subagent/)
  assert.match(worker, /effect: deny/)
  assert.match(worker, /because OpenCode subagents inherit the parent session model/)
  assert.match(worker, /OpenCode permissions deny the `subagent` action, so re-delegation is impossible\./)

  const advisor = readFileSync(join(opencodeHome, 'agents', 'carapace-advisor.md'), 'utf8')
  assert.doesNotMatch(advisor, /^(name|model|tools):/m)
  assert.doesNotMatch(advisor, /model: inherit/)
  assert.match(advisor, /action: edit/)
  assert.match(advisor, /action: subagent/)
  assert.match(advisor, /without\*\* a `model` override/)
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

  write(opencodeHome, 'agents/carapace-heavy.md', 'hand edited\n')
  assert.throws(
    () => install({ checkout, opencodeHome }),
    /carapace-heavy\.md \(changed\)[\s\S]*Rerun with --replace/,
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

test('opencode agent transform fails loudly when any OPENCODE_BODY_REPLACEMENTS entry matches zero times (REQ-RW-11)', () => {
  assert.equal(OPENCODE_BODY_REPLACEMENTS.length, 4)

  const assertUnmatchedError = (fn, expectedPhrases) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof Error)
      assert.match(error.message, /unmatched OPENCODE_BODY_REPLACEMENTS/)
      for (const phrase of expectedPhrases) {
        assert.ok(error.message.includes(phrase), `expected error to include unmatched phrase: ${phrase}`)
      }
      return true
    })
  }

  for (const [from] of OPENCODE_BODY_REPLACEMENTS) {
    const mutatedAdvisor = DEMO_ADVISOR_AGENT.replaceAll(from, 'altered upstream phrase.')
    const mutatedHeavy = DEMO_HEAVY_AGENT.replaceAll(from, 'altered upstream phrase.')
    const agents = [
      {
        name: 'carapace-advisor',
        file: 'carapace-advisor.md',
        path: 'agents/carapace-advisor.md',
        content: Buffer.from(mutatedAdvisor, 'utf8'),
      },
      {
        name: 'carapace-heavy',
        file: 'carapace-heavy.md',
        path: 'agents/carapace-heavy.md',
        content: Buffer.from(mutatedHeavy, 'utf8'),
      },
    ]

    assertUnmatchedError(() => toOpenCodeAgents(agents), [from])

    const { checkout, opencodeHome } = demo()
    write(checkout, 'agents/carapace-advisor.md', mutatedAdvisor)
    write(checkout, 'agents/carapace-heavy.md', mutatedHeavy)
    assertUnmatchedError(() => install({ checkout, opencodeHome }), [from])
    assert.equal(existsSync(opencodeHome), false)
  }

  assertUnmatchedError(
    () => toOpenCodeAgents([]),
    OPENCODE_BODY_REPLACEMENTS.map(([from]) => from),
  )
})

test('real checkout agents keep D-MODEL-INHERIT frontmatter, remove mcp__carapace__step, and pass OpenCode transform', () => {
  const checkoutRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
  const expectedFiles = [
    'carapace-advisor.md',
    'carapace-careful.md',
    'carapace-fable.md',
    'carapace-heavy.md',
    'carapace-light.md',
    'carapace-medium.md',
  ]
  assert.deepEqual(readdirSync(join(checkoutRoot, 'agents')).sort(), expectedFiles)

  for (const file of expectedFiles) {
    const content = readFileSync(join(checkoutRoot, 'agents', file), 'utf8')
    const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(content)
    assert.ok(match, `${file} must have YAML frontmatter`)
    const [, frontmatter, body] = match
    assert.match(frontmatter, /^model: inherit$/m, `${file} must keep model: inherit`)
    assert.doesNotMatch(frontmatter, /^effort:/m, `${file} must omit frontmatter effort:`)
    assert.doesNotMatch(content, /mcp__carapace__step/, `${file} must not reference Claude-only mcp__carapace__step`)
    const toolsLine = /^tools:\s*(.+)$/m.exec(frontmatter)?.[1] ?? ''
    assert.ok(toolsLine.length > 0, `${file} must declare tools:`)
    assert.doesNotMatch(toolsLine, /\bAgent\b/, `${file} tools: must exclude Agent`)
    assert.doesNotMatch(content, /Always use `pnpm`/i, `${file} must not hardcode Always use \`pnpm\``)
    if (file !== 'carapace-advisor.md') {
      assert.ok(body.includes('agents.packageManager'), `${file} must honor agents.packageManager`)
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
    const transformed = readFileSync(join(opencodeHome, 'agents', file), 'utf8')
    const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(transformed)?.[1] ?? ''
    assert.doesNotMatch(frontmatter, /^(name|model|tools|effort):/m, `OpenCode ${file} must strip legacy frontmatter`)
    assert.match(frontmatter, /^mode: subagent$/m)
    assert.match(transformed, /action: subagent/)
    assert.match(transformed, /effect: deny/)
    assert.doesNotMatch(transformed, /mcp__carapace__step|model: inherit|Always use `pnpm`/i)
    if (file !== 'carapace-advisor.md') {
      assert.match(transformed, /The bar in the brief is the whole bar/i, `OpenCode ${file} must keep worker.md scope bar rule`)
      assert.match(transformed, /report pre-existing base problems in one line/i, `OpenCode ${file} must keep base-problem rule`)
    }
  }
})
