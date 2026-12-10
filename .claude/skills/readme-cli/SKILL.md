---
name: readme-cli
description: Use the ReadMe CLI to lint, fix, preview, sync, and manage ReadMe documentation repos. Use when the user wants to run CLI commands, check docs for errors, fix linting issues, sync OpenAPI specs, or preview docs locally.
user-invocable: false
---

# ReadMe CLI (`@readme/cli`)

A CLI tool for writing, previewing, and managing ReadMe docs from the terminal. It operates on git-based ReadMe documentation repos.

## Commands

### Linting

```bash
npx @readme/cli lint          # Check docs for errors
npx @readme/cli lint --fix    # Automatically fix common issues
npx @readme/cli lint --json   # Machine-readable output (good for CI)
```

Validates: frontmatter, ordering, duplicates, OAS references, OAS schema, MDX components, recipes, and the `_readme.yaml` config.

Always try `lint --fix` before attempting manual fixes.

### OpenAPI Sync

```bash
npx @readme/cli oas:sync
```

Syncs `reference/` directory (and any other reference section declared in `_readme.yaml`) with OpenAPI specs. Creates, updates, or removes pages based on spec operations. Run this when you see `oas-reference` errors.

### OpenAPI Bundle

```bash
npx @readme/cli oas:bundle path/to/openapi.yaml --out reference/api.json
```

Combines a multi-file spec (external `$ref`s to partials) into one self-contained file. Prints to stdout without `--out`. Output format follows the `--out` extension. Works from any directory, so it can run in the API's source repo before copying into the docs repo. Filesystem `$ref`s resolve from the spec file's directory and cannot point outside it.

### Import

```bash
npx @readme/cli import
```

Imports content from an external folder and converts it into ReadMe's format using Claude.

### Versions

```bash
npx @readme/cli versions
```

Lists all doc versions and their branches.

### Dev Server

```bash
npx @readme/cli dev
```

Starts a local dev server to preview docs with live reload.

## Prerequisites

The CLI expects to be run inside a git repo that has:

- A version branch matching `v[0-9]*` (e.g., `v1`, `v2.0`)
- A `docs/` and/or `reference/` directory at the repo root (or a section declared in `_readme.yaml`)

Use `--no-check` to skip this validation if needed.

## Sections and `_readme.yaml`

Every repo has the built-in sections: `docs/`, `reference/`, `recipes/`, `custom_pages/`. A project with multiple guides declares extra sections in an optional `_readme.yaml` at the repo root:

```yaml
navigation:
  - kind: guide # guide or reference
    directory: sdks # top-level folder; lowercase letters, numbers, - and _
    name: SDKs
```

- A declared `guide` section is linted like `docs/`; a declared `reference` section like `reference/`, including `oas:sync` and `oas:validate`. That holds for sections inside a `group` entry (a named dropdown with `children`, one level deep) too.
- Repos without `_readme.yaml` are fine: only the built-in sections apply.
- A new top-level folder of pages is ignored by ReadMe until it's declared here. `lint` warns about a folder that has an `_order.yaml` but isn't declared.
- `lint` reports problems in the file under the `config` rule. Navigation problems are errors: ReadMe ignores the whole navigation when an entry has a kind or property it doesn't recognize. An unknown top-level key is a warning, because ReadMe skips just that key. `appearance` and `reference` are ReadMe's own settings and are expected.
- `lint --fix` repairs an unquoted number used as a directory or slug, a built-in directory declared with the wrong kind, and duplicate entries, in top-level entries only. Everything else (unknown properties, a bad directory name, anything inside a group) needs a hand edit.

## Typical Workflow

1. Run `npx @readme/cli lint` to check for issues
2. Run `npx @readme/cli lint --fix` to auto-fix what it can
3. Run `npx @readme/cli lint` again to verify remaining issues
4. Fix any remaining issues manually
5. Run `npx @readme/cli dev` to preview changes locally
