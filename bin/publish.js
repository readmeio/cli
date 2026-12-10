#! /usr/bin/env node

// @ts-check
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { parse } from 'semver';

import { isDirectRun } from './direct-run.js';

/**
 * Decide how `changeset publish` should publish this ref.
 * Trusted publishing authenticates `npm publish`. Do not set `NPM_TOKEN` or `NODE_AUTH_TOKEN`.
 *
 * Stable versions on `main`, including 0.x, publish on the `latest` dist-tag.
 * This repo has no maintenance branch.
 *
 * @param {string | undefined} ref Git ref, such as `refs/heads/main`
 * @param {string} version `package.json` version
 * @returns {{ tag?: string, skip?: string, error?: string }}
 */
export function getPublishPlan(ref, version) {
  const parsed = parse(version);

  if (!parsed) {
    return { error: `Unable to parse version "${version}".` };
  }

  // This job runs on every push. A prerelease is not a failed release.
  if (parsed.prerelease.length) {
    return { skip: `Skipping prerelease version ${version}.` };
  }

  if (ref === 'refs/heads/main') {
    return {};
  }

  return { error: `Refusing to publish from ${ref || 'an unknown ref'}.` };
}

function main() {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const plan = getPublishPlan(process.env.GITHUB_REF, version);

  if (plan.error) {
    console.error(plan.error);
    process.exit(1);
  }

  if (plan.skip) {
    console.log(plan.skip);
    return;
  }

  const args = [fileURLToPath(new URL('../node_modules/@changesets/cli/bin.js', import.meta.url)), 'publish'];

  if (plan.tag) {
    args.push('--tag', plan.tag);
  }

  // Inherit `CHANGESETS_OUTPUT` so `changesets/action` can read the publish result.
  execFileSync(process.execPath, args, { stdio: 'inherit', env: process.env });
}

if (isDirectRun(import.meta.url)) {
  main();
}
