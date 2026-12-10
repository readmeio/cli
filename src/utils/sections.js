import fs from 'node:fs';
import path from 'node:path';

import { CORE_SCHEMA, load as loadYAML } from 'js-yaml';

/**
 * Sections are the top-level content directories of a ReadMe repo.
 *
 * Every project has the built-in ones (`docs`, `reference`, `recipes`,
 * `custom_pages`). Projects with multiple guides declare more in a
 * `_readme.yaml` file at the repo root:
 *
 *   navigation:
 *     - kind: guide
 *       directory: docs
 *       name: Guides
 *     - kind: guide
 *       directory: sdks
 *       name: SDKs
 *     - kind: group
 *       name: APIs
 *       children:
 *         - kind: reference
 *           directory: apis
 *
 * The file is optional. A repo without one (every repo from before the
 * feature) resolves to just the built-ins, exactly as ReadMe itself does.
 * The rules here mirror the ones ReadMe applies when it reads the file.
 */

export const CONFIG_FILE = '_readme.yaml';

/** Allowed shape for a section `directory`. */
export const SECTION_DIRECTORY_REGEX = /^[a-z0-9][a-z0-9_-]{0,29}$/;

/** Built-in directories, and the one kind each is locked to. */
export const BUILT_IN_KINDS = {
  changelogs: 'changelog',
  custom_pages: 'custom_pages',
  docs: 'guide',
  recipes: 'recipes',
  reference: 'reference',
  skills: 'skill',
};

/** Kinds a non-built-in directory may declare. */
export const DECLARABLE_KINDS = ['guide', 'reference'];

/** Kinds whose `navigation` entry owns a top-level directory. */
export const DIRECTORY_KINDS = ['guide', 'recipes', 'reference', 'skill'];

/** Kinds that may appear only once, and point at nothing. */
export const SINGLETON_KINDS = ['changelog', 'discuss', 'graphql', 'home', 'version'];

/** A named dropdown of other entries, one level deep. */
export const GROUP_KIND = 'group';

/** Kinds a group can't hold: another group, or the site's version switcher. */
export const UNGROUPABLE_KINDS = [GROUP_KIND, 'version'];

/**
 * The top-level settings groups `_readme.yaml` may hold beside `navigation`.
 * ReadMe edits them from the dashboard; the CLI only checks they're objects.
 */
export const SETTINGS_KEYS = ['appearance', 'reference'];

/** Directories that can never be declared as a section. */
export const RESERVED_DIRECTORIES = new Set([
  // Owned by ReadMe's storage, or names it uses for files outside any section.
  'custom_blocks',
  'llms_txt',
  'readme_config',
  'apidefinition',
  'api_config',
  // `docs` is served at /guides and ReadMe's APIs call it `guide`, so either
  // name would collide with it. `home` is what the editor calls the landing page.
  'guide',
  'guides',
  'home',
  // URL segments the hub routes itself.
  'admin',
  'api',
  'auth',
  'blog',
  'changelog',
  'chatgpt',
  'comments',
  'custom-login',
  'dash',
  'discuss',
  'discuss-new',
  'edit',
  'graphql',
  'inactive',
  'login',
  'login-webhook',
  'logout',
  'logs',
  'mcp',
  'oauth',
  'oauth2-redirect',
  'og-image',
  'openapi',
  'page',
  'password',
  'reference-link',
  'suggested-edits',
  'throw-error',
  'unvalidated',
  // Actions the editor routes as `/<action>/<section>/<slug>`.
  'compare',
  'conflicts',
  'create',
  'review',
  'update',
  // Groups the editor's review mode names that aren't sections of the repo.
  'api_definitions',
  'custom_components',
  'reusable_content',
]);

// The sections the CLI has always handled, in the order it lists them.
const BUILT_IN_SECTIONS = [
  { directory: 'docs', kind: 'guide', label: 'Docs' },
  { directory: 'reference', kind: 'reference', label: 'Reference' },
  { directory: 'custom_pages', kind: 'custom_pages', label: 'Custom Pages' },
  { directory: 'recipes', kind: 'recipes', label: 'Recipes' },
];

// What ReadMe calls a built-in section that `_readme.yaml` lists without a name.
const DEFAULT_SECTION_NAMES = {
  docs: 'Guides',
  reference: 'API Reference',
  recipes: 'Recipes',
  custom_pages: 'Custom Pages',
};

export function isBuiltInDirectory(directory) {
  return Object.hasOwn(BUILT_IN_KINDS, directory);
}

/** Whether a directory could be declared as a section of its own. */
export function isDeclarableDirectory(directory) {
  return (
    typeof directory === 'string' &&
    SECTION_DIRECTORY_REGEX.test(directory) &&
    !isBuiltInDirectory(directory) &&
    !RESERVED_DIRECTORIES.has(directory)
  );
}

/**
 * Parse `_readme.yaml` content the way ReadMe does: core YAML types only, so a
 * directory called `2026-07-31` stays a string rather than becoming a date.
 *
 * @returns {{ config: object | null, error: string | null }}
 */
export function parseConfig(content) {
  let parsed;
  try {
    parsed = loadYAML(content, { json: true, schema: CORE_SCHEMA });
  } catch (err) {
    return { config: null, error: err.reason || err.message || 'invalid YAML' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { config: null, error: 'must be a YAML object' };
  }
  return { config: parsed, error: null };
}

class Sections {
  constructor({ exists, config, error, list, order }) {
    /** Whether the repo has a `_readme.yaml`. */
    this.exists = exists;
    /** The parsed file, or null when it's missing or unreadable. */
    this.config = config;
    /** Why the file couldn't be parsed, or null. */
    this.error = error;
    this.list = list;
    /** Directories in the order `_readme.yaml` lists them, the rest after. */
    this.order = [...new Set([...(order || []), ...list.map(section => section.directory)])];
    this.byDirectory = new Map(list.map(section => [section.directory, section]));
  }

  /** The kind of a top-level directory, or undefined when it isn't a section. */
  kindOf(directory) {
    if (directory === 'custom_blocks') return 'custom_blocks';
    return this.byDirectory.get(directory)?.kind;
  }

  /** Every directory that holds pages: the built-ins plus the declared ones. */
  directories() {
    return this.list.map(section => section.directory);
  }

  /** The directories of the given kind(s), e.g. every API reference. */
  directoriesOfKind(...kinds) {
    return this.list.filter(section => kinds.includes(section.kind)).map(section => section.directory);
  }

  /** The directories declared in `_readme.yaml` on top of the built-ins. */
  declaredDirectories() {
    return this.list.filter(section => !section.builtIn).map(section => section.directory);
  }
}

/**
 * The API reference directories that exist in a repo: `reference`, plus any
 * section `_readme.yaml` declares with the `reference` kind. A root that's a
 * symbolic link is left out; the `config` rule reports it.
 */
export function findReferenceDirs(gitRoot, sections = loadSections(gitRoot)) {
  return sections.directoriesOfKind('reference').filter(directory => {
    try {
      // `lstat`, so a section root that's a symbolic link is left out: reading
      // through it would read whatever it points at, outside the repo.
      return fs.lstatSync(path.join(gitRoot, directory)).isDirectory();
    } catch {
      return false;
    }
  });
}

/** Whether a section's root directory is a symbolic link. */
export function isLinkedDirectory(gitRoot, directory) {
  try {
    return fs.lstatSync(path.join(gitRoot, directory)).isSymbolicLink();
  } catch {
    return false;
  }
}

/** The sections of a repo with no `_readme.yaml`. */
export const DEFAULT_SECTIONS = new Sections({
  exists: false,
  config: null,
  error: null,
  list: BUILT_IN_SECTIONS.map(section => ({ ...section, builtIn: true, hidden: false })),
});

/**
 * Every leaf entry of a navigation, in file order, with each group replaced by
 * the entries it holds. A section inside a group is as much a section as one
 * beside it. Children a group can't hold are left out, as is anything that
 * isn't an object.
 */
export function flattenNavigation(navigation) {
  if (!Array.isArray(navigation)) return [];
  return navigation.flatMap(entry => {
    if (!entry || typeof entry !== 'object') return [];
    if (entry.kind !== GROUP_KIND) return [entry];
    if (!Array.isArray(entry.children)) return [];
    return entry.children.filter(
      child => child && typeof child === 'object' && !UNGROUPABLE_KINDS.includes(child.kind),
    );
  });
}

/**
 * Resolve a repo's sections from its `_readme.yaml`.
 *
 * Never throws: a missing, unparseable, or partly invalid file still resolves
 * (to the built-ins, plus whichever declared sections are usable), so one bad
 * entry doesn't stop the rest of the repo from being linted. Reporting what's
 * wrong with the file is the `config` validator's job.
 */
export function loadSections(gitRoot) {
  const configPath = path.join(gitRoot, CONFIG_FILE);

  let content;
  try {
    // `readFile` follows a symlink, and a linked config could declare sections
    // from a file outside the repo. Like every other linked path, it's refused.
    if (fs.lstatSync(configPath).isSymbolicLink()) {
      return new Sections({
        exists: true,
        config: null,
        error: 'symbolic links are not followed',
        list: BUILT_IN_SECTIONS.map(section => ({ ...section, builtIn: true, hidden: false })),
      });
    }
    content = fs.readFileSync(configPath, 'utf-8');
  } catch {
    return DEFAULT_SECTIONS;
  }

  const { config, error } = parseConfig(content);
  const navigation = flattenNavigation(config?.navigation);

  const list = BUILT_IN_SECTIONS.map(section => ({ ...section, builtIn: true, hidden: false }));
  const byDirectory = new Map(list.map(section => [section.directory, section]));
  const order = [];

  for (const entry of navigation) {
    if (!entry || typeof entry !== 'object' || typeof entry.directory !== 'string') continue;
    const { directory, kind } = entry;
    const name = typeof entry.name === 'string' && entry.name ? entry.name : null;

    const builtIn = byDirectory.get(directory);
    if (builtIn?.builtIn) {
      // A built-in keeps its kind whatever the file says; only its label and
      // visibility are the file's to set.
      builtIn.label = name || DEFAULT_SECTION_NAMES[directory];
      builtIn.hidden = entry.hidden === true;
      if (!order.includes(directory)) order.push(directory);
      continue;
    }

    if (builtIn || !isDeclarableDirectory(directory) || !DECLARABLE_KINDS.includes(kind)) continue;

    const section = { directory, kind, label: name || directory, builtIn: false, hidden: entry.hidden === true };
    list.push(section);
    byDirectory.set(directory, section);
    order.push(directory);
  }

  return new Sections({ exists: true, config, error, list, order });
}
