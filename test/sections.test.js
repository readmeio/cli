import fs from 'node:fs';
import path from 'node:path';

import { expect, test } from 'vitest';

import { lint } from '../src/commands/lint.js';
import { syncOas } from '../src/commands/oas-sync.js';
import { validateOas } from '../src/commands/oas-validate.js';
import { loadSections } from '../src/utils/sections.js';

import { makeRepo, rmRepo } from './helpers.js';

const PAGE = '---\ntitle: Page\n---\n\nHello.\n';

const README_YAML = `navigation:
  - kind: home
    name: Home
  - kind: guide
    directory: docs
    name: Guides
  - kind: guide
    directory: sdks
    name: SDKs
  - kind: reference
    directory: reference
  - kind: reference
    directory: apis
    name: Partner API
  - kind: url
    url: https://example.com
    name: Status
`;

const SPEC = JSON.stringify({
  openapi: '3.0.0',
  info: { title: 'Partner', version: '1.0.0' },
  paths: {
    '/pets': { get: { operationId: 'listPets', tags: ['Pets'], responses: { 200: { description: 'OK' } } } },
  },
});

async function lintRepo(files) {
  const root = makeRepo(files);
  try {
    return await lint({ cwd: root, nonInteractive: true });
  } finally {
    rmRepo(root);
  }
}

const forRule = (results, rule) => results.filter(r => r.rule === rule);

test('a repo without _readme.yaml resolves to the built-in sections', () => {
  const root = makeRepo({ 'docs/a.md': PAGE });
  try {
    const sections = loadSections(root);
    expect(sections.exists).toBe(false);
    expect(sections.directories()).toStrictEqual(['docs', 'reference', 'custom_pages', 'recipes']);
  } finally {
    rmRepo(root);
  }
});

test('a repo without _readme.yaml lints exactly as before, with nothing about the config', async () => {
  const { files, results } = await lintRepo({
    'docs/a.md': PAGE,
    'docs/_order.yaml': '- a\n',
    // Not a section: no _readme.yaml declares it, and it has no _order.yaml.
    'notes/scratch.md': 'not frontmatter at all',
  });
  expect(files).toStrictEqual(['docs/a.md']);
  expect(results).toStrictEqual([]);
});

test('a declared guide section is linted like docs', async () => {
  const { files, results } = await lintRepo({
    '_readme.yaml': README_YAML,
    'docs/a.md': PAGE,
    'docs/_order.yaml': '- a\n',
    'sdks/node.md': '---\ntitle: Node\ntitel: typo\n---\n\nSee [missing](doc:nope).\n',
    'sdks/python.md': '---\ntitle: Python\n---\n',
    'sdks/_order.yaml': '- node\n- ghost\n',
  });

  expect(files).toContain('sdks/node.md');
  expect(forRule(results, 'config')).toStrictEqual([]);

  const messages = results.map(r => `${r.file}: ${r.message}`);
  const has = text => messages.some(m => m.includes(text));
  expect(has('sdks/node.md: Unknown property: "titel"')).toBe(true);
  expect(has('sdks/node.md: Broken link: "doc:nope"')).toBe(true);
  expect(has('sdks/python.md: Empty page')).toBe(true);
  expect(has('sdks/_order.yaml: Missing from _order.yaml: python')).toBe(true);
  expect(has('sdks/_order.yaml: Stale entry: "ghost"')).toBe(true);
});

test('links resolve to pages in a declared section', async () => {
  const { results } = await lintRepo({
    '_readme.yaml': README_YAML,
    'docs/a.md': '---\ntitle: A\n---\n\nSee [node](doc:node).\n',
    'docs/_order.yaml': '- a\n',
    'sdks/node.md': PAGE,
    'sdks/_order.yaml': '- node\n',
  });
  expect(forRule(results, 'links')).toStrictEqual([]);
});

test('the same slug in two sections is not a duplicate, but twice in one declared section is', async () => {
  const { results } = await lintRepo({
    '_readme.yaml': README_YAML,
    'docs/intro.md': PAGE,
    'docs/_order.yaml': '- intro\n',
    'sdks/intro.md': PAGE,
    'sdks/Node/intro.md': PAGE,
    'sdks/Node/_order.yaml': '- intro\n',
    'sdks/_order.yaml': '- intro\n- Node\n',
  });
  const duplicates = forRule(results, 'duplicates');
  expect(duplicates).toHaveLength(1);
  expect(duplicates[0].file.startsWith('sdks/')).toBe(true);
});

test('a folder that looks like a section but is not declared gets a warning, not an error', async () => {
  const withoutConfig = await lintRepo({
    'docs/a.md': PAGE,
    'docs/_order.yaml': '- a\n',
    'sdks/node.md': PAGE,
    'sdks/_order.yaml': '- node\n',
  });
  expect(withoutConfig.hasErrors).toBe(false);
  expect(withoutConfig.results.map(r => [r.file, r.rule, r.severity])).toStrictEqual([['sdks', 'config', 'warning']]);
  expect(withoutConfig.results[0].message).toMatch(/no _readme\.yaml declaring it/);

  const withConfig = await lintRepo({
    '_readme.yaml': 'navigation:\n  - kind: guide\n    directory: docs\n',
    'docs/a.md': PAGE,
    'docs/_order.yaml': '- a\n',
    'sdks/node.md': PAGE,
    'sdks/_order.yaml': '- node\n',
  });
  expect(withConfig.hasErrors).toBe(false);
  expect(withConfig.results[0].message).toMatch(/isn't declared in _readme\.yaml/);
});

test('an unparseable _readme.yaml is an error, and the built-ins are still linted', async () => {
  const { files, results } = await lintRepo({
    '_readme.yaml': 'navigation: [unclosed\n',
    'docs/a.md': PAGE,
    'docs/_order.yaml': '- a\n',
  });
  expect(files).toStrictEqual(['docs/a.md']);
  const config = forRule(results, 'config');
  expect(config).toHaveLength(1);
  expect(config[0].severity).toBe('error');
  expect(config[0].file).toBe('_readme.yaml');
});

test('_readme.yaml entries ReadMe would reject are errors', async () => {
  const { results } = await lintRepo({
    '_readme.yaml': `navigation:
  - kind: guide
    directory: sdks
  - kind: guide
    directory: sdks
  - kind: guide
    directory: Bad Name
  - kind: guide
    directory: guides
  - kind: reference
    directory: docs
  - kind: recipes
    directory: cookbook
  - kind: home
  - kind: home
  - kind: url
    url: javascript:alert(1)
  - kind: custom_pages
  - kind: guide
  - kind: changelog
    directory: changelogs
  - kind: custom_pages
    slug: 404
`,
    'docs/a.md': PAGE,
    'docs/_order.yaml': '- a\n',
  });
  const errors = forRule(results, 'config')
    .filter(r => r.severity === 'error')
    .map(r => r.message);
  const expected = [
    'Duplicate section: the "sdks" directory',
    'Invalid directory: "Bad Name"',
    'Reserved directory: "guides"',
    'the "docs" directory must use the "guide" kind',
    '"cookbook" must be one of guide or reference',
    'a "home" entry may only appear once',
    'a "url" entry needs a "url" that\'s an http(s) or mailto link',
    'a "custom_pages" entry needs a "slug"',
    'a "guide" entry needs a "directory"',
    'a "changelog" entry can\'t have a "directory"',
    '404 must be wrapped in quotes to be used as a slug',
  ];
  for (const text of expected) {
    expect(
      errors.some(m => m.includes(text)),
      `expected an error containing: ${text}`,
    ).toBe(true);
  }
  expect(errors).toHaveLength(expected.length);
});

test('things ReadMe does not recognize in a navigation are errors, since it ignores the whole navigation', async () => {
  const { results, hasErrors } = await lintRepo({
    '_readme.yaml': `theme: dark
navigation:
  - kind: hologram
  - kind: guide
    directory: docs
    color: blue
  - kind: custom_pages
    slug: pricing
  - kind: custom_pages
    slug: terms
`,
    'docs/a.md': PAGE,
    'docs/_order.yaml': '- a\n',
    // A custom page can be raw HTML, so this one isn't missing.
    'custom_pages/terms.html': '<h1>Terms</h1>',
  });
  expect(hasErrors).toBe(true);
  const config = forRule(results, 'config');
  const errors = config.filter(r => r.severity === 'error').map(r => r.message);
  expect(errors).toHaveLength(2);
  expect(errors.some(m => m.includes('"hologram"'))).toBe(true);
  expect(errors.some(m => m.includes('"color"'))).toBe(true);
  // Nothing sensible to do about these automatically.
  expect(config.some(r => r.fixable)).toBe(false);

  // ReadMe skips an unknown top-level key and keeps the rest of the file, and
  // a page that's listed but missing doesn't invalidate it either.
  const warnings = config.filter(r => r.severity === 'warning').map(r => r.message);
  expect(warnings).toHaveLength(2);
  expect(warnings.some(m => m.includes('"theme"'))).toBe(true);
  expect(warnings.some(m => m.includes('custom_pages/pricing.md'))).toBe(true);
});

test('a navigation that is not a list is an error', async () => {
  const { results, hasErrors } = await lintRepo({
    '_readme.yaml': 'navigation: docs\n',
    'docs/a.md': PAGE,
    'docs/_order.yaml': '- a\n',
  });
  expect(hasErrors).toBe(true);
  expect(forRule(results, 'config')).toHaveLength(1);
});

const BROKEN_YAML = `# Our navigation
navigation:
  - kind: home
  - kind: reference # should be a guide
    directory: docs
    name: Guides

  # Yearly notes
  - kind: guide
    directory: 2026 # the year
  - kind: guide
    directory: sdks
    name: SDKs
  - kind: guide
    directory: sdks
    name: SDKs
  - kind: home
  - kind: custom_pages
    slug: 404
  # trailing comment
`;

const BROKEN_FILES = {
  '_readme.yaml': BROKEN_YAML,
  'docs/a.md': PAGE,
  'docs/_order.yaml': '- a\n',
  'custom_pages/404.md': PAGE,
};

test('lint reports the fixable problems in _readme.yaml as fixable, and leaves the file alone', async () => {
  const root = makeRepo(BROKEN_FILES);
  try {
    const { results, hasErrors } = await lint({ cwd: root, nonInteractive: true });
    const config = forRule(results, 'config');
    expect(hasErrors).toBe(true);
    expect(config).toHaveLength(5);
    expect(config.every(r => r.severity === 'error' && r.fixable)).toBe(true);
    expect(fs.readFileSync(path.join(root, '_readme.yaml'), 'utf-8')).toBe(BROKEN_YAML);
  } finally {
    rmRepo(root);
  }
});

test('lint --fix repairs _readme.yaml in place, keeping comments and layout', async () => {
  const root = makeRepo(BROKEN_FILES);
  try {
    const { results } = await lint({ cwd: root, fix: true, nonInteractive: true });
    const config = forRule(results, 'config');
    expect(config).toHaveLength(5);
    expect(config.every(r => r.message.endsWith('(fixed)'))).toBe(true);

    expect(fs.readFileSync(path.join(root, '_readme.yaml'), 'utf-8')).toBe(`# Our navigation
navigation:
  - kind: home
  - kind: guide # should be a guide
    directory: docs
    name: Guides

  # Yearly notes
  - kind: guide
    directory: "2026" # the year
  - kind: guide
    directory: sdks
    name: SDKs
  - kind: custom_pages
    slug: "404"
  # trailing comment
`);

    // And the repaired file is clean.
    const again = await lint({ cwd: root, nonInteractive: true });
    expect(forRule(again.results, 'config').filter(r => r.severity === 'error')).toStrictEqual([]);
  } finally {
    rmRepo(root);
  }
});

test('lint --fix leaves a _readme.yaml it cannot safely edit untouched', async () => {
  // Flow style: valid YAML, but not something a line edit can repair.
  const flow = 'navigation: [{kind: home}, {kind: home}, {kind: guide, directory: 2026}]\n';
  const root = makeRepo({ '_readme.yaml': flow, 'docs/a.md': PAGE, 'docs/_order.yaml': '- a\n' });
  try {
    const { results, hasErrors } = await lint({ cwd: root, fix: true, nonInteractive: true });
    const config = forRule(results, 'config');
    expect(hasErrors).toBe(true);
    expect(config).toHaveLength(2);
    expect(config.some(r => r.message.endsWith('(fixed)'))).toBe(false);
    expect(fs.readFileSync(path.join(root, '_readme.yaml'), 'utf-8')).toBe(flow);
  } finally {
    rmRepo(root);
  }
});

test('a built-in listed without a name takes the name ReadMe gives it', () => {
  const root = makeRepo({
    '_readme.yaml':
      'navigation:\n  - kind: reference\n    directory: reference\n  - kind: guide\n    directory: docs\n',
  });
  try {
    const sections = loadSections(root);
    expect(sections.order.slice(0, 2)).toStrictEqual(['reference', 'docs']);
    expect(sections.byDirectory.get('docs').label).toBe('Guides');
    expect(sections.byDirectory.get('reference').label).toBe('API Reference');
    expect(sections.kindOf('docs')).toBe('guide');
  } finally {
    rmRepo(root);
  }
});

test('a directory that looks like a date stays a string, and a bare number has to be quoted', async () => {
  const files = {
    '_readme.yaml': 'navigation:\n  - kind: guide\n    directory: 2026\n  - kind: guide\n    directory: 2026-07-31\n',
  };
  const root = makeRepo(files);
  try {
    expect(loadSections(root).declaredDirectories()).toStrictEqual(['2026-07-31']);
  } finally {
    rmRepo(root);
  }

  const { results } = await lintRepo(files);
  expect(forRule(results, 'config').map(r => r.message)).toStrictEqual([
    'Invalid directory: 2026 must be wrapped in quotes to be used as a directory (navigation[0])',
  ]);
});

test('oas:sync and oas:validate cover a declared reference section', async () => {
  const root = makeRepo({
    '_readme.yaml': README_YAML,
    'apis/partner.json': SPEC,
  });
  try {
    const validated = await validateOas({ cwd: root });
    expect(validated.fileCount).toBe(1);
    expect(validated.results[0].section).toBe('apis');

    const [result] = syncOas(root);
    expect(result.section).toBe('apis');
    expect(result.changes.added.length).toBeGreaterThan(0);
    expect(fs.existsSync(path.join(root, 'apis'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'reference'))).toBe(false);

    const { results } = await lint({ cwd: root, nonInteractive: true });
    expect(forRule(results, 'oas-reference')).toStrictEqual([]);
  } finally {
    rmRepo(root);
  }
});

test('lint flags a missing page for a spec in a declared reference section', async () => {
  const { results } = await lintRepo({
    '_readme.yaml': README_YAML,
    'apis/partner.json': SPEC,
  });
  const missing = forRule(results, 'oas-reference');
  expect(missing).toHaveLength(1);
  expect(missing[0].file).toBe('apis/partner.json');
});

test('a reference-kind folder is ignored by the OAS tooling until it is declared', async () => {
  const root = makeRepo({ 'apis/partner.json': SPEC, 'docs/a.md': PAGE });
  try {
    expect(syncOas(root)).toBeNull();
    await expect(validateOas({ cwd: root })).resolves.toBeNull();
  } finally {
    rmRepo(root);
  }
});

test('a symlinked _readme.yaml is refused, and declares nothing', async () => {
  const outside = makeRepo({ 'config.yaml': 'navigation:\n  - kind: guide\n    directory: sdks\n' });
  const root = makeRepo({ 'docs/a.md': PAGE, 'docs/_order.yaml': '- a\n', 'sdks/node.md': PAGE });
  try {
    fs.symlinkSync(path.join(outside, 'config.yaml'), path.join(root, '_readme.yaml'));

    expect(loadSections(root).declaredDirectories()).toStrictEqual([]);

    const { files, results } = await lint({ cwd: root, nonInteractive: true });
    expect(files).toStrictEqual(['docs/a.md']);
    expect(forRule(results, 'config')).toMatchObject([{ file: '_readme.yaml', severity: 'error' }]);
  } finally {
    rmRepo(root);
    rmRepo(outside);
  }
});

test('oas:sync refuses a symlink in a declared reference section before touching any section', () => {
  const outside = makeRepo({ 'elsewhere.json': SPEC });
  const root = makeRepo({ '_readme.yaml': README_YAML, 'reference/partner.json': SPEC, 'apis/.keep': '' });
  try {
    fs.symlinkSync(path.join(outside, 'elsewhere.json'), path.join(root, 'apis/linked.json'));

    expect(() => syncOas(root)).toThrow(/symbolic links/);
    expect(fs.readdirSync(path.join(root, 'reference'))).toStrictEqual(['partner.json']);
  } finally {
    rmRepo(root);
    rmRepo(outside);
  }
});

test('a section named after an Object.prototype property is an ordinary section', async () => {
  const { files, results, hasErrors } = await lintRepo({
    '_readme.yaml': 'navigation:\n  - kind: guide\n    directory: constructor\n',
    'constructor/a.md': PAGE,
    'constructor/_order.yaml': '- a\n',
  });
  expect(files).toStrictEqual(['constructor/a.md']);
  expect(hasErrors).toBe(false);
  expect(results).toStrictEqual([]);
});

test('settings groups sit beside the navigation, and only a non-object one is flagged', async () => {
  const { results, hasErrors } = await lintRepo({
    '_readme.yaml': `navigation:
  - kind: guide
    directory: docs
appearance:
  brand:
    theme: dark
reference: enabled
`,
    'docs/a.md': PAGE,
    'docs/_order.yaml': '- a\n',
  });
  expect(hasErrors).toBe(false);
  const config = forRule(results, 'config');
  expect(config).toHaveLength(1);
  expect(config[0].severity).toBe('warning');
  expect(config[0].message).toContain('"reference" must be an object');
});

test('a section inside a group is a section, and is linted like one', async () => {
  const root = makeRepo({
    '_readme.yaml': `navigation:
  - kind: guide
    directory: docs
  - kind: group
    name: More
    icon: fa-folder
    children:
      - kind: guide
        directory: sdks
        name: SDKs
      - kind: reference
        directory: apis
      - kind: graphql
      - kind: url
        url: /status
        new_tab: true
      - kind: url
        url: mailto:help@example.com
`,
    'docs/a.md': PAGE,
    'docs/_order.yaml': '- a\n',
    'sdks/b.md': PAGE,
  });
  try {
    const sections = loadSections(root);
    expect(sections.declaredDirectories()).toStrictEqual(['sdks', 'apis']);
    expect(sections.kindOf('apis')).toBe('reference');
    expect(sections.byDirectory.get('sdks').label).toBe('SDKs');

    const { files, results } = await lint({ cwd: root, nonInteractive: true });
    expect(files).toContain('sdks/b.md');
    expect(forRule(results, 'config')).toStrictEqual([]);
    // `sdks/` has no _order.yaml, which is only reported for a real section.
    expect(results.some(r => r.rule === 'ordering' && r.file.startsWith('sdks'))).toBe(true);
  } finally {
    rmRepo(root);
  }
});

test('group rules: no nesting, no version switcher, uniqueness across the whole navigation', async () => {
  const root = makeRepo({
    '_readme.yaml': `navigation:
  - kind: guide
    directory: sdks
  - kind: home
  - kind: group
    children:
      - kind: guide
        directory: sdks
      - kind: home
      - kind: version
      - kind: group
        children: []
      - kind: guide
        directory: 2026
  - kind: group
    name: Empty
`,
    'docs/a.md': PAGE,
    'docs/_order.yaml': '- a\n',
  });
  try {
    const { results } = await lint({ cwd: root, nonInteractive: true });
    const errors = forRule(results, 'config').filter(r => r.severity === 'error');
    const expected = [
      'Duplicate section: the "sdks" directory',
      'a "home" entry may only appear once',
      'a "version" entry can\'t be placed inside a group (navigation[2].children[2]',
      "a group can't be placed inside another group (navigation[2].children[3]",
      '2026 must be wrapped in quotes',
      'a "group" entry needs a list of "children" (navigation[3])',
    ];
    for (const text of expected) {
      expect(
        errors.some(r => r.message.includes(text)),
        `expected an error containing: ${text}`,
      ).toBe(true);
    }
    expect(errors).toHaveLength(expected.length);
    // Only top-level entries are repaired, so nothing inside the group is fixable.
    expect(errors.some(r => r.fixable)).toBe(false);

    // A version switcher or nested group isn't a section, so `sdks` is declared once.
    expect(loadSections(root).declaredDirectories()).toStrictEqual(['sdks']);
  } finally {
    rmRepo(root);
  }
});

test('null name and icon read as unset', async () => {
  const { results } = await lintRepo({
    '_readme.yaml': `navigation:
  - kind: guide
    directory: docs
    name: null
    icon: null
    hidden: null
`,
    'docs/a.md': PAGE,
    'docs/_order.yaml': '- a\n',
  });
  expect(forRule(results, 'config')).toStrictEqual([]);
});

test('directories ReadMe added to its reserved list are refused', async () => {
  const reserved = ['page', 'changelog', 'guide', 'home', 'readme_config', 'review', 'api_definitions'];
  const { results } = await lintRepo({
    '_readme.yaml': `navigation:\n${reserved.map(d => `  - kind: guide\n    directory: ${d}\n`).join('')}`,
    'docs/a.md': PAGE,
    'docs/_order.yaml': '- a\n',
  });
  const errors = forRule(results, 'config').map(r => r.message);
  expect(errors).toStrictEqual(reserved.map(d => `Reserved directory: "${d}" can't be used as a section`));
});

test('a built-in that takes no directory is not offered a kind fix that would break the entry', async () => {
  const yaml = `navigation:
  - kind: guide
    directory: custom_pages
  - kind: guide
    directory: changelogs
`;
  const root = makeRepo({ '_readme.yaml': yaml, 'docs/a.md': PAGE, 'docs/_order.yaml': '- a\n' });
  try {
    const { results } = await lint({ cwd: root, nonInteractive: true, fix: true });
    const errors = forRule(results, 'config').filter(r => r.severity === 'error');
    expect(errors).toHaveLength(2);
    expect(errors[0].message).toContain('"custom_pages" entry and its "slug"');
    expect(errors[1].message).toContain('"changelog" entry, which takes none');
    expect(errors.some(r => r.fixable)).toBe(false);
    expect(fs.readFileSync(path.join(root, '_readme.yaml'), 'utf-8')).toBe(yaml);
  } finally {
    rmRepo(root);
  }
});

test('lint --fix does not remove a valid section because an invalid one came first', async () => {
  const yaml = `navigation:
  - kind: recipes
    directory: sdks
  - kind: guide
    directory: sdks
`;
  const root = makeRepo({ '_readme.yaml': yaml, 'docs/a.md': PAGE, 'docs/_order.yaml': '- a\n' });
  try {
    const { results } = await lint({ cwd: root, nonInteractive: true, fix: true });
    const errors = forRule(results, 'config').filter(r => r.severity === 'error');
    expect(errors.map(r => r.message)).toStrictEqual([
      'Invalid kind: "sdks" must be one of guide or reference, not "recipes"',
      'Duplicate section: the "sdks" directory is declared more than once',
    ]);
    expect(errors.some(r => r.fixable)).toBe(false);
    expect(fs.readFileSync(path.join(root, '_readme.yaml'), 'utf-8')).toBe(yaml);
    expect(loadSections(root).kindOf('sdks')).toBe('guide');
  } finally {
    rmRepo(root);
  }
});

test('lint --fix only removes a duplicate section that repeats an earlier one exactly', async () => {
  const yaml = `navigation:
  - kind: guide
    directory: apis
  - kind: reference
    directory: apis
    name: Public API
`;
  const root = makeRepo({ '_readme.yaml': yaml, 'docs/a.md': PAGE, 'docs/_order.yaml': '- a\n' });
  try {
    const { results } = await lint({ cwd: root, nonInteractive: true, fix: true });
    const errors = forRule(results, 'config').filter(r => r.severity === 'error');
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toBe('Duplicate section: the "apis" directory is declared more than once');
    expect(errors[0].fixable).toBe(false);
    expect(fs.readFileSync(path.join(root, '_readme.yaml'), 'utf-8')).toBe(yaml);
  } finally {
    rmRepo(root);
  }
});

test('lint --fix only removes a repeated singleton or custom page that copies the first exactly', async () => {
  const yaml = `navigation:
  - kind: home
  - kind: custom_pages
    slug: faq
  - kind: home
    name: Start
    hidden: true
  - kind: custom_pages
    slug: faq
    name: FAQ
  - kind: home
`;
  const root = makeRepo({
    '_readme.yaml': yaml,
    'docs/a.md': PAGE,
    'docs/_order.yaml': '- a\n',
    'custom_pages/faq.md': PAGE,
  });
  try {
    const { results } = await lint({ cwd: root, nonInteractive: true, fix: true });
    const errors = forRule(results, 'config').filter(r => r.severity === 'error');
    expect(errors.map(r => [r.message, r.fixable])).toStrictEqual([
      ['Duplicate entry: a "home" entry may only appear once', false],
      ['Duplicate entry: the "faq" custom page is listed more than once', false],
      ['Duplicate entry: a "home" entry may only appear once (fixed)', true],
    ]);
    // Only the bare copy of the first `home` is gone.
    expect(fs.readFileSync(path.join(root, '_readme.yaml'), 'utf-8')).toBe(yaml.replace(/ {2}- kind: home\n$/, ''));
  } finally {
    rmRepo(root);
  }
});

test('lint --fix leaves a number that comes from a YAML alias alone, and still repairs the rest', async () => {
  const root = makeRepo({
    '_readme.yaml': `appearance:
  year: &year 2026
navigation:
  - kind: guide
    directory: *year
  - kind: guide
    directory: 2025
`,
    'docs/a.md': PAGE,
    'docs/_order.yaml': '- a\n',
  });
  try {
    const { results } = await lint({ cwd: root, nonInteractive: true, fix: true });
    const errors = forRule(results, 'config').filter(r => r.severity === 'error');
    expect(errors.map(r => [r.message, r.fixable])).toStrictEqual([
      ['Invalid directory: 2026 must be wrapped in quotes to be used as a directory (navigation[0])', false],
      ['Invalid directory: 2025 must be wrapped in quotes to be used as a directory (navigation[1]) (fixed)', true],
    ]);
    expect(fs.readFileSync(path.join(root, '_readme.yaml'), 'utf-8')).toBe(`appearance:
  year: &year 2026
navigation:
  - kind: guide
    directory: *year
  - kind: guide
    directory: "2025"
`);
  } finally {
    rmRepo(root);
  }
});

test('oas:sync refuses a reference section that links outside the repo, and follows one that stays inside', () => {
  const outside = makeRepo({ 'partner.json': SPEC });
  const root = makeRepo({ '_readme.yaml': README_YAML, 'reference/partner.json': SPEC, 'specs/partner.json': SPEC });
  try {
    fs.symlinkSync(outside, path.join(root, 'apis'));
    expect(() => syncOas(root)).toThrow(/leads outside the repository/);
    // Refused before any section was synced, `reference/` included.
    expect(fs.readdirSync(outside)).toStrictEqual(['partner.json']);
    expect(fs.readdirSync(path.join(root, 'reference'))).toStrictEqual(['partner.json']);

    fs.unlinkSync(path.join(root, 'apis'));
    fs.symlinkSync(path.join(root, 'specs'), path.join(root, 'apis'));
    const results = syncOas(root);
    expect(results.map(r => r.section)).toStrictEqual(['reference', 'apis']);
    expect(fs.readdirSync(path.join(root, 'specs')).length).toBeGreaterThan(1);
  } finally {
    rmRepo(root);
    rmRepo(outside);
  }
});
