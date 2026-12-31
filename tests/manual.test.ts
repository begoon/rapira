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
    expect(out('ВВОД ДАННЫХ: А, Б, В; ВВОД ДАННЫХ: Г; ? А + Б + В + Г;', ['1, 2', '', '3 100', '4'])).toBe('10\n');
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
    expect(out('ВВОД: А, Б; ? А; ? Б;', ['1, 2'])).toBe('1,\n2\n');
  });
});

describe('small rules', () => {
  test('an empty list prints an empty line (5.3.9)', () => {
    expect(out('? "а"; ?; ВЫВОД:; ВЫВОД БПС:; ? "б"; ?')).toBe('а\n\n\nб\n\n');
    expect(out('ЕСЛИ 1=1 ТО ВЫВОД:; ВСЕ; ? "а";')).toBe('\nа\n');
  });

  test.each([
    ['1 ДО 2 ШАГ 0.5', '1 1.5 2.0 '],
    ['0 ДО 0.3 ШАГ 0.1', '0 0.1 0.2 0.3 '],
    ['0.0 ДО 1 ШАГ 0.1', '0.0 0.1 0.2 0.3 0.4 0.5 0.6 0.7 0.8 0.9 1.0 '],
    ['1 ДО 0.5 ШАГ -0.25', '1 0.75 0.5 '],
    ['1 ДО 2.5', '1 2 '],
    ['0.5 ДО 2', '0.5 1.5 '],
    ['2.5 ДО 1', ''],
  ])('ДЛЯ Х ОТ %s (5.3.8)', (range, values) => {
    expect(out(`ДЛЯ Х ОТ ${range} :: ВЫВОД БПС: Х, " " ВСЕ;`)).toBe(values);
  });

  test('ПИ has a value, which a program may replace (5.2.1)', () => {
    expect(out('? SIN(ПИ/2); ? ЦЕЛЧ(ПИ * 100000);')).toBe('1.0\n314159\n');
    expect(out('3 -> ПИ; ? ПИ;')).toBe('3\n');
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
    expect(out(`? ${source}; ? ${printed} = ${source};`)).toBe(`${printed}\nда\n`);
  });

  test('a huge number with a precision', () => {
    expect(out('? 1Е30:10:2;')).toBe('    0.1Е31\n');
  });
});

describe('files are values (5.7)', () => {
  const abc = { 'a.txt': 'абвг' };

  test('@ gives the position', () => {
    expect(files('ОТКРЫТЬ "a.txt" КАК Ф; ? @Ф; ПОЗИЦИЯ Ф = @Ф + 2; ? ЧТФ(Ф, 1); ? -@Ф; ? @"Ф";', abc).out).toBe('1\nв\n-4\n4\n');
  });

  test('a copy refers to the same open file', () => {
    expect(files(`
      ОТКРЫТЬ "a.txt" КАК Ф; Ф -> Г; <Ф> -> Т;
      ? ЧТФ(Г, 1), ЧТФ(Ф, 1), ЧТФ(Т[1], 1), @Т[1];
      ? Ф = Г; ? ВИД(Ф); ? Ф;
      ПОЗИЦИЯ Т[1] = 1; ? ЧТФ(Ф, 1);
    `, abc).out).toBe('абв4\nда\nфайл\n<файл Ф>\nа\n');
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
    expect(r.files).toEqual({ b: '2\n' });
  });

  test('unless a copy still refers to it', () => {
    const r = files('ОТКРЫТЬ "a" КАК Ф; Ф -> Г; ОТКРЫТЬ "b" КАК Ф; ВЫВОД В Г: 1; ВЫВОД В Ф: 2;');
    expect(r.files).toEqual({ a: '1\n', b: '2\n' });
  });

  test('an open file that is opened again has what was written to it', () => {
    expect(files('ОТКРЫТЬ "a" КАК Ф; ВЫВОД В Ф: 7; ОТКРЫТЬ "a" КАК Ф; ВВОД ИЗ Ф: А; ? А;').out).toBe('7\n');
  });
});
