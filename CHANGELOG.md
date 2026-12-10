# @readme/cli

## 0.6.1

### Patch Changes

- [#76](https://github.com/readmeio/cli/pull/76) [`24a801a`](https://github.com/readmeio/cli/commit/24a801a0d87a231671ac443121d5b7bcc20b5a21) - Add repository metadata to `package.json` so npm's provenance check passes.

## 0.6.0

### Minor Changes

- [#69](https://github.com/readmeio/cli/pull/69) [`dba5963`](https://github.com/readmeio/cli/commit/dba596377f957825f5bf54ee013950a60a57d5fe) - Added support for multiple guides. Sections declared in `_readme.yaml` are now linted, `oas:sync` and `oas:validate` run against every reference section instead of only `reference/`, and `lint` validates `_readme.yaml` itself.

- [#74](https://github.com/readmeio/cli/pull/74) [`5a28cc1`](https://github.com/readmeio/cli/commit/5a28cc1316b6a35c98a4f212bae2f4608b75d216) - Upgrade `@readme/openapi-parser` to 12 and `oas-normalize` to 20. OpenAPI 3.2 definitions now validate, and `oas:bundle` rejects a filesystem `$ref` that leaves the spec file's directory. Node.js 22.19 or newer is required.

### Patch Changes

- [#73](https://github.com/readmeio/cli/pull/73) [`d72f41d`](https://github.com/readmeio/cli/commit/d72f41d86b99aedd37f83251d5ae6b2644bb22a4) - chore(deps): updating outdated dependencies

- [#70](https://github.com/readmeio/cli/pull/70) [`c0fcebd`](https://github.com/readmeio/cli/commit/c0fcebd816a197095dfe1bde1b7b9575b1968927) - Publish stable releases from `main` with changesets.

- [#72](https://github.com/readmeio/cli/pull/72) [`7e60aff`](https://github.com/readmeio/cli/commit/7e60aff59953e5738b411fb36a87229652e8c40a) - Refreshing our Git frontmatter schemas.

## 0.5.0

Releases through 0.5.0 were published with `publish.sh` and are not itemized here.
