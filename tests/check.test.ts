import { describe, test, expect } from 'bun:test';
import { unsetNames } from '../src/check.ts';
import { BufferedHost, Interpreter, run } from '../src/interpreter.ts';
import { tokenize } from '../src/lexer.ts';
import { parse } from '../src/parser.ts';
import { readFileSync, readdirSync } from 'node:fs';

const interp = new Interpreter(new BufferedHost());
const check = (src: string): string[] =>
  unsetNames(parse(tokenize(src)), (n) => interp.isBuiltIn(n)).map((w) => `${w.pos.line}:${w.pos.col} ${w.text.ru}`);

describe('names that are never set', () => {
  test('ПИ and the names of files are set', () => {
    expect(check('? ПИ; ОТКРЫТЬ "a" КАК Ф; Ф -> Г; ? @Г;')).toEqual([]);
  });

  test('are reported once, with the name probably meant', () => {
    expect(check('1 -> СУММА;\nЕСЛИ СУМА = 1 ТО ? СУМА ВСЕ;'))
      .toEqual(['2:6 имя «СУМА» нигде не получает значения; возможно, это «СУММА»']);
    expect(check('1 -> СЧЕТ; ? СЧТЕ;')[0]).toContain('«СЧЕТ»');
    expect(check('1 -> А; ? Б;')).toEqual(['1:11 имя «Б» нигде не получает значения']);
  });

  test('a Latin letter in place of a Russian one is explained', () => {
    expect(check('1 -> Х; ? X;')[0]).toContain('набрано другими буквами');
  });

  test('every way of giving a value counts', () => {
    expect(check(`
      ПРОЦ П(А, Б=>, <=>В); ИМЕНА: Г; ? А, Г; 1 -> Б КНЦ;
      ФУНК Ф(Д); РЕЗ: Д КНЦ;
      ВВОД: Е; ДЛЯ Ж ОТ 1 ДО 2 :: ? Ж ВСЕ; ДЛЯ З ИЗ "а" :: ? З ВСЕ;
      П(1, И, К); П -> Л; Л(1, М, Н); 1 -> О[1];
      ? Е, И, К, М, Н, О, Ф, Ф(1), ДСЧ();`)).toEqual([]);
  });

  test('the name of a file is not a variable', () => {
    expect(check('ОТКРЫТЬ "a" КАК Ф; ПОЗИЦИЯ Ф = 1; ? КФ(Ф), ЧТФ(Ф, 1);')).toEqual([]);
  });

  test('an input argument is a read', () => {
    expect(check('ПРОЦ П(А); ? А КНЦ;\nП(Б);')).toEqual(['2:3 имя «Б» нигде не получает значения']);
    expect(check('? АБС(Б);')).toHaveLength(1);
  });

  test('our own programs give no warnings', () => {
    for (const dir of ['examples', 'tests/snippets']) {
      for (const file of readdirSync(dir).filter((f) => f.endsWith('.rap'))) {
        expect(check(readFileSync(`${dir}/${file}`, 'utf8')), file).toEqual([]);
      }
    }
    for (const doc of ['web/docs/guide.ru.md', 'web/docs/guide.en.md']) {
      for (const [, src] of readFileSync(doc, 'utf8').matchAll(/```rapira-run\n([\s\S]*?)```/g)) {
        expect(check(src!), src).toEqual([]);
      }
    }
  });

  test('an operation on a name without a value says which name', () => {
    for (const [src, col] of [['? 1 + Щ;', 7], ['? Щ < 1;', 3], ['? -Щ;', 4], ['? #Щ;', 4], ['? Щ[1];', 3], ['<1> -> Т; ? Т[Щ];', 15], ['? Щ.А;', 3]] as const) {
      try {
        run(src);
        throw new Error(`no error from ${src}`);
      } catch (e) {
        expect(e).toMatchObject({ message: 'У имени «Щ» нет значения', pos: { line: 1, col } });
      }
    }
    expect(run('? Щ = .пусто, Щ ВИДА .пусто;').out).toBe('дада\n');
  });
});
