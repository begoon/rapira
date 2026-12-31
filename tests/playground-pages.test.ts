import { describe, test, expect } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { EXAMPLE_TITLES_EN, playgroundPage } from '../scripts/playground-pages.ts';
import { run } from '../src/interpreter.ts';
import { formatBuildTime } from '../web/lib/build-info.ts';
import { STRINGS } from '../web/lib/strings.ts';

const bundled = readFileSync('web/index.html', 'utf8');

describe('playground pages', () => {
  test('both addresses load the same files', () => {
    const files = (html: string, base: string): string[] =>
      [...html.matchAll(/(?:src|href)="(\.[^"]*)"/g)].map((m) => new URL(m[1]!, base).pathname);
    const ru = files(playgroundPage(bundled, 'ru'), 'http://site/');
    expect(ru).toEqual(['/styles.css', '/main.ts']);
    expect(files(playgroundPage(bundled, 'en'), 'http://site/en/')).toEqual(ru);
  });

  test('each page names its language', () => {
    for (const lang of ['ru', 'en'] as const) {
      const html = playgroundPage(bundled, lang);
      expect(html).toContain(`<html lang="${lang}">`);
      expect(html).toContain(`<title>${STRINGS[lang].title}</title>`);
      expect(html).toContain('hreflang="ru" href="https://rapira-lang.org/"');
      expect(html).toContain('hreflang="en" href="https://rapira-lang.org/en/"');
    }
  });

  test('no text is left outside the string table', () => {
    const code = readFileSync('web/main.ts', 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    // The language name, the brand and two debugger commands.
    expect(code.match(/[А-Яа-яЁё]+/g)?.sort()).toEqual(['ПУСК', 'РАПИРА', 'Русский', 'ШАГ']);
  });

  test('the build time has the date, hours and minutes', () => {
    const at = '2026-12-31T23:05:40.000Z';
    expect(formatBuildTime(at, 'en', 'UTC')).toMatch(/^31 December 2026.* 23:05$/);
    expect(formatBuildTime(at, 'ru', 'UTC')).toMatch(/^31 декабря 2026.* 23:05$/);
    expect(formatBuildTime(at, 'en', 'Europe/Moscow')).toMatch(/^1 January 2027.* 02:05$/);
  });

  test('the samples run', () => {
    expect(run(STRINGS.en.sample)).toEqual(run(STRINGS.ru.sample));
  });

  test('every example has an English title', () => {
    const names = readdirSync('tests/snippets').filter((f) => f.endsWith('.rap')).map((f) => f.slice(0, -4)).sort();
    expect(Object.keys(EXAMPLE_TITLES_EN).sort()).toEqual(names);
  });
});
