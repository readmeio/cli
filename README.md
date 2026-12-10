# ReadMe CLI

A command-line tool for writing, previewing, and managing your [ReadMe](https://readme.com) docs from your terminal.

> **We want feedback!** If you need a new feature or find a bug, please [open an issue](https://github.com/readmeio/cli/issues).

## Commands

### Linting

Checks your docs for errors: things like invalid frontmatter, missing files, duplicate slugs, and more. Handy for catching issues before you push.

```bash
npx @readme/cli lint [--fix] [--json]
```

Use `--fix` to automatically fix what it can, or `--json` for machine-readable output (great for CI).

### OpenAPI Sync

Syncs your `reference/` directory with your OpenAPI spec. It'll create, update, or remove pages based on your spec's operations.

```bash
npx @readme/cli oas:sync
```

### OpenAPI Bundle

Combines a spec that's split across multiple files (external `$ref`s to partials) into a single self-contained file. Handy when your spec is assembled at build time and you want to drop the result into `reference/` from CI.

```bash
npx @readme/cli oas:bundle path/to/openapi.yaml --out reference/api.json
```

Without `--out`, the bundled spec is printed to stdout. The output format follows the `--out` extension (`.yaml`/`.yml` for YAML, JSON otherwise). This command works from any directory, so you can run it in your API's source repo. Filesystem `$ref`s resolve from the spec file's directory and cannot point outside it.

### Multiple guides (`_readme.yaml`)

Every project has the built-in sections: `docs/`, `reference/`, `recipes/` and `custom_pages/`. If your project has more than one guide or API reference, they're declared in a `_readme.yaml` file at the root of the repo, each with its own directory:

```yaml
navigation:
  - kind: guide
    directory: docs
    name: Guides
  - kind: guide
    directory: sdks
    name: SDKs
  - kind: reference
    directory: reference
  - kind: group
    name: Partners
    children:
      - kind: reference
        directory: partner-api
        name: Partner API
      - kind: url
        url: /partners/status
```

The CLI reads this file and treats each declared section like the built-in one of its kind, including sections inside a `group`: `lint` checks `sdks/` the way it checks `docs/`, and `oas:sync` and `oas:validate` cover the specs in `partner-api/` as well as `reference/`. `lint` also checks the file itself. ReadMe ignores the whole navigation when an entry in it is invalid, so those problems are errors. The `appearance` and `reference` settings that ReadMe stores in the same file are left alone, and an unrecognized top-level key is a warning, since ReadMe skips it and keeps the rest. `lint --fix` repairs what it safely can in top-level entries (an unquoted number used as a directory, a built-in directory with the wrong kind, an entry listed twice).

The file is optional. If your repo doesn't have one, nothing changes: the CLI works with the built-in sections, same as always.

### Import

Imports content from an external folder and converts it into ReadMe's format using Claude. Great for migrating existing docs.

```bash
npx @readme/cli import
```

### Versions

Lists all your doc versions and their branches.

```bash
npx @readme/cli versions
```

### Dev Server

> **Very early beta!** This command is still a work in progress, and doesn't use our rendering engine yet.

Starts a local dev server so you can preview your docs as you write them. Watches for changes and refreshes automatically.

```bash
npx @readme/cli dev
```

## GitHub Action

This repo also publishes itself as a GitHub Action, so a workflow can run `lint`, `oas:validate`, or `oas:sync` directly, pinned to a version, without an `npx` install step on every run:

```yaml
- uses: readmeio/cli@v1
  with:
    readme: oas:sync
```

The `readme` input is the same command you'd run on the CLI, e.g. `lint`, `oas:validate --dereference`, or `oas:sync`. Each command exits non-zero on a real problem, same as running it locally, and publishes its results as step outputs — `has-errors`, `skipped-count`, `total-errors`, and more (see [`action.yml`](./action.yml) for the full list) — so a later step can check them directly instead of parsing log output:

```yaml
- name: Sync reference pages from OpenAPI specs
  id: sync
  uses: readmeio/cli@v1
  with:
    readme: oas:sync
```

```yaml
- if: steps.sync.outputs.skipped-count != '0'
  run: echo "::error::oas:sync skipped a page — see the sync step above."
```

Note: the first run of a workflow using this Action installs one extra dependency (`@readme/markdown`) behind the scenes before your command runs — this is expected, and only adds a few seconds.

## Feedback

If something doesn't work right, or if you have suggestions, please [open an issue](https://github.com/readmeio/cli/issues). We're actively building this and want to hear from you.
