import { describe, test, expect } from 'bun:test';
import { runWith } from '../src/interpreter.ts';
import { EditorState } from '@codemirror/state';
import { errorRange } from '../web/lib/editor-marks.ts';
import { decodeShare, encodeShare } from '../web/lib/share.ts';
import { Paused, PlaygroundHost, inputLines, type PausedState, type Progress } from '../web/lib/playground-host.ts';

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

describe('error place in the editor', () => {
  const marked = (text: string, line: number, col: number): string | null => {
    const range = errorRange(EditorState.create({ doc: text }).doc, { line, col });
    return range && text.slice(range.from, range.to);
  };

  test('covers the word, text or symbol at the position', () => {
    expect(marked('? 1;\nОШИБКА_1();', 2, 1)).toBe('ОШИБКА_1');
    expect(marked('? "не закрыт', 1, 3)).toBe('"не закрыт');
    expect(marked('? 1 / 0;', 1, 5)).toBe('/');
    expect(marked('? 😀;', 1, 3)).toBe('😀');
  });

  test('at the end of the program falls back to the last symbol', () => {
    expect(marked('ЕСЛИ 1=1 ТО ? 1;\n\n', 3, 1)).toBe(';');
    expect(marked('? 😀 ', 1, 6)).toBe('😀');
  });

  test('is absent when there is nothing to mark', () => {
    expect(marked('', 1, 1)).toBeNull();
    expect(marked('? 1;', 9, 1)).toBeNull();
  });
});

describe('shareable links', () => {
  test('round trip program and input', async () => {
    const shared = { program: 'ВВОД: А;\n? "привет 😀 <¤ Б: 1 ¤>", А;\n'.repeat(50), input: 'раз\n2\n' };
    const hash = await encodeShare(shared);
    expect(hash).toMatch(/^#p=[A-Za-z0-9_-]+$/);
    expect(hash.length).toBeLessThan(400);
    expect(await decodeShare(hash)).toEqual(shared);
    expect(await decodeShare(await encodeShare({ program: '', input: '' }))).toEqual({ program: '', input: '' });
  });

  test('a link made today keeps working', async () => {
    expect(await decodeShare('#p=i1ayV4hRurD_YsOFHRc2Xdh6sSlGyVpJR8lQKRYA')).toEqual({ program: '? "привет";', input: '1' });
  });

  test('other fragments are ignored, damaged links rejected', async () => {
    expect(await decodeShare('')).toBeNull();
    expect(await decodeShare('#section')).toBeNull();
    const hash = await encodeShare({ program: '? 1;', input: '' });
    await expect(decodeShare(hash.slice(0, -4))).rejects.toThrow();
    await expect(decodeShare('#p=***')).rejects.toThrow();
  });

  test('a link that unpacks to something huge is rejected', async () => {
    const hash = await encodeShare({ program: ' '.repeat(5_000_000), input: '' });
    await expect(decodeShare(hash)).rejects.toThrow('too large');
  });
});

describe('debugging by replay', () => {
  function replay(src: string, commands: string[], input = '', seed = 1): { out: string; paused?: PausedState } {
    let out = '';
    const host = new PlaygroundHost(inputLines(input), (p) => { out += p.output; }, { commands, seed });
    try {
      runWith(src, host);
    } catch (e) {
      host.flush();
      if (e instanceof Paused) return { out, paused: e.state };
      throw e;
    }
    host.flush();
    return { out };
  }

  test('each command takes the program further', () => {
    const src = 'ВВОД: Х;\nСТОП;\nХ * 2 -> Х;\n? Х;';
    expect(replay(src, [], '5')).toEqual({ out: '5\n', paused: { line: 2, calls: [], names: [{ name: 'Х', value: '5', local: false }] } });
    expect(replay(src, ['ШАГ'], '5').paused?.line).toBe(3);
    expect(replay(src, ['ШАГ', '10 -> Х'], '5').paused?.names[0]?.value).toBe('10');
    expect(replay(src, ['ШАГ', '10 -> Х', 'ПУСК'], '5')).toEqual({ out: '5\n 20\n' });
  });

  test('random numbers repeat in a replay, and differ between seeds', () => {
    const src = 'ДСЧ() -> Х; СТОП; ДСЧ() -> У; СТОП;';
    const x = (r: { paused?: PausedState }): string | undefined => r.paused?.names[0]?.value;
    const first = x(replay(src, []));
    expect(Number(first)).toBeGreaterThanOrEqual(0);
    expect(Number(first)).toBeLessThan(1);
    expect(x(replay(src, ['ПУСК']))).toBe(first);
    expect(x(replay(src, [], '', 2))).not.toBe(first);
  });

  test('ПАУЗА is not waited for again', () => {
    const t0 = performance.now();
    replay('ПАУЗА(100); СТОП; ? 1;', ['ПУСК']);
    expect(performance.now() - t0).toBeLessThan(1000);
  });

  test('a wrong command is reported and the program stays paused', () => {
    const r = replay('СТОП; ? 1;', ['? 1/0']);
    expect(r.out).toBe('отладка: Деление на 0\n');
    expect(r.paused?.line).toBe(1);
  });
});

describe('sound', () => {
  const MELODY = 'ЗВУК(1, 440); ? 1; ЗВОН(); ЛИН(0, 0, 5, 5);';

  function play(src: string, sound: boolean, commands: string[] = []): { types: string[]; ms: number; skipped: boolean } {
    const types: string[] = [];
    const host = new PlaygroundHost([], (p) => { types.push(...p.gfx.map((e) => e.type)); }, { commands, seed: 1 }, 'ru', sound);
    const t0 = performance.now();
    runWith(src, host);
    host.flush();
    return { types, ms: performance.now() - t0, skipped: host.soundSkipped };
  }

  test('is sent to the page, and the program waits while it lasts', () => {
    const r = play(MELODY, true);
    expect(r.types).toEqual(['tone', 'beep', 'line']);
    expect(r.ms).toBeGreaterThanOrEqual(295); // 100 for the tone, 200 for the bell
    expect(r.skipped).toBe(false);
  });

  test('is left out, without waiting, in a run started by typing', () => {
    const r = play(MELODY, false);
    expect(r.types).toEqual(['line']);
    expect(r.ms).toBeLessThan(90);
    expect(r.skipped).toBe(true);
  });

  test('is not repeated when the debugger replays the program', () => {
    expect(play('ЗВУК(1, 440); СТОП; ЗВОН();', true, ['ПУСК']).types).toEqual(['beep']);
  });
});
