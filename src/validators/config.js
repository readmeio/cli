import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import {
  BUILT_IN_KINDS,
  CONFIG_FILE,
  DECLARABLE_KINDS,
  DIRECTORY_KINDS,
  GROUP_KIND,
  RESERVED_DIRECTORIES,
  SECTION_DIRECTORY_REGEX,
  SETTINGS_KEYS,
  SINGLETON_KINDS,
  UNGROUPABLE_KINDS,
  isBuiltInDirectory,
  loadSections,
  parseConfig,
} from '../utils/sections.js';

export const name = 'config';

// Fields every `navigation` entry may carry, plus the one its kind points at.
const COMMON_KEYS = ['kind', 'name', 'hidden', 'icon'];
// The fields that say what an entry points at. Each belongs to certain kinds.
const TARGET_KEYS = ['directory', 'slug', 'url'];
// Fields that belong to one kind alone, beyond its target.
const KIND_KEYS = { url: ['new_tab'], [GROUP_KIND]: ['children'] };
// Custom pages are markdown or raw HTML.
const CUSTOM_PAGE_EXTENSIONS = ['md', 'mdx', 'html'];
const KNOWN_KINDS = [...DIRECTORY_KINDS, ...SINGLETON_KINDS, 'custom_pages', 'url', GROUP_KIND];
// A path on the site, or an http(s) or mailto link. ReadMe refuses any other
// scheme, `javascript:` included, since the hub renders the entry as a link.
const NAVIGATION_URL_REGEX = /^(\/|https?:|mailto:)/i;
// What happens to a navigation ReadMe can't make sense of.
const IGNORED = 'ReadMe ignores the whole navigation because of it';

function targetKeyFor(kind) {
  if (DIRECTORY_KINDS.includes(kind)) return 'directory';
  if (kind === 'custom_pages') return 'slug';
  if (kind === 'url') return 'url';
  return null;
}

function isPresent(value) {
  return value !== undefined && value !== null;
}

/**
 * Top-level folders that are laid out like a section (they have an
 * `_order.yaml`) but that ReadMe doesn't know about, because nothing in
 * `_readme.yaml` declares them.
 */
function findUndeclaredSections(gitRoot, sections) {
  let entries;
  try {
    entries = fs.readdirSync(gitRoot, { withFileTypes: true });
  } catch {
    return [];
  }

  const known = new Set(sections.directories());
  return entries
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name)
    .filter(directory => !known.has(directory) && !isBuiltInDirectory(directory))
    .filter(directory => !RESERVED_DIRECTORIES.has(directory) && SECTION_DIRECTORY_REGEX.test(directory))
    .filter(directory => fs.existsSync(path.join(gitRoot, directory, '_order.yaml')))
    .sort();
}

/**
 * Validate `_readme.yaml`, the optional file that declares a project's
 * navigation, any sections beyond the built-in ones, and some of its settings.
 *
 * A repo without the file is fine: it's how every repo looked before multiple
 * guides, and ReadMe falls back to the built-in sections.
 *
 * The checks mirror the ones ReadMe runs when the file is saved from the
 * dashboard. A file that arrives through git sync skips some of those (a
 * reserved or duplicated directory, a built-in declared as the wrong kind), so
 * this is the only place they get caught.
 *
 * ReadMe reads each top-level key on its own. A `navigation` entry with a kind
 * or property it doesn't recognize costs the whole navigation, which silently
 * drops every section the file declares, so those are errors. A top-level key
 * it doesn't recognize is skipped and the rest of the file still applies, so
 * that's a warning.
 *
 * With `fix`, the problems that have one obvious repair are repaired in place:
 * an unquoted number used as a directory or slug, a built-in directory declared
 * with the wrong kind, and an entry listed twice. Only top-level entries are
 * repaired; the same problems inside a group are reported for a hand edit.
 */
export function validateAll(_files, gitRoot, { fix, sections = loadSections(gitRoot) } = {}) {
  const results = [];
  const error = (message, repair) =>
    results.push({
      file: CONFIG_FILE,
      rule: name,
      severity: 'error',
      message,
      fixable: Boolean(repair),
      ...(repair && { _fix: repair }),
    });
  const warning = message => results.push({ file: CONFIG_FILE, rule: name, severity: 'warning', message });

  for (const directory of findUndeclaredSections(gitRoot, sections)) {
    results.push({
      file: directory,
      rule: name,
      severity: 'warning',
      message: sections.exists
        ? `Undeclared section: "${directory}" has an _order.yaml but isn't declared in ${CONFIG_FILE}, so ReadMe will ignore it`
        : `Undeclared section: "${directory}" has an _order.yaml but there's no ${CONFIG_FILE} declaring it, so ReadMe will ignore it`,
    });
  }

  if (!sections.exists) return results;

  if (sections.error) {
    error(`Invalid ${CONFIG_FILE}: ${sections.error}`);
    return results;
  }

  const { config } = sections;

  for (const key of Object.keys(config)) {
    if (key === 'navigation') continue;
    if (SETTINGS_KEYS.includes(key)) {
      const value = config[key];
      if (isPresent(value) && (typeof value !== 'object' || Array.isArray(value))) {
        warning(`Invalid settings: "${key}" must be an object (ReadMe ignores it)`);
      }
      continue;
    }
    warning(`Unknown property: "${key}" isn't a ${CONFIG_FILE} property (ReadMe ignores it)`);
  }

  // ReadMe reads a file with no `navigation` as an empty one.
  if (!isPresent(config.navigation)) return results;

  // ...and one whose `navigation` isn't a list the same way, which is never
  // what was meant.
  if (!Array.isArray(config.navigation)) {
    error('Invalid navigation: "navigation" must be a list (ReadMe reads anything else as an empty navigation)');
    return results;
  }

  // A directory, slug or singleton is unique across the whole navigation,
  // groups included, not per list.
  const seen = { directories: new Map(), customPageSlugs: new Map(), singletons: new Map() };

  config.navigation.forEach((entry, index) => {
    validateEntry(entry, { where: `navigation[${index}]`, index, seen, gitRoot, error, warning });
  });

  if (fix) applyFixes(results, gitRoot, config);
  return strip(results);
}

/**
 * Check one `navigation` entry, recording what it claims in `seen`. `index` is
 * its place in the top-level list, for a repair to find it, and is undefined
 * for a group's child, which gets no repairs.
 */
function validateEntry(entry, { where, index, group, seen, gitRoot, error, warning }) {
  // A repair is only offered for a top-level entry.
  const repairable = repair => (index === undefined ? undefined : { ...repair, index });
  // Removing a repeated entry is only a repair when it's an exact copy of the
  // first. One that differs carries a name, icon or flag someone meant, so
  // which to keep is for them to say.
  const removalIfCopy = (repeated, first) =>
    isDeepStrictEqual(repeated, first) ? repairable({ type: 'remove' }) : undefined;

  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    error(`Invalid entry: ${where} must be an object with a "kind"`);
    return;
  }

  const { kind } = entry;
  if (typeof kind !== 'string' || !kind) {
    error(`Invalid entry: ${where} is missing a "kind"`);
    return;
  }
  if (!KNOWN_KINDS.includes(kind)) {
    error(`Unknown kind: "${kind}" isn't a kind of navigation entry (${where}; ${IGNORED})`);
    return;
  }
  if (group && UNGROUPABLE_KINDS.includes(kind)) {
    error(
      kind === GROUP_KIND
        ? `Invalid entry: a group can't be placed inside another group (${where}; ${IGNORED})`
        : `Invalid entry: a "${kind}" entry can't be placed inside a group (${where}; ${IGNORED})`,
    );
    return;
  }

  const targetKey = targetKeyFor(kind);
  const allowed = [...COMMON_KEYS, ...(targetKey ? [targetKey] : []), ...(KIND_KEYS[kind] || [])];
  for (const key of Object.keys(entry)) {
    if (allowed.includes(key)) continue;
    if (TARGET_KEYS.includes(key)) {
      // A real field, on a kind that can't carry it. ReadMe rejects the file.
      error(`Invalid entry: a "${kind}" entry can't have a "${key}" (${where})`);
    } else {
      error(`Unknown property: a "${kind}" entry can't have a "${key}" (${where}; ${IGNORED})`);
    }
  }

  // ReadMe reads a `null` name, icon or flag as one left unset.
  if (isPresent(entry.name) && (typeof entry.name !== 'string' || !entry.name)) {
    error(`Invalid entry: "name" must be a non-empty string (${where})`);
  }
  if (isPresent(entry.hidden) && typeof entry.hidden !== 'boolean') {
    error(`Invalid entry: "hidden" must be true or false (${where})`);
  }
  if (isPresent(entry.icon) && typeof entry.icon !== 'string') {
    error(`Invalid entry: "icon" must be a string (${where})`);
  }

  if (kind === GROUP_KIND) {
    if (!Array.isArray(entry.children)) {
      error(`Invalid entry: a "group" entry needs a list of "children" (${where})`);
      return;
    }
    entry.children.forEach((child, n) => {
      validateEntry(child, { where: `${where}.children[${n}]`, group: entry, seen, gitRoot, error, warning });
    });
    return;
  }

  if (kind === 'custom_pages') {
    const { slug } = entry;
    if (typeof slug === 'number' || typeof slug === 'boolean') {
      // YAML reads a bare `404` or `true` as a number or boolean, not a slug.
      error(
        `Invalid entry: ${slug} must be wrapped in quotes to be used as a slug (${where})`,
        repairable({ type: 'quote', key: 'slug' }),
      );
    } else if (typeof slug !== 'string' || !slug) {
      error(`Invalid entry: a "custom_pages" entry needs a "slug" (${where})`);
    } else if (seen.customPageSlugs.has(slug)) {
      error(
        `Duplicate entry: the "${slug}" custom page is listed more than once`,
        removalIfCopy(entry, seen.customPageSlugs.get(slug)),
      );
    } else {
      seen.customPageSlugs.set(slug, entry);
      const exists = CUSTOM_PAGE_EXTENSIONS.some(ext =>
        fs.existsSync(path.join(gitRoot, 'custom_pages', `${slug}.${ext}`)),
      );
      if (!exists) {
        warning(`Missing page: "${slug}" is in the navigation but there's no custom_pages/${slug}.md (or .html)`);
      }
    }
    return;
  }

  if (kind === 'url') {
    if (typeof entry.url !== 'string' || !NAVIGATION_URL_REGEX.test(entry.url)) {
      error(
        `Invalid entry: a "url" entry needs a "url" that's an http(s) or mailto link, or a path starting with "/" (${where})`,
      );
    }
    if (isPresent(entry.new_tab) && typeof entry.new_tab !== 'boolean') {
      error(`Invalid entry: "new_tab" must be true or false (${where})`);
    }
    return;
  }

  if (SINGLETON_KINDS.includes(kind)) {
    if (seen.singletons.has(kind)) {
      error(`Duplicate entry: a "${kind}" entry may only appear once`, removalIfCopy(entry, seen.singletons.get(kind)));
    } else {
      seen.singletons.set(kind, entry);
    }
    return;
  }

  // What's left owns a top-level directory.
  const { directory } = entry;
  if (typeof directory === 'number' || typeof directory === 'boolean') {
    // YAML reads a bare `2026` or `true` as a number or boolean, not a name.
    error(
      `Invalid directory: ${directory} must be wrapped in quotes to be used as a directory (${where})`,
      repairable({ type: 'quote', key: 'directory' }),
    );
    return;
  }
  if (typeof directory !== 'string' || !directory) {
    error(`Invalid entry: a "${kind}" entry needs a "directory" (${where})`);
    return;
  }
  if (seen.directories.has(directory)) {
    // Only when the entry it repeats is valid, too. Otherwise removing this
    // one would keep the entry that doesn't work and delete the one that does.
    const earlier = seen.directories.get(directory);
    const repair = earlier.valid ? removalIfCopy(entry, earlier.entry) : undefined;
    error(`Duplicate section: the "${directory}" directory is declared more than once`, repair);
    return;
  }
  // Whether this entry is a valid section, settled below.
  const claim = { valid: false, entry };
  seen.directories.set(directory, claim);

  if (!SECTION_DIRECTORY_REGEX.test(directory)) {
    error(
      `Invalid directory: "${directory}" must be 1-30 characters of lowercase letters, numbers, "-" or "_", and start with a letter or number`,
    );
    return;
  }
  if (RESERVED_DIRECTORIES.has(directory)) {
    error(`Reserved directory: "${directory}" can't be used as a section`);
    return;
  }

  // `hasOwn`, not a bare lookup: `constructor` is a valid directory name.
  const builtInKind = isBuiltInDirectory(directory) ? BUILT_IN_KINDS[directory] : undefined;
  if (builtInKind !== undefined) {
    if (kind === builtInKind) {
      claim.valid = true;
    } else if (!DIRECTORY_KINDS.includes(builtInKind)) {
      // `changelogs` and `custom_pages` are built-ins whose entries carry no
      // directory, so switching the kind would leave an entry ReadMe rejects.
      error(
        directory === 'changelogs'
          ? `Invalid entry: "changelogs" can't be declared with a directory; list it with a "changelog" entry, which takes none (${where})`
          : `Invalid entry: "custom_pages" can't be declared with a directory; list each page with a "custom_pages" entry and its "slug" (${where})`,
      );
    } else {
      error(
        `Invalid kind: the "${directory}" directory must use the "${builtInKind}" kind, not "${kind}"`,
        repairable({ type: 'kind', kind: builtInKind }),
      );
    }
    return;
  }
  if (!DECLARABLE_KINDS.includes(kind)) {
    error(`Invalid kind: "${directory}" must be one of ${DECLARABLE_KINDS.join(' or ')}, not "${kind}"`);
    return;
  }
  claim.valid = true;
}

function strip(results) {
  for (const r of results) delete r._fix;
  return results;
}

const BLANK_OR_COMMENT = /^\s*(#.*)?$/;

/**
 * The line range of each `navigation` entry, for a list written in block style
 * (one `- kind: ...` item per entry). Null when it's written any other way.
 */
function locateEntries(lines) {
  const start = lines.findIndex(line => /^navigation:\s*(#.*)?$/.test(line));
  if (start === -1) return null;

  let indent = null;
  let end = lines.length;
  const starts = [];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    if (BLANK_OR_COMMENT.test(line)) continue;

    const lineIndent = line.match(/^ */)[0].length;
    const isItem = /^ *-(\s|$)/.test(line);
    if (indent === null) {
      if (!isItem) return null;
      indent = lineIndent;
    }
    if (lineIndent < indent || (lineIndent === indent && !isItem)) {
      end = i;
      break;
    }
    if (lineIndent === indent) starts.push(i);
  }

  return starts.map((from, n) => {
    // Comments and blank lines after an entry belong to whatever follows it.
    let to = starts[n + 1] ?? end;
    while (to > from + 1 && BLANK_OR_COMMENT.test(lines[to - 1])) to--;
    return { from, to };
  });
}

// A number or boolean written out as itself: no alias, tag or quotes.
const PLAIN_SCALAR = /^[\w.+-]+$/;

/** The line of `key` inside one entry, split around its value, or null. */
function matchValue(lines, { from, to }, key) {
  const pattern = new RegExp(`^(\\s*(?:-\\s+)?${key}:\\s+)(\\S+)(\\s*(?:\\s#.*)?)$`);
  for (let i = from; i < to; i++) {
    const match = lines[i].match(pattern);
    if (match) return { i, match };
  }
  return null;
}

/** The value of `key` inside one entry, as typed, or undefined. */
function readValue(lines, range, key) {
  return matchValue(lines, range, key)?.match[2];
}

/**
 * Rewrite the value of `key` inside one entry, keeping any trailing comment.
 * Returns undefined when the entry has no such line.
 */
function rewriteValue(lines, range, key, rewrite) {
  const found = matchValue(lines, range, key);
  if (!found) return undefined;
  const { i, match } = found;
  const value = rewrite(match[2]);
  lines[i] = `${match[1]}${value.text}${match[3]}`;
  return value.parsed;
}

/**
 * Apply the repairs to the file's text, line by line, so comments and layout
 * survive. The edits are made on the text and on a copy of the parsed config
 * side by side, and the file is only written when re-parsing the new text gives
 * exactly that config. Anything laid out in a way these edits don't understand
 * (flow style, anchors) fails that check and is left for a person to fix.
 */
function applyFixes(results, gitRoot, config) {
  const repairs = results.filter(r => r._fix);
  if (!repairs.length) return;

  const configPath = path.join(gitRoot, CONFIG_FILE);
  let content;
  try {
    if (fs.lstatSync(configPath).isSymbolicLink()) return;
    content = fs.readFileSync(configPath, 'utf-8');
  } catch {
    return;
  }

  const lines = content.split('\n');
  const entries = locateEntries(lines);
  if (!entries || entries.length !== config.navigation.length) return;

  const expected = structuredClone(config);
  const removed = new Set();
  const applied = [];

  for (const result of repairs) {
    const { _fix: repair } = result;
    const entry = expected.navigation[repair.index];
    const range = entries[repair.index];

    if (repair.type === 'remove') {
      removed.add(repair.index);
    } else if (repair.type === 'quote') {
      // Quote what was typed, not the number YAML made of it (`007`, `1e3`).
      // That's only right when what was typed is the number itself. An alias
      // (`*year`) would be quoted as its own name, so it's left for a hand edit.
      const raw = readValue(lines, range, repair.key);
      if (raw === undefined) return;
      if (!PLAIN_SCALAR.test(raw)) {
        result.fixable = false;
        continue;
      }
      rewriteValue(lines, range, repair.key, () => ({ text: `"${raw}"` }));
      entry[repair.key] = raw;
    } else if (repair.type === 'kind') {
      const parsed = rewriteValue(lines, range, 'kind', () => ({ text: repair.kind, parsed: repair.kind }));
      if (parsed === undefined) return;
      entry.kind = parsed;
    }
    applied.push(result);
  }

  // Bottom up, so the ranges above a removal still point at the right lines.
  for (const index of [...removed].sort((a, b) => b - a)) {
    lines.splice(entries[index].from, entries[index].to - entries[index].from);
  }
  expected.navigation = expected.navigation.filter((_entry, index) => !removed.has(index));

  const fixed = lines.join('\n');
  if (!isDeepStrictEqual(parseConfig(fixed).config, expected)) return;

  fs.writeFileSync(configPath, fixed);
  for (const r of applied) r.message += ' (fixed)';
}
