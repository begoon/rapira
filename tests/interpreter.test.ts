import { describe, test, expect } from 'bun:test';
import { run } from '../src/interpreter.ts';

describe('interpreter (Agat)', () => {
  test('hello world via ?', () => {
    expect(run('? "ПРИВЕТ, МИР!";').out).toBe('ПРИВЕТ, МИР!\n');
  });

  test('hello world via ВЫВОД', () => {
    expect(run('ВЫВОД: "Здравствуй, мир!";').out).toBe('Здравствуй, мир!\n');
  });

  test('arithmetic precedence', () => {
    expect(run('? 1 + 2 * 3;').out).toBe('7\n');
    expect(run('? 2 ** 3 ** 2;').out).toBe('512\n');  // right-associative: 2 ** 9
    expect(run('? 10 // 3;').out).toBe('3\n');
    expect(run('? 1 + 2 * 3 - 4;').out).toBe('3\n');
  });

  test('assignment both directions', () => {
    expect(run('5 -> Х; ? Х;').out).toBe('5\n');
    expect(run('Х := 5; ? Х;').out).toBe('5\n');
  });

  test('if / else', () => {
    expect(run(`
      5 -> Х;
      ЕСЛИ Х > 0 ТО ? "ПОЛОЖ" ИНАЧЕ ? "НЕ_ПОЛОЖ" ВСЕ;
    `).out).toBe('ПОЛОЖ\n');
    expect(run(`
      -3 -> Х;
      ЕСЛИ Х > 0 ТО ? "ПОЛОЖ" ИНАЧЕ ? "НЕ_ПОЛОЖ" ВСЕ;
    `).out).toBe('НЕ_ПОЛОЖ\n');
  });

  test('ВЫБОР with discriminant', () => {
    const out = run(`
      2 -> К;
      ВЫБОР К ИЗ
          1, 2 : ? "мало"
        ! 3    : ? "три"
          ИНАЧЕ ? "много"
      ВСЕ;
    `).out;
    expect(out).toBe('мало\n');
  });

  test('ВЫБОР without discriminant (condition list)', () => {
    const out = run(`
      0 -> Х;
      ВЫБОР ИЗ
          Х > 0 : ? "ПОЛОЖ"
        ! Х < 0 : ? "ОТРИЦ"
          ИНАЧЕ   ? "НУЛЬ"
      ВСЕ;
    `).out;
    expect(out).toBe('НУЛЬ\n');
  });

  test('ДЛЯ-ОТ-ДО', () => {
    const out = run(`
      ДЛЯ И ОТ 1 ДО 5 ::
         ? И
      ВСЕ;
    `).out;
    expect(out).toBe('1\n2\n3\n4\n5\n');
  });

  test('ДЛЯ-ИЗ over text', () => {
    const out = run(`
      ДЛЯ С ИЗ "АБВ" ::
         ? С
      ВСЕ;
    `).out;
    expect(out).toBe('А\nБ\nВ\n');
  });

  test('ПОКА', () => {
    const out = run(`
      1 -> Х;
      ПОКА Х <= 3 ::
         ? Х;
         Х + 1 -> Х
      ВСЕ;
    `).out;
    expect(out).toBe('1\n2\n3\n');
  });

  test('ПОВТОР', () => {
    expect(run('ПОВТОР 3 РАЗА :: ? "А" ВСЕ;').out).toBe('А\nА\nА\n');
  });

  test('factorial via function', () => {
    const out = run(`
      ФУНК ФАКТ (Н) ;
         ИМЕНА: Р ;
         1 -> Р ;
         ДЛЯ И ОТ 1 ДО Н ::
            Р * И -> Р
         ВСЕ
      РЕЗ: Р
      КНЦ ;
      ? ФАКТ(5);
      ? ФАКТ(0);
    `).out;
    expect(out).toBe('120\n1\n');
  });

  test('swap via inout procedure', () => {
    const out = run(`
      ПРОЦ ПОМЕНЯТЬ ( <=> А, <=> Б );
         ИМЕНА: Т;
         А -> Т;
         Б -> А;
         Т -> Б
      КНЦ;

      1 -> Х; 2 -> Y;
      ПОМЕНЯТЬ(Х, Y);
      ? Х, " ", Y;
    `).out;
    expect(out).toBe('2 1\n');
  });

  test('output parameter receives result', () => {
    const out = run(`
      ПРОЦ ПЛЮС_ОДИН (Х, <=> Р);
         Х + 1 -> Р
      КНЦ;
      0 -> Y;
      ПЛЮС_ОДИН(41, Y);
      ? Y;
    `).out;
    expect(out).toBe('42\n');
  });

  test('tuple operations: +, #, [i], [a:b]', () => {
    const out = run(`
      <1, 2> + <3, 4> -> Т;
      ? Т;
      ? #Т;
      ? Т[2];
      ? Т[2:3];
    `).out;
    expect(out).toBe('<1, 2, 3, 4>\n4\n2\n<2, 3>\n');
  });

  test('set ops: union, intersect, diff; auto-dedup', () => {
    const out = run(`
      <* 1, 1, 2 *> -> А;     ? А;
      <* 2, 3 *> -> Б;
      ? А + Б;
      ? А * Б;
      ? А - Б;
    `).out;
    expect(out).toBe('<*1, 2*>\n<*1, 2, 3*>\n<*2*>\n<*1*>\n');
  });

  test('membership: ИЗ on tuple / set / text', () => {
    const out = run(`
      ? 2 ИЗ <1, 2, 3>;
      ? 5 ИЗ <1, 2, 3>;
      ? "А" ИЗ "АБВ";
      ? "Г" ИЗ "АБВ";
      ? 2 ИЗ <* 1, 2 *>;
    `).out;
    expect(out).toBe('да\nнет\nда\nнет\nда\n');
  });

  test('ВИДА — kind check', () => {
    const out = run(`
      ? 1 ВИДА 0;
      ? 1.5 ВИДА 0;
      ? "Х" ВИДА "";
      ? <1, 2> ВИДА <>;
    `).out;
    expect(out).toBe('да\nнет\nда\nда\n');
  });

  test('logical И ИЛИ НЕ with short-circuit', () => {
    // да/нет aren't reserved literals in Agat — values come from comparisons.
    const out = run(`
      ? (1 = 1) И (2 = 2);
      ? (1 = 2) ИЛИ (2 = 2);
      ? НЕ (1 = 1);
      ? НЕ (1 = 2);
    `).out;
    expect(out).toBe('да\nда\nнет\nда\n');
  });

  test('built-in АБС, ЦЕЛЧ, SQRT', () => {
    const out = run(`
      ? АБС(-7);
      ? ЦЕЛЧ(3.7);
      ? SQRT(9);
    `).out;
    // SQRT(9) → 3 — real may render as "3.0"
    expect(out.split('\n').slice(0, 2)).toEqual(['7', '3']);
    expect(out.split('\n')[2]).toMatch(/^3(\.0+)?$/);
  });

  test('КОНТРОЛЬ passes when true, halts when false', () => {
    expect(run('КОНТРОЛЬ 1 = 1; ? "ОК";').out).toBe('ОК\n');
    expect(() => run('КОНТРОЛЬ 1 = 2;')).toThrow(/КОНТРОЛЬ/);
  });

  test('indexed assignment into tuple', () => {
    const out = run(`
      <1, 2, 3> -> Т;
      99 -> Т[2];
      ? Т;
    `).out;
    expect(out).toBe('<1, 99, 3>\n');
  });

  test('slice assignment into text', () => {
    const out = run(`
      "ABCDE" -> Т;
      "xyz" -> Т[2:4];
      ? Т;
    `).out;
    // positions 2..4 (B,C,D) replaced with xyz; original E at 5 stays
    expect(out).toBe('AxyzE\n');
  });

  test('input — ВВОД ДАННЫХ', () => {
    const out = run(`
      ВВОД ДАННЫХ : Х, Y;
      ? Х + Y;
    `, ['10 32']).out;
    expect(out).toBe('42\n');
  });

  test('БПС suppresses newline', () => {
    expect(run('ВЫВОД БПС : "А", "Б";').out).toBe('АБ');
  });

  test('records: construct, read field, equality', () => {
    const out = run(`
      <¤ ФАМ: "Петров", ИМЯ: "Иван" ¤> -> АНКЕТА;
      ? АНКЕТА.ФАМ, " ", АНКЕТА.ИМЯ;
      ? АНКЕТА = <¤ ФАМ: "Петров", ИМЯ: "Иван" ¤>;
      ? АНКЕТА = <¤ ФАМ: "Иванов", ИМЯ: "Иван" ¤>;
    `).out;
    expect(out).toBe('Петров Иван\nда\nнет\n');
  });

  test('records: field assignment', () => {
    const out = run(`
      <¤ ФАМ: "Петров", ИМЯ: "Иван" ¤> -> АНКЕТА;
      "Сидоров" -> АНКЕТА.ФАМ;
      ? АНКЕТА.ФАМ, " ", АНКЕТА.ИМЯ;
    `).out;
    expect(out).toBe('Сидоров Иван\n');
  });

  test('records: $ alias and ¤ produce same value', () => {
    const out = run(`
      <$ А: 1, Б: 2 $> -> Х;
      <¤ А: 1, Б: 2 ¤> -> Y;
      ? Х = Y;
    `).out;
    expect(out).toBe('да\n');
  });

  test('records: field on missing field returns .пусто', () => {
    const out = run(`
      <¤ А: 1 ¤> -> Р;
      ? Р.А = .пусто;
      ? Р.Б = .пусто;
    `).out;
    expect(out).toBe('нет\nда\n');
  });

  test('records: inout parameter with .field target', () => {
    const out = run(`
      ПРОЦ ПОВЫСИТЬ (<=> Х);
         Х + 1 -> Х
      КНЦ;
      <¤ СЧЁТ: 41 ¤> -> С;
      ПОВЫСИТЬ(С.СЧЁТ);
      ? С.СЧЁТ;
    `).out;
    expect(out).toBe('42\n');
  });

  test('full canonical example: factorials in a loop', () => {
    const src = `
      ФУНК ФАКТ (Н) ;
         ИМЕНА: Р ;
         1 -> Р ;
         ДЛЯ И ОТ 1 ДО Н ::
            Р * И -> Р
         ВСЕ
      РЕЗ: Р
      КНЦ ;

      ДЛЯ Н ОТ 0 ДО 6 ::
         ? "ФАКТ(", Н, ") = ", ФАКТ(Н)
      ВСЕ;
    `;
    expect(run(src).out).toBe(
      'ФАКТ(0) = 1\nФАКТ(1) = 1\nФАКТ(2) = 2\nФАКТ(3) = 6\nФАКТ(4) = 24\nФАКТ(5) = 120\nФАКТ(6) = 720\n',
    );
  });
});

describe('integers', () => {
  test('are exact at any size', () => {
    expect(run('? 100000 * 100000;').out).toBe('10000000000\n');
    expect(run('? 2 ** 100;').out).toBe('1267650600228229401496703205376\n');
    expect(run('? 2939837291020292901 + 1;').out).toBe('2939837291020292902\n');
    expect(run('ВВОД: А; ? А - 1;', ['2939837291020292901']).out).toBe('2939837291020292900\n');
    expect(run('? 2939837291020292901 = 2939837291020292902;').out).toBe('нет\n');
  });

  test('format with width and precision', () => {
    expect(run('? 12345678901234567890:22:1;').out).toBe('12345678901234567890.0\n');
    expect(run('? 7:4;').out).toBe('   7\n');
  });

  test('/ gives an integer when it divides evenly, otherwise a real', () => {
    expect(run('? 6 / 2; ? 5 / 2; ? 6.0 / 2;').out).toBe('3\n2.5\n3.0\n');
    expect(run('? 4/2 ВИДА 0; ? 5/2 ВИДА 0;').out).toBe('да\nнет\n');
  });

  test('// truncates towards zero', () => {
    expect(run('? (-7) // 2;').out).toBe('-3\n');
  });

  test('powers with zero, negative and unit operands', () => {
    expect(run('? 2 ** -1; ? 5 ** 0; ? (-1) ** 3; ? 0 ** 5;').out).toBe('0.5\n1\n-1\n0\n');
  });

  test('division by zero and oversized powers are errors', () => {
    expect(() => run('? 1 / 0;')).toThrow('Деление на 0');
    expect(() => run('? 1.5 / 0.0;')).toThrow('Деление на 0');
    expect(() => run('? 1 // 0;')).toThrow('Деление на 0');
    expect(() => run('? 0 ** -1;')).toThrow('Деление на 0');
    expect(() => run('? 10 ** 1000000000;')).toThrow('Слишком большой');
  });
});

describe('ВЫХОД', () => {
  test('leaves only the enclosing procedure, from inside a loop', () => {
    const r = run(`
      ПРОЦ П;
        ДЛЯ А ОТ 1 ДО 5 :: ? А; ЕСЛИ А = 2 ТО ВЫХОД ВСЕ ВСЕ;
        ? "не печатается"
      КНЦ;
      П(); ? "дальше";
    `);
    expect(r.out).toBe('1\n2\nдальше\n');
  });

  test('still writes back output parameters', () => {
    expect(run('ПРОЦ П(А=>, <=>Б); 1 -> А; Б + 1 -> Б; ВЫХОД; 9 -> А КНЦ; 5 -> У; П(Х, У); ? Х, У;').out).toBe('16\n');
  });

  test('in a function goes straight to РЕЗ', () => {
    expect(run('ФУНК Ф(А); А + 1 -> А; ВЫХОД; 0 -> А РЕЗ: А КНЦ; ? Ф(1);').out).toBe('2\n');
  });

  test('at top level ends the program', () => {
    expect(run('? 1; ВЫХОД; ? 2;').out).toBe('1\n');
  });
});

describe('operators inside brackets', () => {
  test('> is a comparison in parentheses, calls, indices and sets within a tuple', () => {
    expect(run('? <1, (3 > 2)>;').out).toBe('<1, да>\n');
    expect(run('ФУНК Ф(А); РЕЗ: А КНЦ; ? <Ф(1 > 2), 3>;').out).toBe('<нет, 3>\n');
    expect(run('? <<* 2 > 1 *>, <¤ А: 2 > 1 ¤>>;').out).toBe('<<*да*>, <¤ А: да ¤>>\n');
    expect(run('? (<1, <2>>);').out).toBe('<1, <2>>\n');
  });

  test('ИЗ is membership in parentheses within a ВЫБОР discriminant', () => {
    expect(run('ВЫБОР (1 ИЗ <1, 2>) ИЗ 1 = 1 : ? "есть" ИНАЧЕ ? "нет" ВСЕ;').out).toBe('есть\n');
  });
});

describe('end of input', () => {
  test('ВВОД yields .пусто, ВВОД ТЕКСТОВ the empty text', () => {
    expect(run('ВВОД: А, Б; ? А, " ", Б;', ['1']).out).toBe('1 .пусто\n');
    expect(run('ВВОД ТЕКСТОВ: А; ? #А;').out).toBe('0\n');
  });

  test('blank lines before the data are skipped', () => {
    expect(run('ВВОД: А; ? А;', ['', '  ', '7']).out).toBe('7\n');
  });
});

describe('several indices in one pair of brackets', () => {
  const T = '<<1, 2>, <3, 4>> -> Т; ';

  test('assign to an element of a nested tuple', () => {
    expect(run(T + '9 -> Т[1, 2]; Т[2, 1] := 8; ? Т;').out).toBe('<<1, 9>, <8, 4>>\n');
  });

  test('assign through text, slices and fields', () => {
    expect(run('<"кот", "пёс"> -> Т; "и" -> Т[1, 2]; ? Т;').out).toBe('<кит, пёс>\n');
    expect(run('<<1, 2, 3>, <4>> -> Т; <7, 8> -> Т[1, 2:3]; ? Т;').out).toBe('<<1, 7, 8>, <4>>\n');
    expect(run('<<¤ А: <1, 2> ¤>> -> Т; 5 -> Т[1].А[2]; ? Т[1].А;').out).toBe('<1, 5>\n');
  });

  test('indices and slices can be mixed when reading', () => {
    expect(run(T + '? Т[2, 1]; ? Т[2, :1]; ? Т[2:, 1]; ? Т[1:2, 2, 1];').out).toBe('3\n<3>\n<3, 4>\n3\n');
  });

  test('work as input targets and output arguments', () => {
    expect(run(T + 'ВВОД: Т[1, 1]; ? Т;', ['7']).out).toBe('<<7, 2>, <3, 4>>\n');
    expect(run('ПРОЦ УДВ(<=>А); А * 2 -> А КНЦ; ' + T + 'УДВ(Т[2, 2]); ? Т;').out).toBe('<<1, 2>, <3, 8>>\n');
  });
});

describe('index expressions in a target are evaluated once', () => {
  const NEXT = '0 -> Н; ФУНК СЛЕД; Н + 1 -> Н РЕЗ: Н КНЦ; <<1, 1>, <2, 2>, <3, 3>> -> Т; ';

  test('in an assignment', () => {
    expect(run(NEXT + '9 -> Т[СЛЕД(), 2]; ? Т, Н;').out).toBe('<<1, 9>, <2, 2>, <3, 3>>1\n');
  });

  test('for in-out and output parameters, at the call', () => {
    expect(run(NEXT + 'ПРОЦ П(<=>А); А + <0> -> А КНЦ; П(Т[СЛЕД()]); ? Т, Н;').out)
      .toBe('<<1, 1, 0>, <2, 2>, <3, 3>>1\n');
    // The body changes И, but the result still goes to the element named in the call.
    expect(run('<1, 2> -> Т; 1 -> И; ПРОЦ П(А=>); 2 -> И; 9 -> А КНЦ; П(Т[И]); ? Т;').out).toBe('<9, 2>\n');
  });
});

describe('language directives', () => {
  test('РОБИК and РАПИРА are accepted without effect', () => {
    expect(run('РОБИК; ? 1; РАПИРА; ? 2; РОБИК').out).toBe('1\n2\n');
  });

  test('the words are still usable as names', () => {
    expect(run('5 -> РАПИРА; ? РАПИРА; РАПИРА + 1 -> РОБИК; ? РОБИК;').out).toBe('5\n6\n');
  });
});

describe('# binds to its operand (§16)', () => {
  test('after a minus, and before a power', () => {
    expect(run('<1, 2, 3> -> Т; ? -#Т, " ", #Т ** 2, " ", 2 * -#Т + 1, " ", #Т[1:2];').out).toBe('-3 9 -5 2\n');
  });
});

describe('unsupported words of 1985', () => {
  test('can still be names', () => {
    expect(run('ПРОЦ ЗАПУСК; ? "пуск" КНЦ; ЗАПУСК(); 5 -> ДЗУ; ? ДЗУ;').out).toBe('пуск\n5\n');
  });
});
