import { describe, expect, it } from 'vitest';

import { changelogSection, releaseNotes } from '../../bin/create-github-release.js';

const changelog = `# @readme/cli

## 0.6.0

### Minor Changes

- Something new.

## 0.5.0

Releases through 0.5.0 were published with \`publish.sh\`.
`;

describe('changelogSection', () => {
  it('returns the block for the version up to the next heading', () => {
    expect(changelogSection(changelog, '0.6.0')).toBe('## 0.6.0\n\n### Minor Changes\n\n- Something new.');
  });

  it('returns an empty string when the version has no heading', () => {
    expect(changelogSection(changelog, '0.7.0')).toBe('');
  });
});

describe('releaseNotes', () => {
  it('uses the changelog section for the version', () => {
    expect(releaseNotes('0.6.0', () => changelog)).toContain('- Something new.');
  });

  it('falls back when the version has no changelog section', () => {
    expect(releaseNotes('0.7.0', () => changelog)).toBe('Release 0.7.0');
  });

  it('falls back when the release commit has no changelog', () => {
    expect(
      releaseNotes('0.5.0', () => {
        throw new Error("fatal: path 'CHANGELOG.md' exists on disk, but not in 'ace920d'");
      }),
    ).toBe('Release 0.5.0');
  });
});
