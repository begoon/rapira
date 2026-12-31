import { describe, test, expect } from 'bun:test';
import { runWith } from '../src/interpreter.ts';
import { PlaygroundHost, inputLines, type Progress } from '../web/lib/playground-host.ts';

function play(src: string, input = ''): { host: PlaygroundHost; sent: Progress[]; out: () => string; error?: Error } {
  const sent: Progress[] = [];
  const host = new PlaygroundHost(inputLines(input), (p) => sent.push(p));
  const out = (): string => sent.map((p) => p.output).join('');
  try {
    runWith(src, host);
  } catch (e) {
    return { host, sent, out, error: e as Error };
  }
  return { host, sent, out };
}

describe('playground host', () => {
  test('input box lines', () => {
    expect(inputLines('')).toEqual([]);
    expect(inputLines('а\nб')).toEqual(['а', 'б']);
    expect(inputLines('а\n\n')).toEqual(['а', '']);
  });

  test('ВВОД takes lines from the box and echoes them after the prompt', () => {
    const r = play('ПРИГЛ("имя: "); ВВОД ТЕКСТОВ: А; ? "привет, ", А;', 'мир\n');
    expect(r.out()).toBe('имя: мир\nпривет, мир\n');
    expect(r.host.inputExhausted).toBe(false);
  });

  test('running out of input is noted', () => {
    const r = play('ВВОД: А; ? А;');
    expect(r.out()).toBe('.пусто\n');
    expect(r.host.inputExhausted).toBe(true);
  });

  test('output before a hang is sent without waiting for the end', () => {
    // No flush() here: everything must already have been sent.
    const r = play('? "начало"; ВПЕРЕД(10);');
    expect(r.out()).toBe('начало\n');
    expect(r.sent.flatMap((p) => p.gfx)).toHaveLength(1);
  });

  test('a printing loop is batched, and stopped when it prints too much', () => {
    const r = play('ПОКА 1 = 1 :: ? "строка" ВСЕ;');
    expect(r.error?.message).toContain('Слишком много вывода');
    r.host.flush();
    expect(r.out().length).toBeGreaterThan(990_000);
    expect(r.sent.length).toBeLessThan(2000);
  });

  test('a drawing loop is stopped too', () => {
    expect(play('ПОКА 1 = 1 :: ВПЕРЕД(1) ВСЕ;').error?.message).toContain('Слишком много графики');
  });
});
