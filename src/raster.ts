/**
 * What lines, ДУГА, ТКС and drawing with a symbol (СИМРИС) come to in pixels. Shared by
 * the SVG renderer and `Picture`, so that they draw the same.
 */

import { GLYPH_HEIGHT, GLYPH_WIDTH, glyph } from './font.ts';
import type { ArcEvent, TextEvent } from './graphics.ts';

export interface Box { x: number; y: number; w: number; h: number }

/** Drawing with a symbol fills cells of this size, 32 × 32 on the canvas, as in the Agat's mode ГЦС. */
const CELL = 8;

/** Is this dot of the symbol's 6 × 8 matrix part of it? Rows are counted from the bottom, as in ТКС. */
function isInk(rows: number[], column: number, row: number): boolean {
  return ((rows[GLYPH_HEIGHT - 1 - row]! >> (4 - column)) & 1) === 1; // column 5 is never set
}

/** The dots of a text, by the formula of the programmer's manual (§5.9.3.3). `toPixel`
 *  applies origin and scale; dots off the canvas are left out. */
export function textDots(
  e: TextEvent, width: number, height: number, toPixel: (x: number, y: number) => [number, number],
): { ink: Box[]; background: Box[] } {
  const ink: Box[] = [], background: Box[] = [];
  if (e.dotWidth <= 0 || e.dotHeight <= 0) return { ink, background };
  let n = 0;
  for (const symbol of e.text) {
    const rows = glyph(symbol);
    for (let row = 0; row < GLYPH_HEIGHT; row++) {
      for (let column = 0; column < GLYPH_WIDTH; column++) {
        const [x, y] = toPixel(
          e.x + n * e.stepX + column * e.columnX + row * e.rowX,
          e.y + n * e.stepY + column * e.columnY + row * e.rowY,
        );
        if (x >= width || y >= height || x + e.dotWidth <= 0 || y + e.dotHeight <= 0) continue;
        (isInk(rows, column, row) ? ink : background).push({ x, y, w: e.dotWidth, h: e.dotHeight });
      }
    }
    n++;
  }
  return { ink, background };
}

/** The part of a line that is on the canvas, as shares of its length (Liang–Barsky); null if none. */
function clip(x1: number, y1: number, x2: number, y2: number, width: number, height: number): [number, number] | null {
  const dx = x2 - x1, dy = y2 - y1;
  let from = 0, to = 1;
  for (const [step, room] of [[-dx, x1], [dx, width - 1 - x1], [-dy, y1], [dy, height - 1 - y1]] as const) {
    if (step === 0) {
      if (room < 0) return null;
    } else if (step < 0) {
      from = Math.max(from, room / step);
    } else {
      to = Math.min(to, room / step);
    }
  }
  return from <= to ? [from, to] : null;
}

/** Give `plot` each pixel of a line that is on the canvas. */
export function linePixels(
  x1: number, y1: number, x2: number, y2: number, width: number, height: number, plot: (x: number, y: number) => void,
): void {
  const steep = Math.abs(y2 - y1) > Math.abs(x2 - x1);
  // Along the longer side, always the same way round, so that ЛИН there and back is one line.
  let [a1, b1, a2, b2] = steep ? [y1, x1, y2, x2] : [x1, y1, x2, y2];
  if (a1 > a2) [a1, b1, a2, b2] = [a2, b2, a1, b1];
  const [length, breadth] = steep ? [height, width] : [width, height];
  const slope = a1 === a2 ? 0 : (b2 - b1) / (a2 - a1);
  for (let a = Math.max(a1, 0); a <= Math.min(a2, length - 1); a++) {
    const b = Math.round(b1 + (a - a1) * slope);
    if (b < 0 || b >= breadth) continue;
    if (steep) plot(b, a);
    else plot(a, b);
  }
}

/** The cells a line between two pixels goes through. */
export function lineCells(x1: number, y1: number, x2: number, y2: number, width: number, height: number): Box[] {
  const part = clip(x1, y1, x2, y2, width, height); // the ends may be very far away
  if (!part) return [];
  const [from, to] = part;
  const dx = x2 - x1, dy = y2 - y1;
  const cell = (at: number, step: number, t: number): number => Math.floor(Math.round(at + step * t) / CELL);
  const ax = cell(x1, dx, from), ay = cell(y1, dy, from);
  const bx = cell(x1, dx, to), by = cell(y1, dy, to);
  const steps = Math.max(Math.abs(bx - ax), Math.abs(by - ay));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = steps === 0 ? 0 : i / steps;
    return { x: Math.round(ax + (bx - ax) * t) * CELL, y: Math.round(ay + (by - ay) * t) * CELL, w: CELL, h: CELL };
  });
}

export function rectCells(x1: number, y1: number, x2: number, y2: number, width: number, height: number): Box[] {
  return [[x1, y1, x2, y1], [x2, y1, x2, y2], [x2, y2, x1, y2], [x1, y2, x1, y1]]
    .flatMap(([ax, ay, bx, by]) => lineCells(ax!, ay!, bx!, by!, width, height));
}

const mod360 = (degrees: number): number => ((degrees % 360) + 360) % 360;

/** The pixels of an arc, one box each. `x`, `y` and the radii of `arc` are in pixels already.
 *  A full turn or more is the whole ellipse; if the end is behind the start, the arc goes on past 360°. */
export function arcPixels(arc: Omit<ArcEvent, 'type'>, width: number, height: number): Box[] {
  const { x: cx, y: cy, rx, ry, from, to } = arc;
  const turn = to - from;
  const sweep = turn >= 360 ? 360 : turn !== 0 && mod360(turn) === 0 ? 360 : mod360(turn);
  const pixels = new Map<number, Box>();
  // Offsets from the centre, `up` against the y axis.
  const plot = (right: number, up: number): void => {
    const x = cx + Math.sign(right) * Math.round(Math.abs(right));
    const y = cy - Math.sign(up) * Math.round(Math.abs(up));
    if (x >= 0 && y >= 0 && x < width && y < height) pixels.set(y * width + x, { x, y, w: 1, h: 1 });
  };
  const plotInside = (right: number, up: number): void => {
    const angle = (Math.atan2(up * rx, right * ry) * 180) / Math.PI;
    if (mod360(angle - from) <= sweep) plot(right, up);
  };
  for (const angle of [from, from + sweep]) {
    const radians = (angle * Math.PI) / 180;
    plot(rx * Math.cos(radians), ry * Math.sin(radians));
  }
  // Going through the canvas, not along the arc, keeps a huge radius cheap. Each column gives
  // the parts nearer to level and each row the steeper ones, with one step of overlap.
  if (rx > 0) {
    for (let x = 0; x < width; x++) {
      const right = x - cx;
      if (Math.abs(right) > rx) continue;
      const up = ry * Math.sqrt(1 - (right / rx) ** 2);
      if ((Math.abs(right) - 1) * ry * ry > up * rx * rx) continue;
      plotInside(right, up);
      plotInside(right, -up);
    }
  }
  if (ry > 0) {
    for (let y = 0; y < height; y++) {
      const up = cy - y;
      if (Math.abs(up) > ry) continue;
      const right = rx * Math.sqrt(1 - (up / ry) ** 2);
      if ((Math.abs(up) - 1) * rx * rx > right * ry * ry) continue;
      plotInside(right, up);
      plotInside(-right, up);
    }
  }
  return [...pixels.values()].sort((a, b) => a.y - b.y || a.x - b.x);
}

/** The cells that hold any of these pixels. */
export function cellsOf(pixels: Box[]): Box[] {
  const cells = new Map<string, Box>();
  for (const p of pixels) {
    const x = Math.floor(p.x / CELL) * CELL, y = Math.floor(p.y / CELL) * CELL;
    cells.set(`${x},${y}`, { x, y, w: CELL, h: CELL });
  }
  return [...cells.values()];
}

/** The symbol inside a cell, one pixel a dot. The cell itself is cleared first: it holds one symbol. */
export function symbolDots(symbol: string, cell: Box): Box[] {
  const rows = glyph(symbol);
  const dots: Box[] = [];
  for (let row = 0; row < GLYPH_HEIGHT; row++) {
    for (let column = 0; column < GLYPH_WIDTH; column++) {
      if (isInk(rows, column, row)) dots.push({ x: cell.x + 1 + column, y: cell.y + CELL - 1 - row, w: 1, h: 1 });
    }
  }
  return dots;
}
