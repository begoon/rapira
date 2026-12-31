/** Rules and examples of the 1985 programmer's manual (Фг.00031-01 33 01). */
import { describe, test, expect } from 'bun:test';
import { BufferedHost, Interpreter, run } from '../src/interpreter.ts';
import { literal } from '../src/debug.ts';
import { InMemoryFileSystem } from '../src/fs.ts';
import { tokenize } from '../src/lexer.ts';
import { parse } from '../src/parser.ts';

const out = (src: string, input: string[] = []): string => run(src, input).out;

function files(src: string, initial: Record<string, string> = {}): { out: string; files: Record<string, string> } {
  const host = new BufferedHost();
  host.fs = new InMemoryFileSystem(initial);
  new Interpreter(host).run(parse(tokenize(src)));
  host.fs.closeAll();
  return { out: host.out, files: Object.fromEntries(host.fs.snapshot()) };
}

describe('ВВОД ДАННЫХ (5.3.11)', () => {
  test.each([
    [['<1, 2>'], '<1, 2>'],
    [['<1,<"а б", -2.5>,<* 3, 3 *>>'], '<1, <"а б", -2.5>, <*3*>>'],
    [['<>'], '<>'],
    [['<* *>'], '<**>'],
    [['<1, 2', '', ', 3', '>'], '<1, 2, 3>'],
    [['"НУ, ""ПОГОДИ""!"'], '"НУ, ""ПОГОДИ""!"'],
    [['""'], '""'],
    [['- 5'], '-5'],
    [['-12.1213Е45'], '-0.121213Е47'],
    [['<1, АГАТ>'], '<1, "АГАТ">'],
    [['АГАТ'], '"АГАТ"'],
    [['12:30'], '"12:30"'],
    [[], '.пусто'],
  ])('%j is %s', (input, value) => {
    const host = new BufferedHost();
    host.inputLines = [...input];
    let seen = '';
    const debugging = Object.assign(host, {
      debug: (s: import('../src/debug.ts').DebugSession) => { seen = literal(s.names()[0]!.value); return 'run' as const; },
    });
    new Interpreter(debugging).run(parse(tokenize('ВВОД ДАННЫХ: А; СТОП;')));
    expect(seen).toBe(value);
  });

  test('commas, spaces and new lines separate values; the rest of the line is dropped', () => {
    expect(out('ВВОД ДАННЫХ: А, Б, В; ВВОД ДАННЫХ: Г; ? А + Б + В + Г;', ['1, 2', '', '3 100', '4'])).toBe(' 10\n');
  });

  test('what ВЫВОД wrote to a file can be read back', () => {
    const src = 'ОТКРЫТЬ "a" КАК Ф; ВЫВОД В Ф: <1, <2.5, 3>>; ВВОД ИЗ Ф ДАННЫХ: А; ? А = <1, <2.5, 3>>;';
    expect(files(src).out).toBe('да\n');
  });

  test.each([
    [['"АГАТ'], 'не закрыт кавычкой'],
    [['<1 2>'], 'ожидалось «,» или «>», получено «2»'],
    [['<1,,2>'], 'получено «,»'],
    [['<1,>'], 'получено «>»'],
    [['<*1>'], 'ожидалось «,» или «*>», получено «>»'],
    [['<1, 2'], 'закончились'],
    [['<1,'], 'закончились'],
  ])('%j is an error', (input, message) => {
    expect(() => out('ВВОД ДАННЫХ: А;', input)).toThrow(message);
  });

  test('ВВОД without a type reads as before', () => {
    expect(out('ВВОД: А, Б; ? А; ? Б;', ['1, 2'])).toBe('1,\n 2\n');
  });
});

describe('small rules', () => {
  test('an empty list prints an empty line (5.3.9)', () => {
    expect(out('? "а"; ?; ВЫВОД:; ВЫВОД БПС:; ? "б"; ?')).toBe('а\n\n\nб\n\n');
    expect(out('ЕСЛИ 1=1 ТО ВЫВОД:; ВСЕ; ? "а";')).toBe('\nа\n');
  });

  test.each([
    ['1 ДО 2 ШАГ 0.5', ' 1 1.5 2.0'],
    ['0 ДО 0.3 ШАГ 0.1', ' 0 0.1 0.2 0.3'],
    ['0.0 ДО 1 ШАГ 0.1', ' 0.0 0.1 0.2 0.3 0.4 0.5 0.6 0.7 0.8 0.9 1.0'],
    ['1 ДО 0.5 ШАГ -0.25', ' 1 0.75 0.5'],
    ['1 ДО 2.5', ' 1 2'],
    ['0.5 ДО 2', ' 0.5 1.5'],
    ['2.5 ДО 1', ''],
  ])('ДЛЯ Х ОТ %s (5.3.8)', (range, values) => {
    expect(out(`ДЛЯ Х ОТ ${range} :: ВЫВОД БПС: Х ВСЕ;`)).toBe(values);
  });

  test('ПИ has a value, which a program may replace (5.2.1)', () => {
    expect(out('? SIN(ПИ/2); ? ЦЕЛЧ(ПИ * 100000);')).toBe(' 1.0\n 314159\n');
    expect(out('3 -> ПИ; ? ПИ;')).toBe(' 3\n');
  });

  test.each([
    ['0.9227Е126', '0.9227Е126'],
    ['-1Е30', '-0.1Е31'],
    ['1Е21', '0.1Е22'],
    ['1.5Е-7', '0.15Е-06'],
    ['0.00001', '0.1Е-04'],
    ['1Е15', '1000000000000000.0'],
    ['0.0', '0.0'],
  ])('%s prints as %s and reads back (5.3.10)', (source, printed) => {
    expect(out(`? ${source}; ? ${printed} = ${source};`)).toBe(` ${printed}\nда\n`);
  });

  test('a huge number with a precision', () => {
    expect(out('? 1Е30:10:2;')).toBe('    0.1Е31\n');
  });
});

describe('files are values (5.7)', () => {
  const abc = { 'a.txt': 'абвг' };

  test('@ gives the position', () => {
    expect(files('ОТКРЫТЬ "a.txt" КАК Ф; ? @Ф; ПОЗИЦИЯ Ф = @Ф + 2; ? ЧТФ(Ф, 1); ? -@Ф; ? @"Ф";', abc).out).toBe(' 1\nв\n -4\n 4\n');
  });

  test('a copy refers to the same open file', () => {
    expect(files(`
      ОТКРЫТЬ "a.txt" КАК Ф; Ф -> Г; <Ф> -> Т;
      ? ЧТФ(Г, 1), ЧТФ(Ф, 1), ЧТФ(Т[1], 1), @Т[1];
      ? Ф = Г; ? ВИД(Ф); ? Ф;
      ПОЗИЦИЯ Т[1] = 1; ? ЧТФ(Ф, 1);
    `, abc).out).toBe('абв 4\nда\nфайл\n<файл Ф>\nа\n');
    expect(() => files('ОТКРЫТЬ "a.txt" КАК Ф; Ф -> Г; ЗАКРЫТЬ Г; ? КФ(Ф);', abc)).toThrow('файл «Ф» не открыт');
  });

  test('a file can be given to a procedure', () => {
    expect(files('ПРОЦ П(Г); ? ЧТФ(Г, 2); ВВОД ИЗ Г: А; ? А; КНЦ; ОТКРЫТЬ "a.txt" КАК Ф; П(Ф);', abc).out).toBe('аб\nвг\n');
  });

  test('a file opened in a procedure is still open after it', () => {
    expect(files('ПРОЦ П; ОТКРЫТЬ "a.txt" КАК Ф; КНЦ; П(); ? ЧТФ(Ф, 2);', abc).out).toBe('аб\n');
    expect(files('ПРОЦ П; ИМЕНА: Ф; ОТКРЫТЬ "a.txt" КАК Ф; КНЦ; П(); ? ЧТФ(Ф, 2);', abc).out).toBe('аб\n');
  });

  test('the name still works when the variable holds something else', () => {
    expect(files('ОТКРЫТЬ "a.txt" КАК Ф; 1 -> Ф; ? ЧТФ(Ф, 2);', abc).out).toBe('аб\n');
  });

  test('opening another file under the same name saves and closes the first', () => {
    const r = files('ОТКРЫТЬ "a" КАК Ф; ВЫВОД В Ф: 1; ОТКРЫТЬ "b" КАК Ф; ВЫВОД В Ф: 2; СТЕРЕТЬ "a";');
    expect(r.files).toEqual({ b: ' 2\n' });
  });

  test('unless a copy still refers to it', () => {
    const r = files('ОТКРЫТЬ "a" КАК Ф; Ф -> Г; ОТКРЫТЬ "b" КАК Ф; ВЫВОД В Г: 1; ВЫВОД В Ф: 2;');
    expect(r.files).toEqual({ a: ' 1\n', b: ' 2\n' });
  });

  test.each(['Ф', 'Г'])('a file that is open can\'t be opened again as %s', (name) => {
    expect(() => files(`ОТКРЫТЬ "a.txt" КАК Ф; ОТКРЫТЬ "a.txt" КАК ${name};`, abc)).toThrow('«a.txt»: файл открыт');
    expect(files(`ОТКРЫТЬ "a.txt" КАК Ф; ЗАКРЫТЬ Ф; ОТКРЫТЬ "a.txt" КАК ${name}; ? @${name};`, abc).out).toBe(' 1\n');
  });
});

describe('slices (5.2.3)', () => {
  test.each([
    ['"АБВ" -> Т; ? Т[3:1];', 'Вырезка [3:1]: начало больше конца'],
    ['"АБВ" -> Т; ? Т[2:4];', 'Вырезка [2:4] вне диапазона 1..3'],
    ['<1, 2> -> Т; ? Т[0:1];', 'Вырезка [0:1] вне диапазона 1..2'],
    ['"АБВ" -> Т; ? Т["а":2];', 'Граница вырезки должна быть числом'],
    ['"АБВ" -> Т; ? Т[Н:2];', 'У имени «Н» нет значения'],
    ['"АБВ" -> Т; "ЯЯ" -> Т[1:1];', 'Вырезка длины 1 не может получить значение длины 2'],
    ['<1, 2, 3> -> Т; <4> -> Т[1:2];', 'Вырезка длины 2 не может получить значение длины 1'],
  ])('%s', (src, message) => expect(() => out(src)).toThrow(message));

  test('the ones that fit', () => {
    expect(out('"КРОКОДИЛ" -> К; "Я" -> К[3]; "УШКА" -> К[5:#К]; ? К;')).toBe('КРЯКУШКА\n');
    expect(out('<1, 2, 3> -> Т; <4, 5> -> Т[2:]; ? Т; ? Т[2:2];')).toBe('<1, 4, 5>\n<4>\n');
  });

  test('with an end left out, a slice may be empty', () => {
    expect(out('"А" -> Т; ? "[", Т[2:], Т[:0], ""[:], "]";')).toBe('[]\n');
    expect(() => out('"А" -> Т; ? Т[3:];')).toThrow('Вырезка [3:1]');
  });
});

describe('protected names (5.2.2, 5.5.7)', () => {
  const LOOP = '— переменная цикла ДЛЯ', PARAM = '— входной параметр', BUILT_IN = '— встроенное имя';
  test.each([
    ['ДЛЯ Х ОТ 1 ДО 3 :: 11 -> Х ВСЕ;', LOOP],
    ['ДЛЯ Х ИЗ <1, 2> :: 11 -> Х ВСЕ;', LOOP],
    ['ДЛЯ Х ИЗ <<1>, <2>> :: 5 -> Х[1] ВСЕ;', LOOP],
    ['ДЛЯ Х ИЗ <<1>, <2>> :: Х + <5> -> Х ВСЕ;', LOOP],
    ['ДЛЯ Х ОТ 1 ДО 3 :: ДЛЯ Х ОТ 1 ДО 3 :: ВСЕ ВСЕ;', LOOP],
    ['ДЛЯ Х ОТ 1 ДО 3 :: ВВОД: Х ВСЕ;', LOOP],
    ['ПРОЦ П; 5 -> Х КНЦ; ДЛЯ Х ОТ 1 ДО 3 :: П() ВСЕ;', LOOP],
    ['ПРОЦ П(А=>); 5 -> А КНЦ; ДЛЯ Х ОТ 1 ДО 3 :: П(Х) ВСЕ;', LOOP],
    ['ДЛЯ Х ОТ 1 ДО 3 :: ОТКРЫТЬ "a" КАК Х ВСЕ;', LOOP],
    ['ПРОЦ П(А); 5 -> А КНЦ; П(1);', PARAM],
    ['проц п(а); 5 -> а кнц; п(1);', PARAM],
    ['ФУНК Ф(А); А + <2> -> А; РЕЗ: А КНЦ; ? Ф(<1>);', PARAM],
    ['ПРОЦ П(А); ДЛЯ А ОТ 1 ДО 3 :: ВСЕ КНЦ; П(1);', PARAM],
    ['1 -> ABS;', BUILT_IN],
    ['ДЛЯ ЛИН ОТ 1 ДО 3 :: ВСЕ;', BUILT_IN],
  ])('%s', (src, message) => expect(() => out(src)).toThrow(message));

  test('protection ends with the loop, and covers only that variable', () => {
    expect(out('ДЛЯ Х ОТ 1 ДО 2 :: ВСЕ; 5 -> Х; ? Х;')).toBe(' 5\n');
    expect(out('ПРОЦ П; ИМЕНА: Х; 5 -> Х; ? Х КНЦ; ДЛЯ Х ОТ 1 ДО 2 :: П() ВСЕ;')).toBe(' 5\n 5\n');
    expect(out('ПРОЦ П; ДЛЯ Х ОТ 1 ДО 9 :: ВЫХОД ВСЕ КНЦ; 0 -> Х; П(); 7 -> Х; ? Х;')).toBe(' 7\n');
    expect(out('ПРОЦ П(<=>А, Б=>); А + 1 -> А; А -> Б КНЦ; 1 -> Х; П(Х, У); ? Х, У;')).toBe(' 2 2\n');
  });

  test('parameters and ИМЕНА may be called like a built-in, and so may anything we added', () => {
    expect(out('ПРОЦ П(КОД); ИМЕНА: ЦВЕТ; КОД -> ЦВЕТ; ? ЦВЕТ КНЦ; П(1);')).toBe(' 1\n');
    expect(out('5 -> ВИД; 6 -> КОР; ? ВИД, КОР;')).toBe(' 5 6\n');
  });
});

describe('other mistakes', () => {
  test.each([
    ['ПОВТОР -1 РАЗ :: ? 1 ВСЕ;', 'не меньше 0 (получено: -1)'],
    ['<¤ А: 1 ¤> -> Р; ? Р.Б;', 'нет поля «Б»'],
    ['<¤ А: 1 ¤> -> Р; 1 -> Р.Б.В;', 'нет поля «Б»'],
    ['ПРОЦ П(А, а); КНЦ;', 'Параметр «А» уже есть'],
    ['ПРОЦ П(А); ИМЕНА: Б, А; КНЦ;', 'Имя «А» уже есть'],
    ['ФУНК Ф; ИМЕНА: Б, Б; РЕЗ: 1 КНЦ;', 'Имя «Б» уже есть'],
    ['? <¤ А: 1, А: 2 ¤>;', 'Поле «А» в записи уже есть'],
  ])('%s', (src, message) => expect(() => out(src)).toThrow(message));

  test('ПОВТОР 0 does nothing, and a field may hold no value', () => {
    expect(out('ПОВТОР 0 РАЗ :: ? 1 ВСЕ; <¤ А: .пусто ¤> -> Р; ? Р.А;')).toBe('.пусто\n');
  });
});

test('names of routines, parameters and locals ignore case', () => {
  expect(out('проц п(а, б=>); имена: в; а + 1 -> в; В -> Б кнц; для и от 1 до 2 :: П(И, х); ? Х все;')).toBe(' 2\n 3\n');
});

describe('numbers in ВЫВОД (5.3.10)', () => {
  test.each([
    ['2**10, 7, -456789', ' 1024 7 -456789'],
    ['0.5, "а", 1', ' 0.5а 1'],
    ['<1, 2>, <*3*>', '<1, 2><*3*>'],
    ['.пусто, "7", 7', '.пусто7 7'],
    ['12345:4, "*"', ' 12345*'],
    ['12345:5, "*"', '12345*'],
    ['12345:6, "*"', ' 12345*'],
    ['12345:10, "*"', '     12345*'],
    ['12345:0, "*"', ' 12345*'],
    ['2.5:6:2, "*"', '  2.50*'],
    ...[[3, ' 12.345'], [4, '12.3'], [5, '12.34'], [6, '12.345'], [7, ' 12.345'], [10, '    12.345'], [0, ' 12.345']]
      .map(([width, s]) => [`12.345:${width}, "*"`, `${s}*`]),
    ...[[4, ' 0.1234Е30'], [5, ' 0.1234Е30'], [6, '0.1Е30'], [7, '0.12Е30'], [8, '0.123Е30'], [9, '0.1234Е30'], [10, ' 0.1234Е30']]
      .map(([width, s]) => [`0.1234Е30:${width}, "*"`, `${s}*`]),
    ['-2.99:4, 1/3:6, 5.0:2, "*"', '-2.90.3333 5.0*'],
    ['12.345:4:3, "*"', ' 12.345*'],
    ['2.5:0:2, "*"', ' 2.50*'],
  ])('? %s', (items, line) => expect(out(`? ${items};`)).toBe(`${line}\n`));
});

describe('names in routines (5.5.4)', () => {
  test('ИМЕНА hides a global name; the rest are global', () => {
    const src = `ПРОЦ СУММА;
      ИМЕНА: СУМ, СЧ;
      0 -> СУМ;
      ДЛЯ СЧ ОТ НАЧ ДО КОН :: СУМ + СЧ**2 -> СУМ ВСЕ;
      ВЫВОД: "СУММА КВАДРАТОВ ЧИСЕЛ ОТ", НАЧ, " ДО", КОН, " РАВНА", СУМ;
    КНЦ;
    1 -> НАЧ; 5 -> КОН; 28 -> СУМ; СУММА(); ВЫВОД: СЧ, СУМ;`;
    expect(out(src)).toBe('СУММА КВАДРАТОВ ЧИСЕЛ ОТ 1 ДО 5 РАВНА 55\n.пусто 28\n');
  });

  test.each([
    ['ПРОЦ П; 5 -> Х КНЦ; П(); ? Х;', ' 5\n'],
    ['ФУНК Ф; 5 -> Х РЕЗ: 1 КНЦ; ? Ф(), Х;', ' 1 5\n'],
    ['ПРОЦ П; ДЛЯ И ОТ 1 ДО 3 :: ВСЕ КНЦ; П(); ? И;', ' 3\n'],
    ['ПРОЦ П; <1, 2> -> Т; 7 -> Т[1]; Т + <3> -> Т КНЦ; П(); ? Т;', '<7, 2, 3>\n'],
    ['ПРОЦ Р(А=>); 4 -> А КНЦ; ПРОЦ П; Р(Х) КНЦ; П(); ? Х;', ' 4\n'],
    ['ПРОЦ П; ИМЕНА: Х; 5 -> Х КНЦ; П(); ? Х;', '.пусто\n'],
  ])('%s', (src, expected) => expect(out(src)).toBe(expected));

  test('a routine that uses its caller\'s loop variable is told about ИМЕНА', () => {
    const src = (names: string) => `ПРОЦ П; ${names} ДЛЯ И ОТ 1 ДО 2 :: ВСЕ КНЦ; ДЛЯ И ОТ 1 ДО 2 :: П() ВСЕ; ? "да";`;
    expect(() => out(src(''))).toThrow('объявите в ИМЕНА');
    expect(out(src('ИМЕНА: И;'))).toBe('да\n');
    expect(() => out('ДЛЯ И ОТ 1 ДО 2 :: 5 -> И ВСЕ;')).toThrow(/нельзя$/);
  });
});

describe('ПРОКРУТКА and СЛЕД (5.6.3)', () => {
  const ROUTINES = `ПРОЦ СТРЕЛА(Ч, А=>, <=>Б); Ч * 2 -> А; Б + <3> -> Б КНЦ;
    ФУНК ЦЕЛЬ(Н); РЕЗ: "РЕЗУЛЬТАТ" КНЦ; <1, 2> -> ВОЗВРАТНЫЙ; `;

  test('СЛЕД reports calls with their parameters, and returns', () => {
    expect(out(`${ROUTINES} ВКЛ СЛЕД; СТРЕЛА(132, ВЫХОДНОЙ, ВОЗВРАТНЫЙ); ЦЕЛЬ(12); ВЫКЛ СЛЕД; ЦЕЛЬ(1);`)).toBe(
      'СТРЕЛА(132, ВЫХОДНОЙ, ВОЗВРАТНЫЙ = <1, 2>)\nКОНЕЦ РАБОТЫ "СТРЕЛА"\nЦЕЛЬ(12)\nЦЕЛЬ => "РЕЗУЛЬТАТ"\n');
    expect(out(`${ROUTINES} ВКЛ СЛЕД; <ЦЕЛЬ>[1](1);`)).toBe('.ВЫР.(1)\n.ВЫР. => "РЕЗУЛЬТАТ"\n');
  });

  test.each([
    ['ВКЛ ПРОКРУТКУ: ОДНО; 1 -> ОДНО; 2 -> ДВА;', 'ОДНО = 1\n'],
    ['ВКЛ ПРОКРУТКУ ИМЕН: ОДНО, два; 1 -> ОДНО; 2 -> ДВА; 3 -> ТРИ;', 'ОДНО = 1\nДВА = 2\n'],
    ['ВКЛ ПРОКРУТКУ; "а" -> А; .пусто -> Б;', 'А = "а"\nБ = .пусто\n'],
    ['ВКЛ ПРОКРУТКУ; ВЫКЛ ПРОКРУТКУ: Б; 1 -> А; 2 -> Б;', 'А = 1\n'],
    ['ВКЛ ПРОКРУТКУ: А; ВЫКЛ ПРОКРУТКУ ИМЕН; 1 -> А;', ''],
    ['ВКЛ ПРОКРУТКУ; <1, 2> -> Т; 5 -> Т[1]; Т + <3> -> Т; ? Т;', 'Т = <1, 2>\nТ[...] = 5\nТ = <5, 2, 3>\n<5, 2, 3>\n'],
    ['ВКЛ ПРОКРУТКУ; ДЛЯ И ОТ 1 ДО 2 :: ВСЕ;', 'И = 1\nИ = 2\n'],
    ['ПРОЦ П(А=>); 7 -> А КНЦ; ВКЛ ПРОКРУТКУ: Х; П(Х);', 'Х = 7\n'],
    ['ВКЛ ПРОКРУТКУ; ВЫВОД БПС: "а"; 1 -> Х; ? "б";', 'а\nХ = 1\nб\n'],
  ])('%s', (src, expected) => expect(out(src)).toBe(expected));

  test('СЛЕД СТРОК gives line numbers, and goes off with СЛЕД', () => {
    const src = 'ВКЛ СЛЕД СТРОК;\nДЛЯ И ОТ 1 ДО 2 ::\n  И -> Х;\n  ЕСЛИ И = 2 ТО\n    ? "два"\n  ВСЕ\nВСЕ;\nВЫКЛ СЛЕД;\n? "всё";';
    expect(out(src)).toBe('#2 #3 #4 #3 #4 #5\nдва\n#8\nвсё\n');
    expect(out('ВКЛ СЛЕД СТРОК;\n1 -> Х;\n2 -> Х;')).toBe('#2 #3\n');
    expect(out('ПРОЦ П; КНЦ; ВКЛ СЛЕД; ВКЛ СЛЕД СТРОК; ВЫКЛ СЛЕД СТРОК; П();')).toBe('П()\nКОНЕЦ РАБОТЫ "П"\n');
  });

  test('the words are not reserved', () => {
    expect(out('1 -> ВКЛ; ВКЛ + 1 -> ВКЛ; 5 -> СЛЕД; 6 -> СТРОК; ? ВКЛ, СЛЕД, СТРОК;')).toBe(' 2 5 6\n');
  });

  test.each([
    ['ВКЛ;', 'Ожидалось ВЫВОД, ОТЛАДКУ, ВВОД, СЛЕД, ПРОКРУТКУ или ЗАЩИТУ'],
    ['ВКЛ СВЕТ;', 'Ожидалось ВЫВОД, ОТЛАДКУ, ВВОД, СЛЕД, ПРОКРУТКУ или ЗАЩИТУ, получено «СВЕТ»'],
    ['ВКЛ ПРОКРУТКУ: 5;', 'Ожидалось имя, получено'],
    ['ВКЛ ПРОТОКОЛ НА БУМАГУ;', 'ВКЛ ПРОТОКОЛ есть в описании 1985 года'],
  ])('%s', (src, message) => expect(() => out(src)).toThrow(message));
});

describe('ЗАЩИТА имён (5.2.2)', () => {
  const answered = (src: string, ...answers: string[]) => run(src, answers).out;

  test.each([
    ['ВКЛ ЗАЩИТУ: В; 5 -> В;', '«В» защищено'],
    ['<1> -> Т; ВКЛ ЗАЩИТУ ИМЕН: А, т; 2 -> Т[1];', '«Т» защищено'],
    ['<1> -> Т; ВКЛ ЗАЩИТУ: Т; Т + <2> -> Т;', '«Т» защищено'],
    ['ВКЛ ЗАЩИТУ: Х; ДЛЯ Х ОТ 1 ДО 2 :: ВСЕ;', '«Х» защищено'],
    ['ПРОЦ П(А=>); 1 -> А КНЦ; ВКЛ ЗАЩИТУ: Х; П(Х);', '«Х» защищено'],
    ['ПРОЦ П; 5 -> Х КНЦ; ВКЛ ЗАЩИТУ: Х; П();', '«Х» защищено'],
    ['ПРОЦ П; КНЦ; ВКЛ ЗАЩИТУ: П; 5 -> П;', '«П» защищено'],
    ['ВКЛ ЗАЩИТУ: ABS;', 'Защиту имени «ABS» изменить нельзя'],
    ['ДЛЯ И ОТ 1 ДО 2 :: ВЫКЛ ЗАЩИТУ: И ВСЕ;', 'Защиту имени «И» изменить нельзя'],
    ['ПРОЦ П(А); ВЫКЛ ЗАЩИТУ: А КНЦ; П(1);', 'Защиту имени «А» изменить нельзя'],
    ['ВКЛ ЗАЩИТУ;', 'Ожидалось двоеточие и список имён'],
    ['ВКЛ ЧАСТ СЛЕД;', 'Ожидалось ЗАЩИТУ после ЧАСТ'],
    ['ВЫКЛ ЧАСТ ЗАЩИТУ: А;', 'получено «ЧАСТ»'],
  ])('%s', (src, message) => expect(() => out(src)).toThrow(message));

  test('ВЫКЛ ЗАЩИТУ ends it, and does nothing to other names', () => {
    expect(out('ВКЛ ЗАЩИТУ: А; ВЫКЛ ЗАЩИТУ: А, Б; 1 -> А; 2 -> Б; ? А, Б;')).toBe(' 1 2\n');
    expect(out('ПРОЦ П; ИМЕНА: Х; 5 -> Х; ? Х КНЦ; ВКЛ ЗАЩИТУ: Х; П();')).toBe(' 5\n');
  });

  test('ЧАСТ asks each time, and a refusal is an error', () => {
    const src = 'ВКЛ ЧАСТ ЗАЩИТУ: А; 1 -> А; А + 1 -> А; ? А;';
    const ask = 'А: ПРИСВАИВАТЬ (Д/Н)? ';
    expect(answered(src, 'Д', 'д')).toBe(`${ask}${ask} 2\n`);
    expect(() => answered(src, 'Д', 'Н')).toThrow('Присваивание имени «А» не разрешено');
    expect(() => answered(src)).toThrow('не разрешено');
    expect(answered('ВКЛ ЧАСТ ЗАЩИТУ: Т; <1> -> Т; Т + <2> -> Т; ДЛЯ Т ОТ 1 ДО 3 :: ВСЕ; ? Т;', 'Д', 'Д', 'Д').split(ask.replace('А', 'Т'))).toHaveLength(4);
  });

  test('the last ВКЛ counts: full protection instead of partial, and back', () => {
    expect(() => out('ВКЛ ЧАСТ ЗАЩИТУ: А; ВКЛ ЗАЩИТУ: А; 1 -> А;')).toThrow('«А» защищено');
    expect(answered('ВКЛ ЗАЩИТУ: А; ВКЛ ЧАСТ ЗАЩИТУ: А; 1 -> А; ? А;', 'Д')).toEndWith(' 1\n');
  });
});

describe('КАТАЛОГ ИМЕН (5.2.1)', () => {
  test('lists routines and names with their kinds and marks', () => {
    const src = `ПРОЦ ЗАПУСТИТЬ; КНЦ; 5 -> СУММА; <1> -> ТАБЛИЦА; "а" -> Т; .пусто -> РАБ_ИМЯ;
      ВКЛ ЗАЩИТУ: ТАБЛИЦА; ВКЛ ЧАСТ ЗАЩИТУ: Т; ВКЛ ПРОКРУТКУ: СУММА; `;
    const routines = '-- КАТАЛОГ ПРОЦЕДУР --\n     ЗАПУСТИТЬ........... ПРОЦ\n';
    const names = '-- КАТАЛОГ ИМЕН --\n*    СУММА............... ЦЕЛ\n (П) ТАБЛИЦА............. КОРТ\n (Ч) Т................... ТЕКСТ\n';
    expect(out(`${src} КАТАЛОГ ИМЕН;`)).toBe(routines + names);
    expect(out(`${src} КАТАЛОГ ВСЕХ ИМЕН;`)).toBe(`${routines}${names}     РАБ_ИМЯ............. ПУСТ\n`);
  });

  test('in a routine its own names come first and hide the global ones', () => {
    expect(out('ПРОЦ П(А); КАТАЛОГ ИМЕН КНЦ; "г" -> А; 1.5 -> Б; П(1);')).toBe(
      '-- КАТАЛОГ ПРОЦЕДУР --\n     П................... ПРОЦ\n-- КАТАЛОГ ИМЕН --\n (А) А................... ЦЕЛ\n     Б................... ДРОБ\n');
  });

  test('can go to a file, and is empty for an empty program', () => {
    const r = files('1 -> А; ОТКРЫТЬ "к.txt" КАК Ф; КАТАЛОГ ИМЕН В ФАЙЛ Ф;');
    expect(r.out).toBe('');
    expect(r.files['к.txt']).toContain('А................... ЦЕЛ\n');
    expect(out('КАТАЛОГ ИМЕН;')).toBe('-- КАТАЛОГ ИМЕН --\n');
  });

  test('the word is not reserved; the list of files is not supported', () => {
    expect(out('5 -> КАТАЛОГ; ? КАТАЛОГ;')).toBe(' 5\n');
    for (const src of ['КАТАЛОГ;', 'КАТАЛОГ ФАЙЛОВ;', 'КАТАЛОГ В Ф;']) expect(() => out(src)).toThrow('КАТАЛОГ ФАЙЛОВ есть в описании');
    expect(() => out('КАТАЛОГ ВСЕХ;')).toThrow('Ожидалось ИМЕН');
  });
});

describe('texts in ВЫВОД (5.3.10)', () => {
  test.each([
    ['"ЗНАКИ "" НЕ", " ДУБЛИРУЮТСЯ"', 'ЗНАКИ " НЕ ДУБЛИРУЮТСЯ'],
    ['<"1", 1>', '<"1", 1>'],
    ['<<"а">, <*"б"*>>', '<<"а">, <*"б"*>>'],
    ['<¤ НАЗВАНИЕ: """ЖИГУЛИ""", РАЗМЕРЫ: <145, 234, 89> ¤>', '<¤ НАЗВАНИЕ: """ЖИГУЛИ""", РАЗМЕРЫ: <145, 234, 89> ¤>'],
    ['"ШКОЛЬНИК":4, "*"', 'ШКОЛ*'],
    ['"ШКОЛЬНИК":8, "*"', 'ШКОЛЬНИК*'],
    ['"ШКОЛЬНИК":10, "*"', 'ШКОЛЬНИК  *'],
    ['"ШКОЛЬНИК":0, "*"', 'ШКОЛЬНИК*'],
    ['"":3, "*"', '   *'],
    ['"Аня":6, 5:3, "|"', 'Аня     5|'],
    ['<1, 2>:8, "*", <1, 2>:2, "*"', '<1, 2>  *<1, 2>*'],
  ])('? %s', (items, line) => expect(out(`? ${items};`)).toBe(`${line}\n`));

  test('what is printed can be read back', () => {
    const value = '<"а, ""б""", 1, <*2.5*>>';
    expect(run(`ВВОД ДАННЫХ: Х; ? Х = ${value};`, [out(`? ${value};`).trimEnd()]).out).toBe('да\n');
  });
});

describe('ВКЛ ВЫВОД and ОТЛАДКУ (5.8.2)', () => {
  const OPEN = 'ОТКРЫТЬ "f" КАК Ф; ';
  /** What is on the screen and in the file "f". */
  const both = (src: string): [string, string] => {
    const r = files(OPEN + src);
    return [r.out, r.files['f'] ?? ''];
  };

  test.each<[string, string, string]>([
    ['ВКЛ ВЫВОД В ФАЙЛ Ф; ? "а"; ВЫКЛ ВЫВОД В ФАЙЛ Ф; ? "б";', 'а\nб\n', 'а\n'],
    ['ВКЛ ВЫВОД В Ф; ВКЛ ВЫВОД В Ф; ? "а";', 'а\n', 'а\n'],
    ['ВКЛ ВЫВОД В ФАЙЛ Ф; ВЫКЛ ВЫВОД НА ЭКРАН; ? "а"; ВКЛ ВЫВОД НА ЭКРАН; ? "б";', 'б\n', 'а\nб\n'],
    ['ВКЛ ВЫВОД В ФАЙЛ Ф; ВЫВОД НА ЭКРАН: "а"; ВЫВОД В ФАЙЛ Ф: "б";', 'а\n', 'б\n'],
    ['ВЫКЛ ВЫВОД НА ЭКРАН; ? "а"; ВЫВОД НА ЭКРАН: "б"; ВЫВОД НА БУМАГУ: "в";', 'б\nв\n', ''],
    ['ВКЛ ВЫВОД НА БУМАГУ; ? "а"; ВЫКЛ ВЫВОД НА ЭКРАН; ? "б"; ВЫКЛ ВЫВОД НА БУМАГУ; ? "в";', 'а\nб\n', ''],
    ['ВКЛ ВЫВОД В Ф; ВЫКЛ ВЫВОД НА ЭКРАН; КАТАЛОГ ВСЕХ ИМЕН;', '', '-- КАТАЛОГ ИМЕН --\n     Ф................... ФАЙЛ\n'],
    ['ПРОЦ П; ? "а" КНЦ; ВКЛ ВЫВОД В Ф; Ф -> Г; 1 -> Ф; П(); ВЫКЛ ВЫВОД В Г; П();', 'а\nа\n', 'а\n'],
    // tracing has devices of its own, and a line of its own in each of them
    ['ВКЛ ПРОКРУТКУ: А; ВКЛ ОТЛАДКУ В ФАЙЛ Ф; ВЫКЛ ОТЛАДКУ НА ЭКРАН; ? "а"; 1 -> А;', 'а\n', 'А = 1\n'],
    ['ВКЛ ПРОКРУТКУ: А; ВКЛ ВЫВОД В Ф; ВЫВОД БПС: "а"; 1 -> А; ? "б";', 'а\nА = 1\nб\n', 'аб\n'],
    ['ВКЛ ПРОКРУТКУ: А; ВКЛ ОТЛАДКУ В Ф; ВЫВОД В Ф БПС: "а"; 1 -> А;', 'А = 1\n', 'а\nА = 1\n'],
    ['ВКЛ ОТЛАДКУ В Ф; ВЫКЛ ОТЛАДКУ НА ЭКРАН; ВКЛ СЛЕД СТРОК;\n1 -> А;\nВЫВОД В Ф: "а";', '', '#2 #3\nа\n'],
    // closing a file that was switched off first, or switching it off afterwards
    ['ВКЛ ВЫВОД В Ф; ? "а"; ЗАКРЫТЬ Ф; ВЫКЛ ВЫВОД В Ф; ? "б";', 'а\nб\n', 'а\n'],
  ])('%s', (src, screen, file) => expect(both(src)).toEqual([screen, file]));

  test('prompts stay on the screen', () => {
    expect(run('ВЫКЛ ВЫВОД НА ЭКРАН; ПРИГЛ("имя? "); ВВОД ТЕКСТОВ: А; ? А;', ['Аня']).out).toBe('имя? ');
    expect(run('ВЫКЛ ВЫВОД НА ЭКРАН; ВКЛ ЧАСТ ЗАЩИТУ: А; 1 -> А; ? А;', ['Д']).out).toBe('А: ПРИСВАИВАТЬ (Д/Н)? ');
  });

  test.each([
    ['ВКЛ ВЫВОД;', 'Ожидалось НА ЭКРАН, НА БУМАГУ или В ФАЙЛ'],
    ['ВКЛ ОТЛАДКУ В ФАЙЛ;', 'Ожидалось имя файла'],
    ['ВКЛ ВЫВОД В ФАЙЛ Г;', 'ВКЛ ВЫВОД: файл «Г» не открыт'],
    ['ВЫКЛ ОТЛАДКУ В ФАЙЛ Г;', 'ВЫКЛ ОТЛАДКУ: файл «Г» не открыт'],
    ['ВКЛ ВЫВОД В Ф; ЗАКРЫТЬ Ф; ? 1;', 'Вывод идёт в файл «Ф», а он закрыт: перед ЗАКРЫТЬ нужно ВЫКЛ ВЫВОД В ФАЙЛ Ф'],
    ['ВКЛ ПРОКРУТКУ: А; ВКЛ ОТЛАДКУ В Ф; ЗАКРЫТЬ; 1 -> А;', 'Отладка идёт в файл «Ф»'],
  ])('%s', (src, message) => expect(() => files(OPEN + src)).toThrow(message));

  test('after an error the closed file is switched off', () => {
    const host = new BufferedHost();
    const session = new Interpreter(host);
    const enter = (src: string): void => session.run(parse(tokenize(src)));
    enter(`${OPEN} ВКЛ ВЫВОД В Ф; ВКЛ ОТЛАДКУ В Ф; ЗАКРЫТЬ Ф;`);
    expect(() => enter('? "а";')).toThrow('Вывод идёт в файл');
    enter('ВКЛ ПРОКРУТКУ: А; 1 -> А; ? "б";');
    expect(host.out).toBe('а\nА = 1\nб\n');
  });

  test('without files, as in the playground, only the screen can be switched', () => {
    const host = new BufferedHost();
    Object.defineProperty(host, 'fs', { value: undefined });
    const enter = (src: string): void => new Interpreter(host).run(parse(tokenize(src)));
    expect(() => enter('ВКЛ ВЫВОД В ФАЙЛ Ф;')).toThrow('Файлы недоступны');
    enter('ВЫКЛ ВЫВОД НА ЭКРАН; ? 1;');
    expect(host.out).toBe('');
  });
});

describe('ВКЛ ВВОД (5.8.2)', () => {
  /** Run with "typed" lines and the file `f`, open as Ф. */
  const answers = (src: string, file: string, typed: string[] = []): string => {
    const host = new BufferedHost();
    host.inputLines = [...typed];
    host.fs = new InMemoryFileSystem({ f: file });
    new Interpreter(host).run(parse(tokenize(`ОТКРЫТЬ "f" КАК Ф; ${src}`)));
    return host.out;
  };

  test.each<[string, string, string]>([
    ['ВКЛ ВВОД ИЗ ФАЙЛА Ф; ВВОД ТЕКСТОВ: А, Б; ? А, "|", Б;', 'Аня Б\n7\n', 'Аня Б|7\n'],
    ['ВКЛ ВВОД ИЗ Ф; ВВОД ДАННЫХ: А, Б; ? А, Б;', '<1,\n"а">\n5', '<1, "а"> 5\n'],
    ['ВКЛ ВВОД ИЗ Ф; ВВОД: А, Б; ? А + Б;', '2\n3\n', ' 5\n'],
    ['ВКЛ ВВОД ИЗ Ф; ВВОД ТЕКСТОВ: А; ВЫКЛ ВВОД ИЗ Ф; ВВОД ТЕКСТОВ: Б; ? А, Б;', 'файл\n', 'файлруками\n'],
    // a statement that names a file reads that file, also after ВЫКЛ
    ['ОТКРЫТЬ "g" КАК Г; ВЫВОД В Г: "г"; ВКЛ ВВОД ИЗ Ф; ВВОД ИЗ Г ТЕКСТОВ: А; ВВОД ТЕКСТОВ: Б; ? А, Б;', 'ф\n', 'гф\n'],
    ['ОТКРЫТЬ "g" КАК Г; ВКЛ ВВОД ИЗ Ф; ВЫКЛ ВВОД ИЗ Г; ВВОД ТЕКСТОВ: А; ? А;', 'ф\n', 'ф\n'],
    // no prompt for a file; the question of ЧАСТ ЗАЩИТУ is answered by the user
    ['ПРИГЛ("имя? "); ВКЛ ВВОД ИЗ Ф; ВВОД ТЕКСТОВ: А; ? А;', 'Аня\n', 'Аня\n'],
    ['ВКЛ ВВОД ИЗ Ф; ВКЛ ЧАСТ ЗАЩИТУ: А; ВВОД ТЕКСТОВ: А; ? А;', 'Аня\n', 'А: ПРИСВАИВАТЬ (Д/Н)? Аня\n'],
    ['ВКЛ ВВОД ИЗ Ф; ВВОД ТЕКСТОВ: А; ЗАКРЫТЬ Ф; ВЫКЛ ВВОД ИЗ Ф; ВВОД ТЕКСТОВ: Б; ? Б;', 'ф\n', 'руками\n'],
  ])('%s', (src, file, expected) => {
    expect(answers(src, file, [src.includes('ЧАСТ') ? 'Д' : 'руками'])).toBe(expected);
  });

  test.each([
    ['ВКЛ ВВОД;', 'Ожидалось ИЗ ФАЙЛА'],
    ['ВКЛ ВВОД ИЗ ФАЙЛА;', 'Ожидалось имя файла'],
    ['ВКЛ ВВОД ИЗ Г;', 'ВКЛ ВВОД: файл «Г» не открыт'],
    ['ВЫКЛ ВВОД ИЗ Г;', 'ВЫКЛ ВВОД: файл «Г» не открыт'],
    ['ВКЛ ВВОД ИЗ Ф; ВВОД: А, Б;', 'ВВОД ИЗ ФАЙЛА: '],
    ['ВКЛ ВВОД ИЗ Ф; ЗАКРЫТЬ Ф; ВВОД: А;', 'Ввод идёт из файла «Ф», а он закрыт: перед ЗАКРЫТЬ нужно ВЫКЛ ВВОД ИЗ ФАЙЛА Ф'],
  ])('%s', (src, message) => expect(() => answers(src, '1\n')).toThrow(message));

  test('at the end of the file the keyboard is back', () => {
    const host = new BufferedHost();
    host.inputLines = ['руками'];
    const session = new Interpreter(host);
    const enter = (src: string): void => session.run(parse(tokenize(src)));
    enter('ОТКРЫТЬ "f" КАК Ф; ВКЛ ВВОД ИЗ Ф;');
    expect(() => enter('ВВОД ТЕКСТОВ: А;')).toThrow('ВВОД ИЗ ФАЙЛА');
    enter('ВВОД ТЕКСТОВ: А; ? А;');
    expect(host.out).toBe('руками\n');
  });
});
