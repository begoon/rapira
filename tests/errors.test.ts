/** Every error a program can provoke has a message in both languages and a source position. */

import { describe, test, expect } from 'bun:test';
import { run, runWith } from '../src/interpreter.ts';
import { readFileSync } from 'node:fs';
import { RapiraError, isStackOverflow } from '../src/errors.ts';
import { PlaygroundHost } from '../web/lib/playground-host.ts';
import { parseSource } from '../src/parser.ts';

function errorOf(src: string): RapiraError {
  try {
    run(src);
  } catch (e) {
    if (e instanceof RapiraError) return e;
    throw e;
  }
  throw new Error(`no error from: ${src}`);
}

/** [program, line:col, message fragment] */
const CASES: [string, string, string][] = [
  // lexer
  ['? 1;\n? %;', '2:3', 'Недопустимый символ «%»'],
  ['? 😀;', '1:3', '«😀»'],
  ['? "abc', '1:3', 'не закрыт кавычкой'],
  ['? "abc\n";', '1:3', 'не закрыт кавычкой'],
  ['(* abc', '1:1', 'Комментарий'],
  ['? 1Е;', '1:3', 'дробное число'],
  // parser
  ['? (1;', '1:5', 'Ожидалось «)», получено «;»'],
  ['ЕСЛИ 1=1\nТО ? 1;', '2:8', 'ВСЕ для ЕСЛИ из строки 1, получено конец программы'],
  ['ПРОЦ П; ? 1;', '1:13', 'КНЦ для ПРОЦ П из строки 1'],
  ['ПОВТОР 1 РАЗ :: ? 1 ? 2 ВСЕ;', '1:21', '«;» между предписаниями'],
  ['? 1,;', '1:5', 'Ожидалось выражение'],
  ['П;', '1:1', 'нужны скобки: П()'],
  ['1 + 2;', '1:3', 'не предписание'],
  ['1 -> 2;', '1:6', 'Присвоить можно только'],
  ['? .нечто;', '1:3', '.нечто'],
  // conditions and operators
  ['ЕСЛИ 1 ТО ? 1 ВСЕ;', '1:6', 'Условие'],
  ['? 1=1 И 5;', '1:9', 'Условие'],
  ['ПОКА "а" :: ? 1 ВСЕ;', '1:6', 'Условие'],
  ['? "а" < "б";', '1:7', 'только для чисел'],
  ['? 1 ИЗ 2;', '1:5', 'ИЗ ожидает'],
  ['? #5;', '1:3', '# ожидает'],
  ['? 1 + "а";', '1:5', '+ не определён'],
  ['? 1 / "а";', '1:5', 'требует чисел'],
  // indexing, slices, fields
  ['<1,2> -> Т;\n? Т[5];', '2:3', 'Индекс 5 вне диапазона 1..2'],
  ['<1,2> -> Т;\n9 -> Т[5];', '2:6', 'Индекс 5 вне диапазона 1..2'],
  ['5 -> Т; ? Т[1:2];', '1:11', 'Вырезка'],
  ['5 -> Т; <1> -> Т[1:2];', '1:16', 'срезу'],
  ['5 -> Т; 1 -> Т.А;', '1:14', 'полю'],
  ['5 -> Т; 1 -> Т.А.Б;', '1:14', '.А требует запись'],
  ['5 -> Т; ? @(Т + 1);', '1:15', '@ ожидает открытый файл (получено: целое)'],
  ['? @Ф;', '1:3', '@: файл «Ф» не открыт'],
  ['ДЛЯ И ОТ "а" ДО 3 :: ? И ВСЕ;', '1:1', 'ожидает числа'],
  ['ДЛЯ И ОТ 1 ДО 3 ШАГ 0.0 :: ? И ВСЕ;', '1:1', 'ШАГ не может быть 0'],
  // calls
  ['? НЕТ_ТАКОЙ(1);', '1:3', '«НЕТ_ТАКОЙ» не определено'],
  ['5 -> Х; Х();', '1:9', 'не процедура и не функция'],
  ['? 1;\n? АЛФ("а");', '2:3', 'АЛФ ожидает целое'],
  ['? АЛФ(-1);', '1:3', 'нет литеры с кодом -1'],
  ['? SQRT(-1);', '1:3', 'SQRT не определён для -1'],
  ['? LN(0);', '1:3', 'LN не определён для 0'],
  ['ЦВЕТ(16);', '1:1', '0..15'],
  ['ФТЕКСТ(10**15, "а") -> Т;', '1:1', 'ФТЕКСТ'],
  ['ПРОЦ П(А=>); 1 -> А КНЦ;\nП(1+1);', '2:4', 'Выходному'],
  ['ФУНК Ф(Н);\nРЕЗ: Ф(Н+1) КНЦ;\n? Ф(1);', '2:6', 'Слишком глубокая рекурсия'],
  // output format and files
  ['? 1.5:5:500;', '1:3', 'ширина или точность'],
  ['? 1;\nВВОД ИЗ ФАЙЛА Ф: А;', '2:1', 'ВВОД ИЗ ФАЙЛА: файл «Ф» не открыт'],
  ['? КФ("Ф");', '1:3', 'КФ: файл «Ф» не открыт'],
  ['? 1;\nСТЕРЕТЬ "а";', '2:1', 'СТЕРЕТЬ: «а»: нет такого файла'],
  ['ОТКРЫТЬ "а" КАК Ф;\nСТЕРЕТЬ "а";', '2:1', 'СТЕРЕТЬ: «а»: файл открыт'],
  ['СТЕРЕТЬ 5;', '1:1', 'СТЕРЕТЬ ожидает текстовый путь (получено: целое)'],
  ['? 1;\nКАТАЛОГ ФАЙЛОВ;', '2:1', 'КАТАЛОГ ФАЙЛОВ есть в описании 1985 года, но здесь не поддерживается'],
  ['ЗАПЕРЕТЬ "а"', '1:1', 'ЗАПЕРЕТЬ есть в описании'],
  ['? РУЧКА(1);', '1:3', 'РУЧКА есть в описании'],
  ['КЛАВ;', '1:1', 'для вызова процедуры нужны скобки: КЛАВ()'],
  ['? 1; ВВОД ИЗ ДЗУ: А;', '1:6', 'ВВОД ИЗ ДЗУ есть в описании'],
  ['ПОЗИЦИЯ 5 = 1;', '1:9', 'имя файла должно быть текстом'],
  ['? КФ(5);', '1:3', 'имя файла должно быть текстом'],
  ['СТЕРЕТЬ;', '1:8', 'Ожидалось выражение'],
];

/** Russian prose left in an English message. Keywords and names are upper-case
 *  in these programs; `.пусто` and what a message quotes are the program's own. */
function untranslated(message: string): string {
  return (message.replace(/“[^”]*”|\.пусто/g, '').match(/[а-яё]+/g) ?? []).join(' ');
}

describe('errors', () => {
  for (const [src, at, fragment] of CASES) {
    test(src.replaceAll('\n', '⏎'), () => {
      const e = errorOf(src);
      expect(e.message).toContain(fragment);
      expect(`${e.pos?.line}:${e.pos?.col}`).toBe(at);
      expect(e.message).not.toMatch(/\b(got|at|expected|unexpected)\b/i);
      expect(untranslated(e.text.en)).toBe('');
    });
  }
});

describe('English messages', () => {
  test('read as sentences', () => {
    const en = (src: string): string => errorOf(src).text.en;
    expect(en('? 1 / 0;')).toBe('Division by 0');
    expect(en('? (1;')).toBe('Expected “)”, got “;”');
    expect(en('ПРОЦ П; ? 1;')).toBe('Expected КНЦ for the ПРОЦ П on line 1, got the end of the program');
    expect(en('? #5;')).toBe('# expects a text, tuple or set (got: integer)');
    expect(en('? АБС(1, 2);')).toBe('АБС expects 1 argument, got 2');
    expect(en('? КФ("Ф");')).toBe('КФ: the file “Ф” is not open');
  });

  test('no pair in the catalog has Russian in place of English', () => {
    // `say('…', '…')` with constant texts; the ones with parameters are covered above.
    const pairs = [...readFileSync('src/messages.ts', 'utf8')
      .matchAll(/say\(\s*(['`])((?:(?!\1).)*)\1,\s*(['"`])((?:(?!\3).)*)\3,?\s*\)/g)];
    expect(pairs.length).toBeGreaterThan(90);
    for (const [, , ru, , en] of pairs) {
      expect(untranslated(en!), en).toBe('');
      expect(en, ru).not.toBe(ru!);
    }
  });

  test('the playground debugger answers in the page language', () => {
    const output = (lang: 'ru' | 'en'): string => {
      let out = '';
      const host = new PlaygroundHost([], (p) => { out += p.output; }, { commands: ['? 1/0;', 'ПУСК'], seed: 1 }, lang);
      runWith('СТОП;', host);
      host.flush();
      return out;
    };
    expect(output('ru')).toBe('отладка: Деление на 0\n');
    expect(output('en')).toBe('debug: Division by 0\n');
  });
});

test('stack overflow is recognised in every engine', () => {
  expect(isStackOverflow(new RangeError('Maximum call stack size exceeded'))).toBe(true); // V8
  expect(isStackOverflow(new Error('too much recursion'))).toBe(true);                    // Firefox
  expect(isStackOverflow(new RangeError('Invalid string length'))).toBe(false);
});

describe('every syntax error at once', () => {
  const places = (src: string): string[] =>
    parseSource(src).errors.map((e) => `${e.pos!.line}:${e.pos!.col}`);

  test('separate mistakes are all reported, in order', () => {
    expect(places('5 + -> А;\n? (1;\n? "конец;\nПРИВЕТ;\n? 1 +;')).toEqual(['1:5', '2:5', '3:3', '4:1', '5:6']);
  });

  test('mistakes inside a block do not break the block', () => {
    expect(places('ПРОЦ А;\n  5 + -> Б;\n  ЕСЛИ 1 = 1 ТО ? 2 +; ВСЕ;\nКНЦ;\n? );')).toEqual(['2:7', '3:22', '5:3']);
  });

  // One mistake, one error: nothing that merely follows from it.
  test.each([
    ['ЕСЛИ 1 = 1\n  ? 1;\nИНАЧЕ\n  ? 2;\nВСЕ;', '2:3'],
    ['ПРОЦ А(Б;\n  ИМЕНА: В;\n  ? 1;\nКНЦ;', '1:9'],
    ['ФУНК А А(Б);\n  ИМЕНА: В;\n  РЕЗ: 1\nКНЦ;', '1:8'],
    ['ПРОЦ А\n  ? 1;\nКНЦ;', '2:3'],
    ['ДЛЯ И ОТ ДО 3 ::\n  ? И;\nВСЕ;', '1:13'],
    ['ПОКА 1 = :: ? 1; ВСЕ;', '1:10'],
    ['ВЫБОР 5 +  ИЗ\n  1: ? 1 !\n  2: ? 2\nВСЕ;', '2:3'],
    ['ПРОЦ А;\n  ЕСЛИ 1 = 1 ТО\n    ? 1;\nКНЦ;\n? 2;', '4:1'],
    ['ВСЕ;\n? 1;', '1:1'],
    ['? "а;\n5 -> Б;', '1:3'],
    ['ПРОЦ А;\n  ЕСЛИ 1 = 1 ТО ? "а; ВСЕ;\nКНЦ;\n? 2;', '2:19'],
    ['? 1Е;\n? 2;', '1:3'],
    ['5 % -> А;\n? А;', '1:3'],
  ])('%j has one', (src, place) => {
    expect(places(src)).toEqual([place]);
  });

  test('parse still throws the first', () => {
    expect(() => run('? 1 +;\n? );')).toThrow('Ожидалось выражение, получено «;»');
  });
});

