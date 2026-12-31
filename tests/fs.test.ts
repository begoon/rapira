import { describe, test, expect } from 'bun:test';
import { Interpreter, BufferedHost } from '../src/interpreter.ts';
import { tokenize } from '../src/lexer.ts';
import { parse } from '../src/parser.ts';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { InMemoryFileSystem } from '../src/fs.ts';
import { NodeFileSystem } from '../cli/fs.ts';

function runWithFs(src: string, initialFiles: Record<string, string> = {}): { out: string; fs: InMemoryFileSystem } {
  const host = new BufferedHost();
  host.fs = new InMemoryFileSystem(initialFiles);
  const interp = new Interpreter(host);
  interp.run(parse(tokenize(src)));
  return { out: host.out, fs: host.fs };
}

describe('File I/O', () => {
  test('ОТКРЫТЬ + ВЫВОД В ФАЙЛ + ЗАКРЫТЬ writes to the file', () => {
    const r = runWithFs(`
      ОТКРЫТЬ "out.txt" КАК Ф;
      ВЫВОД В ФАЙЛ Ф : "первая строка";
      ВЫВОД В ФАЙЛ Ф : "вторая строка";
      ЗАКРЫТЬ Ф;
    `);
    expect(r.fs.snapshot().get('out.txt')).toBe('первая строка\nвторая строка\n');
  });

  test('ВВОД ИЗ ФАЙЛА ТЕКСТОВ reads whole lines', () => {
    const r = runWithFs(`
      ОТКРЫТЬ "in.txt" КАК Ф;
      ВВОД ИЗ ФАЙЛА Ф ТЕКСТОВ : А;
      ВВОД ИЗ ФАЙЛА Ф ТЕКСТОВ : Б;
      ЗАКРЫТЬ Ф;
      ? А;
      ? Б;
    `, { 'in.txt': 'привет\nмир\n' });
    expect(r.out).toBe('привет\nмир\n');
  });

  test('ВВОД ИЗ ФАЙЛА ДАННЫХ tokenises and detects numbers', () => {
    const r = runWithFs(`
      ОТКРЫТЬ "nums.txt" КАК Ф;
      ВВОД ИЗ ФАЙЛА Ф ДАННЫХ : А, Б, В;
      ЗАКРЫТЬ Ф;
      ? А + Б + В;
    `, { 'nums.txt': '10 20 12\n' });
    expect(r.out).toBe('42\n');
  });

  test('round trip: write then read back through the same FileSystem', () => {
    const r = runWithFs(`
      ОТКРЫТЬ "rt.txt" КАК Ф;
      ВЫВОД В ФАЙЛ Ф БПС : "hello world";
      ЗАКРЫТЬ Ф;

      ОТКРЫТЬ "rt.txt" КАК Ф;
      ВВОД ИЗ ФАЙЛА Ф ТЕКСТОВ : С;
      ЗАКРЫТЬ Ф;
      ? С;
    `);
    expect(r.out).toBe('hello world\n');
  });

  test('file I/O without an fs host throws cleanly (web case)', () => {
    const host = new BufferedHost();
    // Simulate the web worker host: no fs.
    (host as { fs?: InMemoryFileSystem }).fs = undefined;
    const interp = new Interpreter(host);
    expect(() => {
      interp.run(parse(tokenize('ОТКРЫТЬ "x.txt" КАК Ф;')));
    }).toThrow(/недоступны/);
  });

  test('ПОЗИЦИЯ rewinds the read pointer', () => {
    const r = runWithFs(`
      ОТКРЫТЬ "in.txt" КАК Ф;
      ВВОД ИЗ ФАЙЛА Ф ТЕКСТОВ : А;
      ПОЗИЦИЯ Ф = 1;
      ВВОД ИЗ ФАЙЛА Ф ТЕКСТОВ : Б;
      ЗАКРЫТЬ Ф;
      ? А;
      ? Б;
      ? А = Б;
    `, { 'in.txt': 'one\ntwo\n' });
    expect(r.out).toBe('one\none\nда\n');
  });

  test('ПОЗИЦИЯ jumps to mid-file offset', () => {
    // "abcdefghij" — position 4 puts us at 'd'.
    const r = runWithFs(`
      ОТКРЫТЬ "abc.txt" КАК Ф;
      ПОЗИЦИЯ Ф = 4;
      ВВОД ИЗ ФАЙЛА Ф ТЕКСТОВ : С;
      ЗАКРЫТЬ Ф;
      ? С;
    `, { 'abc.txt': 'abcdefghij' });
    expect(r.out).toBe('defghij\n');
  });

  test('ПОЗИЦИЯ_В() reports current 1-based position', () => {
    const r = runWithFs(`
      ОТКРЫТЬ "in.txt" КАК Ф;
      ? ПОЗИЦИЯ_В("Ф");
      ВВОД ИЗ ФАЙЛА Ф ТЕКСТОВ : С;
      ? ПОЗИЦИЯ_В("Ф");
      ПОЗИЦИЯ Ф = 1;
      ? ПОЗИЦИЯ_В("Ф");
      ЗАКРЫТЬ Ф;
    `, { 'in.txt': 'abc\ndef\n' });
    // start → 1; after reading "abc\n" (4 chars) → 5; after seek to 1 → 1
    expect(r.out).toBe('1\n5\n1\n');
  });

  test('ПОЗИЦИЯ past EOF clamps and yields empty reads', () => {
    const r = runWithFs(`
      ОТКРЫТЬ "in.txt" КАК Ф;
      ПОЗИЦИЯ Ф = 9999;
      ВВОД ИЗ ФАЙЛА Ф ТЕКСТОВ : С;
      ЗАКРЫТЬ Ф;
      ? С = "";
    `, { 'in.txt': 'hi' });
    expect(r.out).toBe('да\n');
  });

  test('ПОЗИЦИЯ rejects 0 and negative', () => {
    expect(() => runWithFs(`
      ОТКРЫТЬ "x" КАК Ф;
      ПОЗИЦИЯ Ф = 0;
    `)).toThrow(/≥ 1/);
  });

  test('КФ reports EOF status', () => {
    const r = runWithFs(`
      ОТКРЫТЬ "in.txt" КАК Ф;
      ? КФ("Ф");                    (* expect "Н" — file has content *)
      ВВОД ИЗ ФАЙЛА Ф ТЕКСТОВ : С;  (* consume the only line + newline *)
      ? КФ("Ф");                    (* expect "Д" — at EOF *)
      ЗАКРЫТЬ Ф;
    `, { 'in.txt': 'hello\n' });
    expect(r.out).toBe('Н\nД\n');
  });

  test('ЧТФ reads N characters as text', () => {
    const r = runWithFs(`
      ОТКРЫТЬ "in.txt" КАК Ф;
      ? ЧТФ("Ф", 5);
      ? ЧТФ("Ф", 100);  (* fewer than 100 left — get what's there *)
      ? ЧТФ("Ф", 1) = "";
      ЗАКРЫТЬ Ф;
    `, { 'in.txt': 'abcdefghij' });
    expect(r.out).toBe('abcde\nfghij\nда\n');
  });

  test('ЧТФ + КФ together for file-loop pattern', () => {
    const r = runWithFs(`
      ОТКРЫТЬ "in.txt" КАК Ф;
      "" -> ВСЁ;
      ПОКА КФ("Ф") = "Н" ::
         ЧТФ("Ф", 1) + ВСЁ -> ВСЁ
      ВСЕ;
      ЗАКРЫТЬ Ф;
      ? ВСЁ;
    `, { 'in.txt': 'abc' });
    expect(r.out).toBe('cba\n');
  });

  test('reading from EOF yields .пусто for ДАННЫХ', () => {
    const r = runWithFs(`
      ОТКРЫТЬ "empty.txt" КАК Ф;
      ВВОД ИЗ ФАЙЛА Ф ДАННЫХ : Х;
      ЗАКРЫТЬ Ф;
      ? Х = .пусто;
    `, { 'empty.txt': '' });
    expect(r.out).toBe('да\n');
  });
});

describe('Output formatters', () => {
  function run(src: string): string {
    const host = new BufferedHost();
    const interp = new Interpreter(host);
    interp.run(parse(tokenize(src)));
    return host.out;
  }

  test('precision on real', () => {
    expect(run('? 3.14159 : 0 : 2;')).toBe('3.14\n');
  });

  test('width + precision pads with spaces', () => {
    expect(run('? 3.14 : 8 : 2;')).toBe('    3.14\n');
  });

  test('width on integer right-aligns', () => {
    expect(run('? 42 : 5;')).toBe('   42\n');
  });

  test('width on text right-aligns', () => {
    expect(run('? "хи" : 5;')).toBe('   хи\n');
  });

  test('precision 0 on real rounds to integer-shaped string', () => {
    expect(run('? 3.7 : 0 : 0;')).toBe('4\n');
  });

  test('precision on integer applies toFixed', () => {
    expect(run('? 42 : 0 : 3;')).toBe('42.000\n');
  });

  test('mixed items keep their per-item formatting', () => {
    expect(run('? 1 : 3, " ", 2 : 3, " ", 3.14 : 6 : 2;'))
      .toBe('  1   2   3.14\n');
  });
});

describe('File cursor', () => {
  test('ВВОД ДАННЫХ skips blank lines instead of treating them as EOF', () => {
    const r = runWithFs(
      'ОТКРЫТЬ "in.txt" КАК Ф; ВВОД ИЗ ФАЙЛА Ф ДАННЫХ : А, Б, В; ? А, " ", Б, " ", В;',
      { 'in.txt': '1\n\n2\n\n' },
    );
    expect(r.out).toBe('1 2 .пусто\n');
  });

  test('writes after ПОЗИЦИЯ overwrite at the cursor and advance it', () => {
    const r = runWithFs(`
      ОТКРЫТЬ "f.txt" КАК Ф;
      ПОЗИЦИЯ Ф = 3;
      ВЫВОД В ФАЙЛ Ф БПС : "XY";
      ? ПОЗИЦИЯ_В("Ф");
      ВЫВОД В ФАЙЛ Ф БПС : "Z123";
      ЗАКРЫТЬ Ф;
    `, { 'f.txt': 'abcdef' });
    expect(r.out).toBe('5\n');
    expect(r.fs.snapshot().get('f.txt')).toBe('abXYZ123');
  });

  test('writes without ПОЗИЦИЯ append to an existing file', () => {
    const r = runWithFs('ОТКРЫТЬ "f.txt" КАК Ф; ВЫВОД В ФАЙЛ Ф БПС : "!"; ЗАКРЫТЬ Ф;', { 'f.txt': 'abc' });
    expect(r.fs.snapshot().get('f.txt')).toBe('abc!');
  });
});

describe('Optional parts of file statements', () => {
  test('ОТКРЫТЬ имя opens the file called that, spelled as written', () => {
    const r = runWithFs('ОТКРЫТЬ Данные; ВВОД ИЗ ФАЙЛА ДАННЫЕ: А; ? А;', { 'Данные': '42\n', 'ДАННЫЕ': 'не тот' });
    expect(r.out).toBe('42\n');
  });

  test('ОТКРЫТЬ путь КАК имя still takes the path from an expression', () => {
    const r = runWithFs('"a.txt" -> П; ОТКРЫТЬ П КАК Ф; ВВОД ИЗ ФАЙЛА Ф: А; ? А;', { 'a.txt': '1' });
    expect(r.out).toBe('1\n');
  });

  test('ОТКРЫТЬ with only a path needs КАК', () => {
    expect(() => runWithFs('ОТКРЫТЬ "a.txt";')).toThrow('Ожидалось КАК');
  });

  test('ФАЙЛА is optional in ВВОД ИЗ, with and without a mode', () => {
    const r = runWithFs(
      'ОТКРЫТЬ "a.txt" КАК Ф; ВВОД ИЗ Ф: А; ВВОД ИЗ Ф ТЕКСТОВ: Б; ВВОД ИЗ Ф ДАННЫХ: В; ? А, "|", Б, "|", В;',
      { 'a.txt': '1\nдва слова\n3\n' },
    );
    expect(r.out).toBe('1|два слова|3\n');
  });

  test('ЗАКРЫТЬ without a name closes every open file, also before ВСЕ', () => {
    const r = runWithFs(`
      ОТКРЫТЬ "a" КАК А; ОТКРЫТЬ "b" КАК Б;
      ВЫВОД В А: "1"; ВЫВОД В Б: "2";
      ЕСЛИ 1 = 1 ТО ЗАКРЫТЬ ВСЕ;
    `);
    expect([...r.fs.snapshot()]).toEqual([['a', '1\n'], ['b', '2\n']]);
    expect(() => runWithFs('ОТКРЫТЬ "a" КАК А; ЗАКРЫТЬ; ВЫВОД В А: 1;')).toThrow('не открыт');
  });
});

describe('СТЕРЕТЬ', () => {
  test('deletes the named file and no other', () => {
    const r = runWithFs('"a" -> И; СТЕРЕТЬ И + ".txt";', { 'a.txt': '1', 'b.txt': '2' });
    expect([...r.fs.snapshot().keys()]).toEqual(['b.txt']);
  });

  test('a file can be deleted once closed, and created anew', () => {
    const r = runWithFs(`
      ОТКРЫТЬ "a.txt" КАК Ф; ВЫВОД В ФАЙЛ Ф: "раз"; ЗАКРЫТЬ Ф;
      СТЕРЕТЬ "a.txt";
      ОТКРЫТЬ "a.txt" КАК Ф; ВЫВОД В ФАЙЛ Ф: "два"; ЗАКРЫТЬ Ф;`);
    expect(r.fs.snapshot().get('a.txt')).toBe('два\n');
  });

  test('on disk: refuses directories, missing files and open files however spelled', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rapira-erase-'));
    try {
      const file = join(dir, 'a.txt');
      const link = join(dir, 'link');
      writeFileSync(file, 'x');
      symlinkSync(file, link);
      mkdirSync(join(dir, 'sub'));
      const fs = new NodeFileSystem();

      expect(() => fs.erase(join(dir, 'sub'))).toThrow('это каталог');
      expect(() => fs.erase(join(dir, 'none'))).toThrow('нет такого файла');

      const handle = { name: 'Ф' };
      fs.open(file, handle);
      expect(() => fs.erase(relative('.', file))).toThrow('файл открыт');
      expect(() => fs.erase(link)).toThrow('файл открыт');
      fs.close(handle);

      fs.erase(link); // the link, not what it leads to
      expect(existsSync(link)).toBe(false);
      expect(readFileSync(file, 'utf8')).toBe('x');
      fs.erase(file);
      expect(existsSync(file)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});

describe('naming a file, as in the 1985 text', () => {
  const read = (src: string): string => runWithFs(`ОТКРЫТЬ "a.txt" КАК Ф; ${src}`, { 'a.txt': 'абвг' }).out;

  test('КФ(Ф) and ЧТФ(Ф, N) take the name itself, or its text in any case', () => {
    expect(read('? ЧТФ(Ф, 2), ЧТФ("ф", 1), ПОЗИЦИЯ_В(Ф), КФ(Ф);')).toBe('абв4Н\n');
    expect(read('5 -> Ф; ? ЧТФ(Ф, 2);')).toBe('аб\n');       // a variable of the same name
    expect(read('"Ф" -> ИМЯ; ? ЧТФ(ИМЯ, 2);')).toBe('аб\n'); // a variable holding the name
  });

  test('ПОЗИЦИЯ takes an expression', () => {
    expect(read('ПОЗИЦИЯ ф = 3; ? ЧТФ(Ф, 1);')).toBe('в\n');
    expect(read('ПОЗИЦИЯ "Ф" = 1 + 1; ? ЧТФ(Ф, 1);')).toBe('б\n');
    expect(read('<"Ф"> -> Т; ПОЗИЦИЯ Т[1] = 4; ? ЧТФ(Ф, 1);')).toBe('г\n');
    expect(read('"Ф" -> ИМЯ; ПОЗИЦИЯ (ИМЯ) = 2; ? ЧТФ(Ф, 1);')).toBe('б\n');
  });
});
