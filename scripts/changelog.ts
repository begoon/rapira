#!/usr/bin/env bun
/**
 * Release steps for CHANGELOG.md, run by `npm version` (see package.json):
 *   check    — before the bump: refuse to release if nothing is listed
 *   release  — after it: turn "Unreleased" into the new version, dated today
 */

import { readFileSync, writeFileSync } from 'node:fs';

const FILE = 'CHANGELOG.md';
const UNRELEASED = /^## Unreleased\n([\s\S]*?)(?=^## |(?![\s\S]))/m;

export function hasEntries(changelog: string): boolean {
  return /^- /m.test(UNRELEASED.exec(changelog)?.[1] ?? '');
}

export function release(changelog: string, version: string, date: string): string {
  return changelog.replace(/^## Unreleased\n/m, () => `## Unreleased\n\n## ${version} — ${date}\n`);
}

if (import.meta.main) {
  const changelog = readFileSync(FILE, 'utf8');
  if (process.argv[2] === 'check') {
    if (!hasEntries(changelog)) {
      console.error(`${FILE}: nothing under "## Unreleased"; describe the release there and commit it first`);
      process.exit(1);
    }
  } else if (process.argv[2] === 'release') {
    const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
    writeFileSync(FILE, release(changelog, version, new Date().toISOString().slice(0, 10)));
  } else {
    console.error('usage: changelog.ts check|release');
    process.exit(2);
  }
}
