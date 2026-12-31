/** Turns the bundled playground page into its two addresses, `/` and `/en/`. */

import { STRINGS, type Lang } from '../web/lib/strings.ts';

export const SITE = 'https://rapira-lang.org';

/** The playground's directory, relative to the site root. */
export const PLAYGROUND_PATH: Record<Lang, string> = { ru: '', en: 'en/' };

/** `html` is the page as bundled for the site root. */
export function playgroundPage(html: string, lang: Lang): string {
  const { title, description } = STRINGS[lang];
  const head = [
    `<title>${Bun.escapeHTML(title)}</title>`,
    `<meta name="description" content="${Bun.escapeHTML(description)}" />`,
    ...(['ru', 'en'] as const).map((l) => `<link rel="alternate" hreflang="${l}" href="${SITE}/${PLAYGROUND_PATH[l]}" />`),
  ].join('\n    ');
  const page = html
    .replace(/<html lang="[^"]*"/, () => `<html lang="${lang}"`)
    .replace(/<title>[^<]*<\/title>/, () => head);
  return lang === 'ru' ? page : page.replace(/(\b(?:src|href)=")\.\//g, '$1../');
}

/** Example titles in English. The Russian ones come from the programs' own comments. */
export const EXAMPLE_TITLES_EN: Record<string, string> = {
  '01_hello': 'Hello, world',
  '02_factorial': 'Factorial',
  '03_swap': 'Swapping two values with in-out parameters',
  '04_sets': 'Sets: merging equal elements, set operations',
  '05_for_in_text': 'Looping over the letters of a text',
  '06_case': 'Both forms of ВЫБОР (choice)',
  '07_tuple_ops': 'Tuples: joining, length, index, slice',
  '08_records': 'Records: creating, reading and changing fields',
  '10_turtle_square': 'Turtle graphics: a square',
  '11_turtle_house': 'A house made of a rectangle and two lines',
  '12_lucky_tickets': 'Lucky tickets, from the 1985 description',
  '13_power': 'Raising to a power, from the 1985 description',
  '14_table_search': 'Table search, from the 1985 description',
  '15_melody': 'A folk song: pitch and length of each note',
  '16_chart': 'A bar chart with labels: text on a drawing',
  '17_snowman': 'A snowman made of circles and arcs',
  '18_pie_chart': 'A pie chart: how a day is spent',
  '19_times_table': 'Times table: columns lined up by width',
  '20_primes': 'Prime numbers up to 100: the sieve of Eratosthenes',
  '21_sort': 'Bubble sort',
  '22_hanoi': 'Tower of Hanoi: a procedure that calls itself',
  '23_palindrome': 'Palindromes: the same in both directions',
  '24_tree': 'A tree of turtle lines, drawn by recursion',
  '25_sine': 'The graph of the sine',
  '26_letter_count': 'Counting letters: a table of records',
  '27_trace': 'Tracing calls and values: how recursion works',
};
