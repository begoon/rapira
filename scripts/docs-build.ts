/**
 * Renders the Markdown documentation into static HTML pages.
 *
 * Fences marked `rapira-run` are executed here, so the output shown on a page
 * always comes from the current interpreter; a failing example fails the
 * build. A `rapira-input` fence supplies the input lines of the next one.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { classHighlighter, highlightCode } from '@lezer/highlight';

import { eventsToSvg } from '../cli/svg.ts';
import type { GfxEvent } from '../src/graphics.ts';
import { runWith } from '../src/interpreter.ts';
import { inputLines, PlaygroundHost } from '../web/lib/playground-host.ts';
import { rapiraLanguage } from '../web/lib/rapira-mode.ts';
import { encodeShare } from '../web/lib/share.ts';
import type { Lang } from '../web/lib/strings.ts';
import { PLAYGROUND_PATH, SITE } from './playground-pages.ts';

interface Page {
  /** Markdown source, relative to the repository root. */
  source: string;
  /** Directory of the page, relative to the site root. */
  path: string;
  lang: Lang;
  nav: string;
  description: string;
  /** Path of the same page in the other language, if there is one. */
  translation?: string;
}

export const PAGES: readonly Page[] = [
  {
    source: 'web/docs/guide.ru.md', path: 'docs/', lang: 'ru', nav: 'Знакомство', translation: 'en/docs/',
    description: 'Знакомство с РАПИРОЙ — советским учебным языком программирования: примеры, которые можно сразу запустить.',
  },
  {
    source: 'web/docs/cli.ru.md', path: 'docs/cli/', lang: 'ru', nav: 'Командная строка', translation: 'en/docs/cli/',
    description: 'Как запускать программы на РАПИРЕ на своём компьютере через npx или bunx.',
  },
  {
    source: 'SPEC.ru.md', path: 'docs/spec/', lang: 'ru', nav: 'Справочник', translation: 'en/docs/spec/',
    description: 'Справочник по РАПИРЕ: лексика, операции, предписания и встроенные процедуры.',
  },
  {
    source: 'web/docs/guide.en.md', path: 'en/docs/', lang: 'en', nav: 'Getting started', translation: 'docs/',
    description: 'Getting started with Rapira, the Soviet teaching language with Russian keywords, using examples you can run.',
  },
  {
    source: 'web/docs/cli.en.md', path: 'en/docs/cli/', lang: 'en', nav: 'Command line', translation: 'docs/cli/',
    description: 'How to run Rapira programs on your computer with npx or bunx.',
  },
  {
    source: 'SPEC.md', path: 'en/docs/spec/', lang: 'en', nav: 'Reference', translation: 'docs/spec/',
    description: 'Rapira language reference: lexical structure, operators, statements and built-ins.',
  },
  {
    source: 'RAPIRA.md', path: 'docs/1985/', lang: 'ru', nav: 'Описание 1985 года',
    description: 'Описание языка программирования РАПИРА, документ Фг.00031-01 35 01, 1985 год.',
  },
];

const TEXT = {
  ru: {
    playground: 'Редактор', contents: 'На этой странице', input: 'ввод', output: 'вывод',
    open: '▶ Открыть в редакторе', theme: 'Сменить тему', drawing: 'Рисунок программы',
    other: 'English', docs: 'Документация',
  },
  en: {
    playground: 'Playground', contents: 'On this page', input: 'input', output: 'output',
    open: '▶ Open in the playground', theme: 'Switch theme', drawing: 'Drawing made by the program',
    other: 'Русский', docs: 'Documentation',
  },
} as const;

const escapeHtml = (s: string): string => Bun.escapeHTML(s);

const unescapeHtml = (s: string): string =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&');

/** Heading text to anchor. Unlike Bun's own ids, this keeps Cyrillic letters. */
export function slug(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s+/g, '-');
}

function highlight(code: string): string {
  let html = '';
  highlightCode(
    code,
    rapiraLanguage.parser.parse(code),
    classHighlighter,
    (text, classes) => { html += classes ? `<span class="${classes}">${escapeHtml(text)}</span>` : escapeHtml(text); },
    () => { html += '\n'; },
  );
  return html;
}

async function renderExample(code: string, input: string, page: Page, root: string): Promise<string> {
  const t = TEXT[page.lang];
  // The playground's own host, so a page shows what the reader will see there.
  let out = '';
  const gfx: GfxEvent[] = [];
  const host = new PlaygroundHost(inputLines(input), (p) => { out += p.output; gfx.push(...p.gfx); }, undefined, page.lang);
  runWith(code, host);
  host.flush();

  const parts = [`<pre class="code"><code>${highlight(code.trimEnd())}</code></pre>`];
  if (input) parts.push(`<div class="label">${t.input}</div><pre>${escapeHtml(input.trimEnd())}</pre>`);
  if (out.trim()) parts.push(`<div class="label">${t.output}</div><pre>${escapeHtml(out.trimEnd())}</pre>`);
  if (gfx.length > 0) {
    const svg = eventsToSvg(gfx).replace(/^<\?xml[^>]*\?>\s*/, '');
    parts.push(`<div class="drawing" role="img" aria-label="${t.drawing}">${svg}</div>`);
  }
  const hash = await encodeShare({ program: code, input });
  parts.push(`<a class="open" href="${root}${PLAYGROUND_PATH[page.lang]}${hash}">${t.open}</a>`);
  return `<div class="example">${parts.join('')}</div>`;
}

export async function renderPage(page: Page): Promise<string> {
  const t = TEXT[page.lang];
  const root = '../'.repeat(page.path.split('/').length - 1);
  const markdown = readFileSync(page.source, 'utf8');

  let input = '';
  const examples: Promise<string>[] = [];
  const contents: string[] = [];
  const used = new Map<string, number>();

  const template = Bun.markdown.html(markdown)
    .replace(/<pre><code(?: class="language-([^"]*)")?>([\s\S]*?)<\/code><\/pre>/g, (whole, language: string | undefined, html: string) => {
      const code = unescapeHtml(html);
      if (language === 'rapira') return `<pre class="code"><code>${highlight(code.trimEnd())}</code></pre>`;
      if (language === 'rapira-input') { input = code; return ''; }
      if (language !== 'rapira-run') return whole;
      examples.push(renderExample(code, input, page, root));
      input = '';
      return `<!--example ${examples.length - 1}-->`;
    })
    .replace(/<h([1-6])>([\s\S]*?)<\/h\1>/g, (_, level: string, html: string) => {
      const base = slug(unescapeHtml(html.replace(/<[^>]+>/g, '')));
      const count = used.get(base) ?? 0;
      used.set(base, count + 1);
      const id = count === 0 ? base : `${base}-${count}`;
      if (level === '2') contents.push(`<li><a href="#${id}">${html}</a></li>`);
      return `<h${level} id="${id}">${html}</h${level}>`;
    })
    .replace(/<table>[\s\S]*?<\/table>/g, (table) => `<div class="table">${table}</div>`)
    .replace(/href="(\.[^"#]*\.md)(#[^"]*)?"/g, (_, link: string, hash = '') => {
      const source = posix.join(posix.dirname(page.source), link);
      const target = PAGES.find((p) => p.source === source);
      if (!target) throw new Error(`${page.source}: no page for the link ${link}`);
      return `href="${root}${target.path}${hash}"`;
    });

  const rendered = await Promise.all(examples);
  const body = template.replace(/<!--example (\d+)-->/g, (_, n: string) => rendered[Number(n)]!);

  const title = markdown.match(/^# (.+)$/m)?.[1] ?? page.nav;
  const nav = PAGES
    // The 1985 document exists only in Russian, so both languages list it.
    .filter((p) => p.lang === page.lang || !p.translation)
    .map((p) => {
      const label = p.lang === page.lang ? p.nav : 'The 1985 description (Russian)';
      return `<li><a href="${root}${p.path}"${p === page ? ' aria-current="page"' : ''}>${label}</a></li>`;
    }).join('');
  const otherLang: Lang = page.lang === 'ru' ? 'en' : 'ru';
  const otherPath = page.translation ?? (page.lang === 'ru' ? 'en/docs/' : 'docs/');
  const alternates = page.translation
    ? `<link rel="alternate" hreflang="${page.lang}" href="${SITE}/${page.path}" />
    <link rel="alternate" hreflang="${otherLang}" href="${SITE}/${page.translation}" />`
    : '';

  return `<!doctype html>
<html lang="${page.lang}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeHtml(page.description)}" />
    ${alternates}
    <link rel="stylesheet" href="${root}docs.css" />
    <script>
      try { document.documentElement.dataset.theme = localStorage.getItem('rapira-theme') === 'dark' ? 'dark' : 'light'; } catch {}
    </script>
  </head>
  <body>
    <header class="site-header">
      <a class="brand" href="${root}${PLAYGROUND_PATH[page.lang]}">РАПИРА</a>
      <nav aria-label="${t.docs}"><a href="${root}${PLAYGROUND_PATH[page.lang]}">${t.playground}</a><a href="${root}${otherPath}" lang="${otherLang}" hreflang="${otherLang}">${t.other}</a><a href="https://github.com/begoon/rapira">GitHub</a></nav>
      <button id="theme-button" type="button" aria-label="${t.theme}" title="${t.theme}">◐</button>
    </header>
    <div class="columns">
      <aside>
        <ul class="pages">${nav}</ul>
        <details open><summary>${t.contents}</summary><ul>${contents.join('')}</ul></details>
      </aside>
      <main>
${body}
      </main>
    </div>
    <script>
      document.getElementById('theme-button').addEventListener('click', () => {
        const root = document.documentElement;
        root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
        try { localStorage.setItem('rapira-theme', root.dataset.theme); } catch {}
      });
      // On a narrow screen the contents would push the text off the first view.
      if (matchMedia('(max-width: 860px)').matches) document.querySelector('aside details').open = false;
    </script>
  </body>
</html>
`;
}

export async function buildDocs(outdir: string): Promise<void> {
  for (const page of PAGES) {
    const file = join(outdir, page.path, 'index.html');
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, await renderPage(page));
  }
}
