/** Every error a program can provoke has a Russian message and a source position. */

import { describe, test, expect } from 'bun:test';
import { run } from '../src/interpreter.ts';
import { RapiraError, isStackOverflow } from '../src/errors.ts';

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
  ['? 1;\n? @;', '2:3', 'Недопустимый символ «@»'],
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
  ['? ;', '1:3', 'Ожидалось выражение'],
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
];

describe('errors', () => {
  for (const [src, at, fragment] of CASES) {
    test(src.replaceAll('\n', '⏎'), () => {
      const e = errorOf(src);
      expect(e.message).toContain(fragment);
      expect(`${e.pos?.line}:${e.pos?.col}`).toBe(at);
      expect(e.message).not.toMatch(/\b(got|at|expected|unexpected)\b/i);
    });
  }
});

test('stack overflow is recognised in every engine', () => {
  expect(isStackOverflow(new RangeError('Maximum call stack size exceeded'))).toBe(true); // V8
  expect(isStackOverflow(new Error('too much recursion'))).toBe(true);                    // Firefox
  expect(isStackOverflow(new RangeError('Invalid string length'))).toBe(false);
});
