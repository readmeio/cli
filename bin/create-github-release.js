#! /usr/bin/env node

// @ts-check
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { isDirectRun } from './direct-run.js';
import { packageVersionAt, releaseCommitSha } from './major-version-tag.js';

/**
 * The changelog block changesets writes for one version, from `## <version>`
 * through the line before the next `## ` heading.
 *
 * @param {string} markdown
 * @param {string} version
 */
export function changelogSection(markdown, version) {
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex(line => line === `## ${version}`);

  if (start === -1) return '';

  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (lines[index].startsWith('## ')) {
      end = index;
      break;
    }
  }

  return lines.slice(start, end).join('\n').trim();
}

/**
 * Release notes for `version` from the changelog at the release commit.
 * Versions before the changesets cutover were released from commits without a
 * `CHANGELOG.md`, so a missing file falls back to a generic note.
 *
 * @param {string} version
 * @param {() => string} readChangelog
 */
export function releaseNotes(version, readChangelog) {
  let changelog = '';
  try {
    changelog = readChangelog();
  } catch {
    // No changelog at this commit.
  }

  return changelogSection(changelog, version) || `Release ${version}`;
}

function releaseExists(tag) {
  try {
    execFileSync('gh', ['release', 'view', tag], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/**
 * @param {string} commit
 * @param {string} file
 */
function fileAt(commit, file) {
  return execFileSync('git', ['show', `${commit}:${file}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
}

function main() {
  const commit = releaseCommitSha(process.argv[2]);
  const version = packageVersionAt(commit);

  if (!version) {
    throw new Error(`Unable to read package.json at ${commit}.`);
  }

  const tag = `v${version}`;

  // Releases through 0.5.0 were created under the unprefixed tag.
  const existing = [tag, version].find(releaseExists);
  if (existing) {
    console.log(`Release ${existing} already exists`);
    return;
  }

  const notes = releaseNotes(version, () => fileAt(commit, 'CHANGELOG.md'));
  const notesPath = path.join(mkdtempSync(path.join(tmpdir(), 'cli-release-')), 'notes.md');
  writeFileSync(notesPath, `${notes}\n`);

  execFileSync('gh', ['release', 'create', tag, '--target', commit, '--title', tag, '--notes-file', notesPath], {
    stdio: 'inherit',
  });
}

if (isDirectRun(import.meta.url)) {
  main();
}
