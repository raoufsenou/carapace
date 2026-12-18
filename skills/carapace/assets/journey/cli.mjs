#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { buildJourney, validateJourney } from './builder.mjs';
import { inspectImage } from './image.mjs';
import { layoutJourney } from './layout.mjs';

const HELP = `journey — Build interactive pan-and-zoom UI journey canvases from verified captures.

Usage:
  node cli.mjs layout <spec.json> [-o <journey.json>] [--build <dir>] [--base-dir <dir>] [--spine-gap <n>] [--max-branch-cols <n>]
  node cli.mjs layout --inspect <image> [...]
  node cli.mjs validate <journey.json>
  node cli.mjs build <journey.json> --output <dir>

Options:
  -o, --output <dir|file>  Output directory (for build) or journey JSON file (for layout)
  --build <dir>            Also validate and export static site into <dir> (for layout)
  --base-dir <dir>         Base directory for resolving relative asset paths (for layout)
  --spine-gap <number>     Horizontal gap between main-spine nodes (for layout)
  --max-branch-cols <n>    Maximum columns inside auto-laid-out branches (for layout)
  --inspect                Inspect PNG/JPEG/WebP dimensions and SHA-256 checksums (for layout)
  -h, --help               Show this help message
`;

async function runLayout(filesArg, options) {
  if (options.inspect) {
    if (!filesArg.length) throw new Error('Missing image path(s). Usage: node cli.mjs layout --inspect <image> [...]');
    const results = [];
    for (const filePath of filesArg) {
      const info = await inspectImage(filePath);
      results.push({ ...info, path: filePath });
    }
    console.log(JSON.stringify(results.length === 1 ? results[0] : results, null, 2));
    return;
  }

  const fileArg = filesArg[0];
  if (!fileArg) throw new Error('Missing spec JSON path. Usage: node cli.mjs layout <spec.json> [-o <journey.json>] [--build <dir>]');
  if (options.build && !options.output) {
    throw new Error('--build requires --output so journey.json is written alongside assets/');
  }

  const specPath = path.resolve(fileArg);
  const baseDir = options.baseDir ? path.resolve(options.baseDir) : path.dirname(specPath);
  const spec = JSON.parse(await readFile(specPath, 'utf-8'));

  const layoutOpts = { baseDir };
  if (options.spineGap !== undefined) {
    const gap = Number(options.spineGap);
    if (!Number.isInteger(gap) || gap < 0) throw new Error(`Invalid --spine-gap: ${options.spineGap}`);
    layoutOpts.spineGap = gap;
  }
  if (options.maxBranchCols !== undefined) {
    const cols = Number(options.maxBranchCols);
    if (!Number.isInteger(cols) || cols <= 0) throw new Error(`Invalid --max-branch-cols: ${options.maxBranchCols}`);
    layoutOpts.maxBranchCols = cols;
  }

  const journey = await layoutJourney(spec, layoutOpts);
  const rendered = JSON.stringify(journey, null, 2) + '\n';

  if (options.output) {
    const outPath = path.resolve(options.output);
    const outDir = path.dirname(outPath);
    if (options.build && Object.keys(journey.screens || {}).length > 0 && outDir !== baseDir) {
      const hasAssets = await stat(path.join(outDir, 'assets')).then(s => s.isDirectory()).catch(() => false);
      if (!hasAssets) {
        throw new Error(
          `--output directory (${outDir}) does not contain assets/; write journey.json alongside assets/ (e.g. ${path.join(baseDir, 'journey.json')}) or copy assets/ there first.`,
        );
      }
    }
    await mkdir(outDir, { recursive: true });
    await writeFile(outPath, rendered, 'utf-8');
    const branchCount = (journey.branches || []).length;
    console.log(
      `Wrote ${outPath}: ${Object.keys(journey.screens || {}).length} screens, ` +
      `${journey.graph.nodes.length} main nodes, ${branchCount} branches ` +
      `(${journey.graph.width}x${journey.graph.height})`,
    );
    if (options.build) {
      const result = await buildJourney({ input: outPath, output: options.build });
      console.log(`Built ${result.id}: ${result.screenshots} verified captures → ${result.indexPath}`);
    }
  } else {
    process.stdout.write(rendered);
  }
}

async function runValidate(fileArg) {
  if (!fileArg) throw new Error('Missing journey JSON path. Usage: node cli.mjs validate <journey.json>');
  const resolved = path.resolve(fileArg);
  const data = JSON.parse(await readFile(resolved, 'utf-8'));
  const files = await validateJourney(data, { baseDir: path.dirname(resolved), checkFiles: true });
  const branchCount = (data.branches || []).length;
  console.log(`Valid ${data.id}: ${files.size} verified captures, ${data.graph.nodes.length} main nodes, ${branchCount} branches`);
}

async function runBuild(fileArg, outputArg) {
  if (!fileArg) throw new Error('Missing journey JSON path. Usage: node cli.mjs build <journey.json> --output <dir>');
  if (!outputArg) throw new Error('Missing --output <dir>. Usage: node cli.mjs build <journey.json> --output <dir>');
  const result = await buildJourney({ input: fileArg, output: outputArg });
  console.log(`Built ${result.id}: ${result.screenshots} verified captures → ${result.indexPath}`);
}

export async function runCli(argv = process.argv.slice(2)) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      output: { type: 'string', short: 'o' },
      build: { type: 'string' },
      'base-dir': { type: 'string' },
      'spine-gap': { type: 'string' },
      'max-branch-cols': { type: 'string' },
      inspect: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });

  const [command, ...rest] = positionals;
  if (values.help || !command || command === 'help') {
    console.log(HELP);
    return;
  }

  if (command === 'layout') {
    await runLayout(rest, {
      output: values.output,
      build: values.build,
      baseDir: values['base-dir'],
      spineGap: values['spine-gap'],
      maxBranchCols: values['max-branch-cols'],
      inspect: values.inspect,
    });
  } else if (command === 'validate') {
    await runValidate(rest[0]);
  } else if (command === 'build') {
    await runBuild(rest[0], values.output);
  } else {
    throw new Error(`Unknown command "${command}". Run "node cli.mjs --help" for usage.`);
  }
}

function isExecutedDirectly() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
}

if (isExecutedDirectly()) {
  runCli().catch(err => {
    console.error(`Cannot run journey CLI: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
