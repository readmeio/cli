---
name: publish
description: Stage a @readme/cli release with a changeset. Publishing happens when the release pull request is merged.
disable-model-invocation: true
argument-hint: [major|minor|patch]
---

Stage the next `@readme/cli` release. Do not run `npm publish` or bump `package.json` by hand.

## Steps

1. Read `package.json` to get the current version.
2. Determine the bump type from `$ARGUMENTS`. Default to `patch` if no argument is given.
   - `patch`: 0.5.0 → 0.5.1
   - `minor`: 0.5.0 → 0.6.0
   - `major`: 0.5.0 → 1.0.0
3. Run `npx changeset` from the repo root, or write `.changeset/<name>.md` with that bump and a changelog sentence. Commit the file with the change that should ship.
4. Merging that pull request does not publish. The release workflow opens or updates one pull request titled `build(release): vX.Y.Z`.
5. A maintainer publishes by merging that pull request. npm trusted publishing ships the package, then the workflow pushes tags and opens the GitHub release. See [MAINTAINERS.md](../../../MAINTAINERS.md).
