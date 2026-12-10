import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  describeRemoteMajorTag,
  majorTagToMove,
  packageVersionAt,
  releaseCommitSha,
  shouldMoveMajorTag,
  tagPointsAt,
} from '../../bin/major-version-tag.js';

/**
 * @param {string} cwd
 * @param {string[]} args
 */
function git(cwd, args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 't',
      GIT_AUTHOR_EMAIL: 't@example.com',
      GIT_COMMITTER_NAME: 't',
      GIT_COMMITTER_EMAIL: 't@example.com',
    },
  }).trim();
}

describe('tagPointsAt', () => {
  const stdout = ['aaa\trefs/tags/0.5.1', 'bbb\trefs/tags/v0', 'ccc\trefs/tags/v0^{}', 'ccc\trefs/tags/v0.5.1'].join(
    '\n',
  );

  it('reads a lightweight tag as the commit it points at', () => {
    expect(tagPointsAt(stdout, '0.5.1')).toBe('aaa');
    expect(tagPointsAt(stdout, 'v0.5.1')).toBe('ccc');
  });

  it('uses the peeled commit for an annotated tag', () => {
    expect(tagPointsAt(stdout, 'v0')).toBe('ccc');
  });

  it('returns an empty string when the tag is absent', () => {
    expect(tagPointsAt(stdout, 'v0.5.2')).toBe('');
  });
});

describe('majorTagToMove', () => {
  it('moves the floating major tag from main', () => {
    expect(majorTagToMove('refs/heads/main', '0.5.1')).toStrictEqual({ tag: 'v0' });
    expect(majorTagToMove('refs/heads/main', '1.0.0')).toStrictEqual({ tag: 'v1' });
  });

  it('leaves the tag alone off main and for a prerelease', () => {
    expect(majorTagToMove('refs/heads/topic', '0.5.1')).toStrictEqual({
      skip: 'Running with the following ref: refs/heads/topic, not setting major version tag',
    });
    expect(majorTagToMove('refs/heads/main', '0.5.1-beta.1')).toStrictEqual({
      skip: 'Pre-release version, not setting major version tag',
    });
  });

  it('rejects a version that is not semver', () => {
    expect(() => majorTagToMove('refs/heads/main', 'nope')).toThrow('package.json version');
  });
});

describe('describeRemoteMajorTag', () => {
  it('treats a missing tag, an unreadable tag, and a present tag as different states', () => {
    expect(describeRemoteMajorTag('', '')).toStrictEqual({ kind: 'missing' });
    expect(describeRemoteMajorTag('somewhere', '')).toStrictEqual({ kind: 'unreadable', commit: 'somewhere' });
    expect(describeRemoteMajorTag('release', '0.5.1')).toStrictEqual({
      kind: 'present',
      commit: 'release',
      version: '0.5.1',
    });
  });
});

describe('shouldMoveMajorTag', () => {
  const version = '0.5.1';
  const commit = 'release';

  it('creates a missing floating tag', () => {
    expect(shouldMoveMajorTag(version, commit, { kind: 'missing' })).toBe(true);
  });

  it('moves the tag forward from an older version and onto the release commit', () => {
    expect(shouldMoveMajorTag(version, commit, { kind: 'present', commit: 'older', version: '0.5.0' })).toBe(true);
    expect(shouldMoveMajorTag(version, commit, { kind: 'present', commit: 'later', version: '0.5.1' })).toBe(true);
  });

  it('leaves a newer tag and an already correct tag in place', () => {
    expect(shouldMoveMajorTag(version, commit, { kind: 'present', commit: 'newer', version: '0.5.2' })).toBe(false);
    expect(shouldMoveMajorTag(version, commit, { kind: 'present', commit: 'release', version: '0.5.1' })).toBe(false);
  });

  it('does not move when the remote version cannot be read', () => {
    expect(shouldMoveMajorTag(version, commit, { kind: 'unreadable', commit: 'somewhere' })).toBe(false);
    expect(shouldMoveMajorTag(version, commit, { kind: 'present', commit: 'somewhere', version: 'not-semver' })).toBe(
      false,
    );
  });
});

describe('packageVersionAt', () => {
  it('reads the version at the requested commit when HEAD has moved on', () => {
    const cwd = mkdtempSync(path.join(tmpdir(), 'cli-major-tag-'));
    git(cwd, ['init', '-b', 'main']);
    writeFileSync(path.join(cwd, 'package.json'), '{"version":"0.5.1"}\n');
    git(cwd, ['add', 'package.json']);
    git(cwd, ['commit', '-m', 'release']);
    const release = git(cwd, ['rev-parse', 'HEAD']);
    writeFileSync(path.join(cwd, 'package.json'), '{"version":"0.5.2"}\n');
    git(cwd, ['add', 'package.json']);
    git(cwd, ['commit', '-m', 'later']);

    expect(packageVersionAt(release, cwd)).toBe('0.5.1');
  });
});

describe('releaseCommitSha', () => {
  it('accepts a full commit SHA', () => {
    const sha = 'a'.repeat(40);

    expect(releaseCommitSha(sha)).toBe(sha);
  });

  it('rejects a missing or short commit', () => {
    expect(() => releaseCommitSha()).toThrow('40-character SHA');
    expect(() => releaseCommitSha('abc')).toThrow('40-character SHA');
  });
});
