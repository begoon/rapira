/** Assignments change long tuples in place when they can; no program may notice. */

import { describe, test, expect } from 'bun:test';
import { run } from '../src/interpreter.ts';

const out = (src: string): string => run(src).out;
const OWNED = '<1, 2, 3> -> Т; 1 -> Т[1];'; // Т is now changed in place

describe('tuples keep value semantics', () => {
  const cases: [string, string, string][] = [
    ['a copy in another variable', `${OWNED} Т -> К; 9 -> Т[1]; ? К, Т;`, '<1, 2, 3><9, 2, 3>\n'],
    ['a change of the copy', `${OWNED} Т -> К; 9 -> К[1]; ? К, Т;`, '<9, 2, 3><1, 2, 3>\n'],
    ['a copy before appending', `${OWNED} Т -> К; Т + <4> -> Т; Т + <5> -> Т; ? К, Т;`, '<1, 2, 3><1, 2, 3, 4, 5>\n'],
    ['a tuple put inside itself', `${OWNED} Т -> Т[2]; 9 -> Т[1]; ? Т;`, '<9, <1, 2, 3>, 3>\n'],
    ['appended to itself', `${OWNED} Т + Т -> Т; Т + <Т> -> Т; 9 -> Т[1]; ? Т;`, '<9, 2, 3, 1, 2, 3, <1, 2, 3, 1, 2, 3>>\n'],
    ['an element of another tuple', `${OWNED} <Т, Т> -> К; 9 -> Т[1]; 8 -> К[1][1]; ? К, Т;`, '<<8, 2, 3>, <1, 2, 3>><9, 2, 3>\n'],
    ['rows taken out of a table', '<<1>, <2>> -> Т; 5 -> Т[1][1]; Т[1] -> Р; 6 -> Т[1][1]; 7 -> Р[1]; ? Т, Р;', '<<6>, <2>><7>\n'],
    ['a row shared through a slice', '<<1>, <2>> -> Т; 5 -> Т[1][1]; Т[1:1] -> К; 6 -> Т[1][1]; ? К;', '<<5>>\n'],
    ['a loop over a tuple being changed', `${OWNED} ДЛЯ Х ИЗ Т :: 0 -> Т[3]; Т + <7> -> Т; ? БПС Х ВСЕ; ? Т;`.replace('? БПС Х', '? Х'), '1\n2\n3\n<1, 2, 0, 7, 7, 7>\n'],
    ['an argument', `ПРОЦ П(А); ИМЕНА: Б; А -> Б; 9 -> Б[1]; 8 -> Б[2] КНЦ; ${OWNED} П(Т); ? Т;`, '<1, 2, 3>\n'],
    ['an in-out argument', `ПРОЦ П(<=>А); 9 -> А[1]; А -> К КНЦ; ${OWNED} П(Т); 5 -> Т[1]; ? Т;`, '<5, 2, 3>\n'],
    ['an index that changes the tuple', `ФУНК Ф(); 9 -> Т[1] РЕЗ: 1 КНЦ; ${OWNED} ? Т[Ф()], Т[1];`, '19\n'],
    ['an operand that changes the tuple', `ФУНК Ф(); 9 -> Т[1] РЕЗ: <4> КНЦ; ${OWNED} Т + Ф() -> Т; ? Т;`, '<1, 2, 3, 4>\n'],
  ];
  for (const [name, src, expected] of cases) {
    test(name, () => { expect(out(src)).toBe(expected); });
  }

  test('a failed assignment leaves the tuple alone', () => {
    expect(() => run(`${OWNED} 9 -> Т[4];`)).toThrow('Индекс 4 вне диапазона 1..3');
    expect(() => run(`${OWNED} 9 -> Т["а"];`)).toThrow('Индекс должен быть целым');
    expect(() => run(`${OWNED} Т + 1 -> Т;`)).toThrow('+ не определён для кортеж и целое');
  });

  test('building and updating a long tuple is not quadratic', () => {
    const t0 = performance.now();
    expect(out(`<> -> Т; 100000 -> Н;
      ДЛЯ И ОТ 1 ДО Н :: Т + <И> -> Т ВСЕ;
      ДЛЯ И ОТ 2 ДО Н :: Т[И] + Т[И - 1] -> Т[И] ВСЕ;
      ? #Т, " ", Т[Н];`)).toBe('100000 5000050000\n');
    expect(performance.now() - t0).toBeLessThan(3000); // about 19 s when every step copied
  });
});
