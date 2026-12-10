# Maintainers

Releases of `@readme/cli` publish to GitHub and npm from `main`.

## Opening a release

Merging a pull request does not publish a new version. A change ships only when someone merges the release pull request, titled `build(release): vX.Y.Z`.

1. The pull request that should ship includes a changeset (`npx changeset`). The file records the bump (`patch`, `minor`, or `major`) and the changelog sentence.
2. After that pull request merges to `main`, the release workflow updates one open pull request titled `build(release): vX.Y.Z`, using the version that pull request will publish, and labels it `release`. When a later changeset bumps that staged version, the workflow renames the pull request. A pull request opened for `v0.5.1` is titled `build(release): v0.6.0` after a bump to 0.6.0. That pull request bumps `package.json` and `package-lock.json`, writes `CHANGELOG.md`, rebuilds `dist-gha`, and deletes the consumed changeset files. New changelog entries are inserted above the first heading that starts with a version (`## 0.5.0`). Keep that shape. A heading like `## [0.5.0](...)` is ignored, and the entry would be written further down the file.
3. Merge that pull request when the release should go out. Every push checks whether npm already has the version in `package.json`. If it does not, that version is published from the commit that introduced it, through npm trusted publishing. A later push, including one whose only changeset is empty, does not replace that commit and does not skip the unpublished version. The workflow then pushes the `vX.Y.Z` tag and opens the GitHub release. If npm already has the version but that tag, the floating major tag, or the GitHub release is missing, a later run creates them. A retry after a failed tags job does not stop at "already on npm". A rerun of an older release does not move the floating major tag back onto that release. The tags job stays on the workflow commit and tags the commit that introduced the version, so a repair uses the scripts from that run.
4. The same workflow also pushes the unprefixed tag (`0.5.1` as well as `v0.5.1`) and moves the floating major tag. That tag is `v0` while the package is 0.x and `v1` once 1.0.0 ships. GitHub Action users should pin `readmeio/cli@v1` once that tag exists.

Dependency updates and other pull requests that should not release omit the changeset. `npx changeset --empty` records that the omission was intentional. An empty changeset does not open a version pull request on its own. It is removed the next time a release is versioned.

The workflow file must stay `.github/workflows/release.yml`. Trusted publishing is bound to that filename. The publish job is the only job with `id-token: write`. It must not set `NPM_TOKEN`, `NODE_AUTH_TOKEN`, or `registry-url` on `actions/setup-node`, and it must not use a GitHub Environment. Provenance is attached automatically.

The release workflow runs on Node 24. That release ships npm 11.5.1 or newer, which trusted publishing requires. The package requires Node 22.12 or newer.

After a publish, confirm the version was published by GitHub Actions:

```sh
npm view @readme/cli@<version> --json
```

`_npmUser.name` should be `GitHub Actions`, and `dist.attestations` should be present.

You can still edit the GitHub release notes after they are created.

## After this cutover

These steps are repository settings, not code. Do them in this order.

1. Add a `release` label. The version job applies it to the release pull request and fails if the label is missing.
2. Add a `RELEASE_GH_TOKEN` secret that can open pull requests, push commits, and push tags. The version job sets both its `github-token` input and `GITHUB_TOKEN` to this secret. The default `GITHUB_TOKEN` cannot trigger workflows on the pull request it opens, and `@changesets/changelog-github` reads `GITHUB_TOKEN` while `changeset version` writes the changelog.
3. Configure npm trusted publishing for `@readme/cli`, bound to `.github/workflows/release.yml` on `main`.
4. Merge this change to `main`. That push opens the release pull request (`build(release): v0.5.1`). Merging it is the first publish from this workflow.
5. When a published version shows a trusted publisher, delete any `NPM_TOKEN` secret and set the package's publishing access to require two-factor authentication and disallow tokens.

`publish.sh` is gone. Publish from this workflow, not from a laptop.
