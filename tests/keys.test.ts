import { describe, test, expect } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { splitKeys } from '../cli/keys.ts';
import { BufferedHost, Interpreter } from '../src/interpreter.ts';
import { tokenize } from '../src/lexer.ts';
import { parse } from '../src/parser.ts';

function runWithKeys(src: string, keys: string[]): string {
  const host = new BufferedHost();
  host.keys = keys;
  new Interpreter(host).run(parse(tokenize(src)));
  return host.out;
}

describe('КЛАВ and НАЖАТО', () => {
  test('КЛАВ gives the key as text, and .пусто when there can be no more', () => {
    expect(runWithKeys('? КЛАВ(), КЛАВ(), КЛАВ();', ['ы', '↑'])).toBe('ы↑.пусто\n');
  });

  test('НАЖАТО gives empty text when no key was pressed', () => {
    const src = '0 -> Н; ПОКА НАЖАТО() = "" :: Н + 1 -> Н ВСЕ; ? Н, "[", НАЖАТО(), "]";';
    expect(runWithKeys(src, ['', '', 'q'])).toBe(' 2[]\n');
  });

  test('a host that can not read keys says so', () => {
    const host = { write() {}, writeln() {}, readLine: () => null };
    for (const name of ['КЛАВ', 'НАЖАТО']) {
      expect(() => new Interpreter(host).run(parse(tokenize(`? ${name}();`)))).toThrow(`${name} есть в описании`);
    }
  });

  test('what a host throws to stop the program is passed on as it is', () => {
    const stop = { stop: true };
    const host = new BufferedHost();
    host.readKey = () => { throw stop; };
    let caught: unknown;
    try { new Interpreter(host).run(parse(tokenize('? КЛАВ();'))); } catch (e) { caught = e; }
    expect(caught).toBe(stop);
  });

  test('piped input is read a character at a time, and ВВОД goes on from there', () => {
    const r = spawnSync('bun', ['run', './cli/index.ts', 'tests/keys.rap'], { encoding: 'utf8', input: 'ыb\n42\n', timeout: 4000 });
    expect(r.stdout).toBe('ыb 10\n 42.пусто[]\n');
  });
});

describe('splitKeys', () => {
  test.each([
    ['абв', ['а', 'б', 'в']],
    ['\r', ['\n']],
    ['\x1b[A\x1b[B\x1bOC\x1b[1;2D', ['↑', '↓', '→', '←']],
    ['\x1bOPa\x1b[15~b', ['a', 'b']],
    ['\x1b', ['\x1b']],
    ['😀!', ['😀', '!']],
  ])('%j', (sent, keys) => {
    expect(splitKeys(sent)).toEqual(keys);
  });
});
