import { describe, expect, it } from 'vitest';

import { getPublishPlan } from '../../bin/publish.js';

describe('getPublishPlan', () => {
  it('publishes a stable 0.x version from main on the latest dist-tag', () => {
    expect(getPublishPlan('refs/heads/main', '0.5.1')).toStrictEqual({});
  });

  it('publishes a stable 1.x version from main on the latest dist-tag', () => {
    expect(getPublishPlan('refs/heads/main', '1.0.0')).toStrictEqual({});
  });

  it('skips prereleases without failing the release job', () => {
    expect(getPublishPlan('refs/heads/main', '0.5.1-beta.1')).toStrictEqual({
      skip: 'Skipping prerelease version 0.5.1-beta.1.',
    });
  });

  it('rejects a version that is not semver', () => {
    expect(getPublishPlan('refs/heads/main', 'nope').error).toContain('Unable to parse version "nope"');
  });

  it('refuses any other ref', () => {
    expect(getPublishPlan('refs/heads/next', '0.5.1').error).toContain('refs/heads/next');
    expect(getPublishPlan(undefined, '0.5.1').error).toContain('unknown ref');
  });
});
