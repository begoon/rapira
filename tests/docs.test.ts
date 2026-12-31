import { describe, test, expect } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { PAGES, renderPage, slug } from '../scripts/docs-build.ts';
import { decodeShare } from '../web/lib/share.ts';

const read = (file: string): string => readFileSync(file, 'utf8');
const programs = (file: string): string[] => read(file).match(/```rapira-(?:run|input)\n[\s\S]*?```/g) ?? [];
const outline = (file: string): number[] => [...read(file).matchAll(/^(#+) /gm)].map((m) => m[1]!.length);

const rendered = new Map(await Promise.all(PAGES.map(async (p) => [p.path, await renderPage(p)] as const)));

describe('docs pages', () => {

  test('links lead to existing pages and headings', () => {
    for (const [path, html] of rendered) {
      for (const [, href] of html.matchAll(/href="([^"]*)"/g)) {
        const url = new URL(href!, `http://site/${path}`);
        if (url.host !== 'site' || url.hash.startsWith('#p=')) continue;
        const target = url.pathname.slice(1);
        if (['', 'en/', 'docs.css'].includes(target)) continue;
        const page = rendered.get(target);
        expect(page, `${path}: ${href}`).toBeDefined();
        if (url.hash) expect(page!, `${path}: ${href}`).toContain(`id="${decodeURIComponent(url.hash.slice(1))}"`);
      }
    }
  });

  test('every example opens in the playground as written', async () => {
    for (const page of PAGES.filter((p) => p.source.includes('guide'))) {
      const hashes = [...rendered.get(page.path)!.matchAll(/href="[^"#]*(#p=[^"]*)"/g)].map((m) => m[1]!);
      expect(rendered.get(page.path)!).toContain(page.lang === 'en' ? 'href="../../en/#p=' : 'href="../#p=');
      const links = await Promise.all(hashes.map(async (hash) => (await decodeShare(hash))!));
      const written = programs(page.source);
      const body = (kind: string): string[] => written
        .filter((b) => b.startsWith(`\`\`\`${kind}\n`))
        .map((b) => b.slice(kind.length + 4, -3));
      expect(links.map((l) => l.program)).toEqual(body('rapira-run'));
      expect(links.map((l) => l.input).filter(Boolean)).toEqual(body('rapira-input'));
    }
  });

  test('both languages stay in step', () => {
    expect(programs('web/docs/guide.en.md')).toEqual(programs('web/docs/guide.ru.md'));
    expect(outline('web/docs/cli.ru.md')).toEqual(outline('web/docs/cli.en.md'));
    expect(outline('SPEC.ru.md')).toEqual(outline('SPEC.md'));
    for (const page of PAGES) {
      expect(existsSync(page.source)).toBe(true);
      if (page.translation) expect(rendered.has(page.translation)).toBe(true);
    }
  });

  test('anchors keep Cyrillic', () => {
    expect(slug('2.1. Алфавит')).toBe('21-алфавит');
  });
});
