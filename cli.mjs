#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { scenario } from './data/scenario.mjs';
import { documentDigest, runAudit, runBenchmark } from './src/engine.mjs';
import { validateDocument, validateScenario } from './src/scenario-input.mjs';

function usage() {
  return `Evidence Impact Lab\n\nUsage:\n  node cli.mjs audit [--input SCENARIO.json] [--case CASE_ID] [--format text|json]\n  node cli.mjs benchmark [--input SCENARIO.json] [--format text|json]\n  node cli.mjs sample\n  node cli.mjs digest --input DOCUMENT.json\n\nExit codes:\n  0 clean audit or fixture agreement\n  1 review/rejection items or fixture mismatch\n  2 invalid arguments or execution error`;
}

async function readJson(path) {
  return JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''));
}

function parseArgs(args) {
  const options = { command: args[0] ?? 'audit', format: 'text', caseId: null, inputPath: null, help: false };
  if (options.command === '--help' || options.command === '-h') return { ...options, help: true };
  for (let index = 1; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === '--help' || argument === '-h') options.help = true;
    else if (argument === '--json') options.format = 'json';
    else if (['--format', '--case', '--input'].includes(argument)) {
      const value = args[++index];
      if (!value || value.startsWith('--')) throw new Error(argument + ' requires a value.');
      const field = { '--format': 'format', '--case': 'caseId', '--input': 'inputPath' }[argument];
      options[field] = value;
    } else {
      throw new Error(`Unknown argument: ${argument}`);
    }
  }
  return options;
}

function printText(report) {
  const lines = [`${report.kind} · ${report.scenario}`];
  if (report.kind === 'synthetic-fixture-benchmark') {
    lines.push(`Fixture agreement: ${report.summary.matched}/${report.summary.total} · ${report.summary.mismatched} mismatch(es)`);
    lines.push('');
    for (const item of report.results) {
      lines.push(`${item.matches ? 'PASS' : 'FAIL'}  ${item.id}  expected ${item.expected.decision}/${item.expected.reason}, got ${item.actual.decision}/${item.actual.reason}`);
    }
  } else {
    lines.push(`${report.baselineRevision} → ${report.revisedRevision}`);
    lines.push(`Unchanged ${report.summary.unchanged} · Review ${report.summary.review} · Reject ${report.summary.reject}`);
    lines.push('');
    for (const item of report.results) {
      lines.push(`${item.decision.toUpperCase().padEnd(9)} ${item.id}  ${item.title} — ${item.reason}`);
    }
  }
  lines.push('', report.limitations);
  process.stdout.write(`${lines.join('\n')}\n`);
}

try {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(`${usage()}\n`);
    process.exitCode = 0;
  } else if (options.command === 'sample') {
    if (process.argv.length > 3) throw new Error('sample emits the built-in scenario and takes no other arguments.');
    process.stdout.write(JSON.stringify(scenario, null, 2) + '\n');
  } else if (options.command === 'digest') {
    if (!options.inputPath || process.argv.length !== 5) throw new Error('digest requires --input DOCUMENT.json.');
    const source = validateDocument(await readJson(options.inputPath));
    process.stdout.write(await documentDigest(source) + '\n');
  } else if (!['audit', 'benchmark'].includes(options.command)) {
    throw new Error(`Unknown command: ${options.command}`);
  } else if (!['text', 'json'].includes(options.format)) {
    throw new Error(`Unknown format: ${options.format}`);
  } else if (options.command === 'benchmark' && options.caseId) {
    throw new Error('--case is only supported by audit.');
  } else {
    const benchmark = options.command === 'benchmark';
    const input = options.inputPath
      ? validateScenario(await readJson(options.inputPath), { benchmark })
      : scenario;
    const report = benchmark ? await runBenchmark(input) : await runAudit(input, options.caseId);
    if (options.format === 'json') process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    else printText(report);

    if (options.command === 'benchmark') process.exitCode = report.summary.mismatched === 0 ? 0 : 1;
    else process.exitCode = report.summary.actionRequired === 0 ? 0 : 1;
  }
} catch (error) {
  process.stderr.write(`${error.message}\n\n${usage()}\n`);
  process.exitCode = 2;
}
