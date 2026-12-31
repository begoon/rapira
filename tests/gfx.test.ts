import { describe, test, expect } from 'bun:test';
import { Picture } from '../src/picture.ts';
import { eventsToSvg } from '../cli/svg.ts';
import { glyph } from '../src/font.ts';
import { run } from '../src/interpreter.ts';

describe('graphics primitives (Agat §Appendix 3)', () => {
  test('ТЧК emits a point event', () => {
    const r = run('ТЧК(10, 20);');
    expect(r.gfx).toEqual([{ type: 'point', x: 10, y: 20 }]);
  });

  test('ЛИН emits a line event', () => {
    const r = run('ЛИН(0, 0, 100, 50);');
    expect(r.gfx).toEqual([{ type: 'line', x1: 0, y1: 0, x2: 100, y2: 50 }]);
  });

  test('ПРЯМ and ОБЛ', () => {
    const r = run('ПРЯМ(5, 5, 50, 30); ОБЛ(10, 10);');
    expect(r.gfx).toEqual([
      { type: 'rect', x1: 5, y1: 5, x2: 50, y2: 30 },
      { type: 'fill', x: 10, y: 10 },
    ]);
  });

  test('ЦВЕТ validates palette range', () => {
    expect(run('ЦВЕТ(0); ЦВЕТ(15);').gfx).toEqual([
      { type: 'color', index: 0 }, { type: 'color', index: 15 },
    ]);
    expect(() => run('ЦВЕТ(16);')).toThrow(/0\.\.15/);
  });

  test('ОКНО, ПОЗ, ОТСЧЕТ, МТБ, ОЧИСТИТЬ', () => {
    const r = run(`
      ОКНО(0, 0, 100, 100);
      ПОЗ(20, 20);
      ОТСЧЕТ(50, 50);
      МТБ(2, 2);
      ОЧИСТИТЬ();
    `);
    expect(r.gfx.map((e) => e.type)).toEqual(['window', 'cursor', 'origin', 'scale', 'clear']);
  });

  test('draws a simple house (composite)', () => {
    const r = run(`
      ЦВЕТ(2);
      ПРЯМ(20, 60, 80, 100);
      ЛИН(20, 60, 50, 30);
      ЛИН(50, 30, 80, 60);
    `);
    expect(r.gfx).toHaveLength(4);
    expect(r.gfx[0]).toEqual({ type: 'color', index: 2 });
  });
});

describe('Чертёжник (turtle extension)', () => {
  test('ВПЕРЕД with default heading (up) emits an upward line', () => {
    const r = run('ВПЕРЕД(50);');
    // Start at (128, 128) heading 0° (up) → end at (128, 128 - 50) = (128, 78)
    expect(r.gfx).toEqual([{ type: 'line', x1: 128, y1: 128, x2: 128, y2: 78 }]);
  });

  test('square: ВПЕРЕД/НАПРАВО ×4 returns to start', () => {
    const r = run(`
      ПОВТОР 4 РАЗА ::
         ВПЕРЕД(50);
         НАПРАВО(90)
      ВСЕ;
    `);
    expect(r.gfx).toHaveLength(4);
    expect(r.gfx[0]).toEqual({ type: 'line', x1: 128, y1: 128, x2: 128, y2: 78 });
    expect(r.gfx[1]).toEqual({ type: 'line', x1: 128, y1: 78, x2: 178, y2: 78 });
    expect(r.gfx[2]).toEqual({ type: 'line', x1: 178, y1: 78, x2: 178, y2: 128 });
    expect(r.gfx[3]).toEqual({ type: 'line', x1: 178, y1: 128, x2: 128, y2: 128 });
  });

  test('ПЕРО_ВВЕРХ suppresses line emission; ПЕРО_ВНИЗ resumes', () => {
    const r = run(`
      ПЕРО_ВВЕРХ();
      ВПЕРЕД(30);
      ПЕРО_ВНИЗ();
      ВПЕРЕД(30);
    `);
    // Only the second move emits a line; turtle has already moved up by 30.
    expect(r.gfx).toEqual([
      { type: 'line', x1: 128, y1: 98, x2: 128, y2: 68 },
    ]);
  });

  test('ДОМОЙ resets position and heading', () => {
    const r = run(`
      ВПЕРЕД(30); НАПРАВО(45);
      ДОМОЙ();
      ВПЕРЕД(20);
    `);
    // After ДОМОЙ we're at (128,128) heading 0 — next ВПЕРЕД(20) → (128, 108)
    expect(r.gfx.at(-1)).toEqual({ type: 'line', x1: 128, y1: 128, x2: 128, y2: 108 });
  });

  test('В_ТОЧКУ jumps to absolute position (still emits line when pen down)', () => {
    const r = run('В_ТОЧКУ(200, 50);');
    expect(r.gfx).toEqual([{ type: 'line', x1: 128, y1: 128, x2: 200, y2: 50 }]);
  });

  test('НАЛЕВО is opposite of НАПРАВО', () => {
    const r = run(`
      НАПРАВО(90); ВПЕРЕД(20);    (* heading 90° = right → moves +x *)
      ДОМОЙ();
      НАЛЕВО(90); ВПЕРЕД(20);     (* heading 270° = left → moves -x *)
    `);
    expect(r.gfx[0]).toEqual({ type: 'line', x1: 128, y1: 128, x2: 148, y2: 128 });
    expect(r.gfx[1]).toEqual({ type: 'line', x1: 128, y1: 128, x2: 108, y2: 128 });
  });

  test('inspectors expose current state', () => {
    const r = run(`
      ВПЕРЕД(40);
      НАПРАВО(90);
      ? ЧЕРТЕЖНИК_X(), ЧЕРТЕЖНИК_Y(), ЧЕРТЕЖНИК_КУРС();
    `);
    expect(r.out).toBe(' 128 88 90\n');
  });
});

describe('ОБЛ', () => {
  const draw = (src: string, size = 8): string[] => {
    const picture = new Picture(size, size);
    for (const ev of run(src).gfx) picture.draw(ev);
    return Array.from({ length: size }, (_, y) =>
      [...picture.pixels.subarray(y * size, (y + 1) * size)].map((c) => c === 15 ? '.' : c.toString(16)).join(''));
  };

  test('fills up to lines of another colour, inside or outside', () => {
    expect(draw('ПРЯМ(1, 1, 5, 4); ЦВЕТ(3); ОБЛ(3, 3);')).toEqual(
      ['........', '.00000..', '.03330..', '.03330..', '.00000..', '........', '........', '........']);
    expect(draw('ПРЯМ(1, 1, 5, 4); ЦВЕТ(3); ОБЛ(0, 0);')).toEqual(
      ['33333333', '30000033', '30...033', '30...033', '30000033', '33333333', '33333333', '33333333']);
  });

  test('does not pass between the pixels of a sloping line or an arc', () => {
    expect(draw('ЛИН(0, 7, 7, 0); ЦВЕТ(1); ОБЛ(0, 0);')).toEqual(
      ['11111110', '1111110.', '111110..', '11110...', '1110....', '110.....', '10......', '0.......']);
    for (let r = 2; r < 60; r++) {
      expect(draw(`ДУГА(64, 64, ${r}, ${r}, 0, 360); ЦВЕТ(1); ОБЛ(64, 64);`, 128)[0]).toBe('.'.repeat(128));
    }
  });

  test('fills the area the point is in: a line itself, or one that turns corners', () => {
    expect(draw('ЛИН(0, 2, 7, 2); ЦВЕТ(4); ОБЛ(5, 2);')[2]).toBe('44444444');
    const maze = 'ЛИН(1, 0, 1, 6); ЛИН(3, 1, 3, 7); ЛИН(5, 0, 5, 6); ЦВЕТ(2); ОБЛ(0, 0);';
    expect(draw(maze).join('')).not.toContain('.');
  });

  test('a point off the canvas or already of that colour changes nothing; МТБ and ОТСЧЕТ apply', () => {
    expect(draw('ЦВЕТ(1); ОБЛ(-1, 3); ОБЛ(3, 8); ЦВЕТ(15); ОБЛ(3, 3);').join('')).toBe('.'.repeat(64));
    expect(draw('ОТСЧЕТ(2, 2); МТБ(2, 2); ПРЯМ(0, 0, 2, 2); ЦВЕТ(1); ОБЛ(1, 1);')[4]).toBe('..01110.');
  });

  test('a drawing with ОБЛ is saved as pixels', () => {
    const svg = eventsToSvg(run('ПРЯМ(1, 1, 5, 4); ЦВЕТ(1); ОБЛ(3, 3);').gfx);
    expect(svg).toContain('<path fill="#d93c29" d="M2 2h3v1h-3zM2 3h3v1h-3z"/>');
    expect(svg).not.toContain('<line');
  });

  test('a line is the same there and back, and far ends are clipped', () => {
    expect(draw('ЛИН(0, 1, 7, 6);')).toEqual(draw('ЛИН(7, 6, 0, 1);'));
    expect(draw('ЛИН(-1000000000, 3, 1000000000, 3);')[3]).toBe('00000000');
    expect(draw('ТЧК(2, 1);')[1]).toBe('..0.....');
  });
});

describe('text and symbols on a drawing', () => {
  const plain = '6, 0, 1, 0, 0, -1, 1, 1';
  const picture = (src: string): string[] => {
    const pixels = Array.from({ length: 256 }, () => Array<string>(256).fill('.'));
    for (const [, d] of eventsToSvg(run(src).gfx).matchAll(/<path fill="(?!#ffffff)[^"]*" d="([^"]*)"/g)) {
      for (const m of d!.matchAll(/M(-?\d+) (-?\d+)h(\d+)v(\d+)/g)) {
        const [x, y, w, h] = m.slice(1).map(Number) as [number, number, number, number];
        for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (pixels[j]?.[i]) pixels[j]![i] = '#';
      }
    }
    return pixels.map((row) => row.join(''));
  };
  const at = (rows: string[], x: number, y: number, w: number, h: number): string[] =>
    rows.slice(y, y + h).map((row) => row.slice(x, x + w));

  const L = ['......', '#.....', '#.....', '#.....', '#.....', '#.....', '####..', '......'];

  test('ТКС: the first two numbers are the bottom left dot', () => {
    expect(at(picture(`ТКС(10, 20, ${plain}, 0, 255, "L");`), 10, 13, 6, 8)).toEqual(L);
  });

  test('ТКС: steps turn, mirror and stretch the text', () => {
    expect(at(picture('ТКС(10, 13, 6, 0, 1, 0, 0, 1, 1, 1, 0, 255, "L");'), 10, 13, 6, 8)).toEqual(L.toReversed());
    const big = at(picture('ТКС(10, 40, 12, 0, 2, 0, 0, -2, 2, 2, 0, 255, "L");'), 10, 26, 12, 16);
    expect(big).toEqual(L.flatMap((row) => { const wide = row.replace(/./g, '$&$&'); return [wide, wide]; }));
  });

  test('ТКС: the background fills the rest, and 255 draws nothing', () => {
    expect(at(picture(`ТКС(10, 20, ${plain}, 1, 4, "L");`), 10, 13, 6, 8).join('')).toBe('#'.repeat(48));
    expect(picture(`ТКС(10, 20, ${plain}, 255, 255, "L");`).join('')).not.toContain('#');
  });

  test('ТКС takes numbers, and rejects a wrong colour or kind', () => {
    expect(run(`ТКС(0, 0, ${plain}, 0, 255, 42);`).gfx[0]).toMatchObject({ type: 'text', text: '42', background: null });
    expect(() => run(`ТКС(0, 0, ${plain}, 16, 255, "а");`)).toThrow('ТКС: цвет 16');
    expect(() => run(`ТКС(0, 0, ${plain}, 0, 255, <1>);`)).toThrow('ТКС ожидает текст или число');
  });

  test('СИМРИС fills the cells a line passes, until it is given an empty text', () => {
    const rows = picture('СИМРИС("L"); ЛИН(0, 0, 23, 0); СИМРИС(""); ЛИН(0, 100, 50, 100);');
    expect(at(rows, 0, 0, 24, 8)).toEqual(L.map((row) => `.${row}.`.repeat(3)));
    expect(rows.slice(8).join('')).not.toContain('#');
  });

  test('СИМРИС: a cell holds one symbol, and far ends are clipped', () => {
    expect(run('СИМРИС("L"); ЛИН(-1000000000, 5, 1000000000, 5);').gfx).toHaveLength(2);
    expect(at(picture('СИМРИС("L"); ЛИН(-1000000000, 5, 1000000000, 5);'), 0, 0, 256, 8)).toEqual(L.map((row) => `.${row}.`.repeat(32)));
    expect(() => run('СИМРИС("аб");')).toThrow('СИМРИС ожидает текст из одной литеры или пустой');
  });

  const arc = (args: string): string[] => at(picture(`ДУГА(${args});`), 0, 0, 7, 7);
  const RIGHT = ['...##..', '.....#.', '......#', '......#', '......#', '.....#.', '...##..'];

  test('ДУГА goes anticlockwise, past 360° if need be', () => {
    expect(arc('3, 3, 3, 3, 0, 360')).toEqual(['..###..', '.#...#.', '#.....#', '#.....#', '#.....#', '.#...#.', '..###..']);
    expect(arc('3, 3, 3, 3, 0, 90')).toEqual([...RIGHT.slice(0, 4), ...Array(3).fill('.......')]);
    for (const angles of ['-90, 90', '270, 90', '270, 450', '-90.0, 90.0']) expect(arc(`3, 3, 3, 3, ${angles}`)).toEqual(RIGHT);
    expect(arc('3, 3, 3, 3, 90, 0').join('').match(/#/g)!.length).toBeGreaterThan(8);
  });

  test('ДУГА: a whole turn, a point, and an ellipse without a height', () => {
    const circle = arc('3, 3, 3, 3, 0, 360');
    for (const angles of ['360, 0', '45, 405', '0, 1000']) expect(arc(`3, 3, 3, 3, ${angles}`)).toEqual(circle);
    expect(arc('3, 3, 3, 3, 90, 90').join('\n')).toBe(['...#...', ...Array(6).fill('.......')].join('\n'));
    expect(arc('3, 3, 3, 0, 0, 360')[3]).toBe('#######');
    expect(arc('3, 3, 0, 0, 0, 360').join('').match(/#/g)).toHaveLength(1);
  });

  test('ДУГА follows МТБ and ОТСЧЕТ; 90° stays up, 0° is where X grows', () => {
    const shape = (setup: string): string[] => at(picture(`ОТСЧЕТ(3, 3); ${setup} ДУГА(0, 0, 3, 3, -90, 90);`), 0, 0, 7, 7);
    expect(shape('МТБ(1, 1);')).toEqual(RIGHT);
    expect(shape('МТБ(1, -1);')).toEqual(RIGHT);
    expect(shape('МТБ(-1, 1);')).toEqual(RIGHT.map((row) => [...row].reverse().join('')));
  });

  test('ДУГА with СИМРИС, a huge radius, and wrong arguments', () => {
    expect(at(picture('СИМРИС("L"); ДУГА(4, 4, 1, 1, 0, 360);'), 0, 0, 8, 8)).toEqual(L.map((row) => `.${row}.`));
    expect(picture('ДУГА(0, 1000000000, 1000000000, 1000000000, 0, 360);')[0]).toBe('#'.repeat(256));
    expect(() => run('ДУГА(1, 1, -5, 5, 0, 90);')).toThrow('ДУГА: радиус не может быть отрицательным (получено: -5)');
    expect(() => run('ДУГА(1, 1, 5, 5, "а", 90);')).toThrow('ДУГА');
  });

  test('every letter has a shape of its own', () => {
    const letters = [...'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдеёжзийклмнопрстуфхцчшщъыьэюя'];
    expect(new Set(letters.map((c) => glyph(c).join())).size).toBe(letters.length);
    expect(glyph('漢')).toEqual(glyph('字')); // an empty box
  });
});
