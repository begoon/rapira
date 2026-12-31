import { describe, test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { hasEntries, release } from '../scripts/changelog.ts';

const OLD = '## 0.1.0 — 2026-01-01\n\n- First.\n';

describe('changelog', () => {
  test('only entries under Unreleased count', () => {
    expect(hasEntries(`# Changelog\n\n## Unreleased\n\n### Added\n\n- New.\n\n${OLD}`)).toBe(true);
    expect(hasEntries(`# Changelog\n\n## Unreleased\n\n- New.\n`)).toBe(true);
    expect(hasEntries(`# Changelog\n\n## Unreleased\n\n${OLD}`)).toBe(false);
    expect(hasEntries(`# Changelog\n\n${OLD}`)).toBe(false);
  });

  test('a release takes the entries and leaves Unreleased empty', () => {
    const done = release(`# Changelog\n\n## Unreleased\n\n- New.\n\n${OLD}`, '0.2.0', '2026-02-03');
    expect(done).toBe(`# Changelog\n\n## Unreleased\n\n## 0.2.0 — 2026-02-03\n\n- New.\n\n${OLD}`);
    expect(hasEntries(done)).toBe(false);
  });

  test('CHANGELOG.md has a place for new entries and lists the current version', () => {
    const changelog = readFileSync('CHANGELOG.md', 'utf8');
    const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
    expect(changelog).toContain('\n## Unreleased\n');
    expect(changelog).toContain(`\n## ${version} — `);
  });
});
