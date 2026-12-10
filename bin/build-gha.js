#!/usr/bin/env node

// @apidevtools/json-schema-ref-parser loads Node builtins through a variable
// dynamic import() so they stay out of browser bundles. ncc rewrites those
// to createRequire() of the builtin. An empty async context, or a runtime
// require("undici"), means a public HTTP $ref fails before the spec is checked.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ncc = path.join(root, 'node_modules', '.bin', 'ncc');

const build = spawnSync(ncc, ['build', 'src/gha.js', '-o', 'dist-gha', '--external', '@readme/markdown'], {
  cwd: root,
  stdio: 'inherit',
});
if (build.status !== 0) process.exit(build.status ?? 1);

const bundlePath = path.join(root, 'dist-gha', 'index.js');
const source = fs.readFileSync(bundlePath, 'utf8');

const required = [
  'createRequire(import.meta.url)("dns/promises")',
  'createRequire(import.meta.url)("http")',
  'createRequire(import.meta.url)("https")',
];
const forbidden = ['webpackEmptyAsyncContext', 'eval("require")("undici")', '__readmeGhaDynamicImport'];

const missing = required.filter(snippet => !source.includes(snippet));
const unexpected = forbidden.filter(snippet => source.includes(snippet));
if (missing.length > 0 || unexpected.length > 0) {
  console.error('build:gha: the Action bundle does not wire HTTP $ref checks to Node builtins.');
  if (missing.length > 0) console.error(`  missing: ${missing.join(', ')}`);
  if (unexpected.length > 0) console.error(`  unexpected: ${unexpected.join(', ')}`);
  process.exit(1);
}
