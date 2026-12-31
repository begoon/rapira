/**
 * Render a captured GfxEvent stream as a standalone SVG document.
 *
 * Lines, rectangles and points are SVG shapes. ОБЛ depends on every pixel drawn before
 * it, so a drawing that uses it is written as pixels instead, one path for each colour.
 * `window` and `cursor` have no effect.
 */

import type { GfxEvent } from '../src/graphics.ts';
import { AGAT_PALETTE } from '../src/graphics.ts';
import { BACKGROUND, Picture } from '../src/picture.ts';
import { arcPixels, cellsOf, lineCells, rectCells, symbolDots, textDots, type Box } from '../src/raster.ts';

export interface SvgOptions {
  width?: number;
  height?: number;
}

interface State {
  stroke: string;
  fill: string;
  originX: number;
  originY: number;
  scaleX: number;
  scaleY: number;
  symbol: string;
}

export function eventsToSvg(events: ReadonlyArray<GfxEvent>, opts: SvgOptions = {}): string {
  const width = opts.width ?? 256;
  const height = opts.height ?? 256;
  const background = colourFromIndex(BACKGROUND);

  const s: State = { stroke: '#000000', fill: '#000000', originX: 0, originY: 0, scaleX: 1, scaleY: 1, symbol: '' };
  const elems: string[] = [];

  const tx = (x: number): number => Math.round(s.originX + x * s.scaleX);
  const ty = (y: number): number => Math.round(s.originY + y * s.scaleY);

  const boxes = (all: Box[], colour: string): void => {
    if (all.length === 0) return;
    const runs: Box[] = []; // neighbours in a row drawn as one, for a smaller file
    for (const b of all) {
      const last = runs.at(-1);
      if (last && last.y === b.y && last.h === b.h && last.x + last.w === b.x) last.w += b.w;
      else runs.push({ ...b });
    }
    elems.push(`<path fill="${colour}" d="${runs.map((b) => `M${b.x} ${b.y}h${b.w}v${b.h}h${-b.w}z`).join('')}"/>`);
  };
  const drawCells = (cells: Box[]): void => {
    boxes(cells, background);
    boxes(cells.flatMap((cell) => symbolDots(s.symbol, cell)), s.fill);
  };

  const svg = (): string => `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" shape-rendering="crispEdges">
<rect width="100%" height="100%" fill="${background}"/>
${elems.join('\n')}
</svg>
`;

  if (events.some((ev) => ev.type === 'fill')) {
    const picture = new Picture(width, height);
    for (const ev of events) picture.draw(ev);
    const byColour = new Map<number, Box[]>();
    picture.pixels.forEach((colour, i) => {
      if (colour === BACKGROUND) return;
      if (!byColour.has(colour)) byColour.set(colour, []);
      byColour.get(colour)!.push({ x: i % width, y: Math.floor(i / width), w: 1, h: 1 });
    });
    for (const [colour, all] of byColour) boxes(all, colourFromIndex(colour));
    return svg();
  }

  for (const ev of events) {
    switch (ev.type) {
      case 'clear':
        elems.length = 0;
        break;
      case 'color':
        s.stroke = colourFromIndex(ev.index);
        s.fill = s.stroke;
        break;
      case 'point':
        if (s.symbol) { drawCells(lineCells(tx(ev.x), ty(ev.y), tx(ev.x), ty(ev.y), width, height)); break; }
        elems.push(`<rect x="${tx(ev.x)}" y="${ty(ev.y)}" width="1" height="1" fill="${s.fill}"/>`);
        break;
      case 'line':
        if (s.symbol) { drawCells(lineCells(tx(ev.x1), ty(ev.y1), tx(ev.x2), ty(ev.y2), width, height)); break; }
        elems.push(`<line x1="${tx(ev.x1)}" y1="${ty(ev.y1)}" x2="${tx(ev.x2)}" y2="${ty(ev.y2)}" stroke="${s.stroke}" stroke-width="1"/>`);
        break;
      case 'rect': {
        const x1 = tx(ev.x1), y1 = ty(ev.y1), x2 = tx(ev.x2), y2 = ty(ev.y2);
        if (s.symbol) { drawCells(rectCells(x1, y1, x2, y2, width, height)); break; }
        const x = Math.min(x1, x2), y = Math.min(y1, y2);
        const w = Math.abs(x2 - x1), h = Math.abs(y2 - y1);
        elems.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" stroke="${s.stroke}" fill="none"/>`);
        break;
      }
      case 'arc': {
        // Negative scales turn the axes round. 90° stays up, and 0° points where x grows.
        const mirrored = s.scaleX < 0;
        const pixels = arcPixels({
          x: tx(ev.x), y: ty(ev.y),
          rx: Math.round(ev.rx * Math.abs(s.scaleX)), ry: Math.round(ev.ry * Math.abs(s.scaleY)),
          from: mirrored ? 180 - ev.to : ev.from, to: mirrored ? 180 - ev.from : ev.to,
        }, width, height);
        if (s.symbol) drawCells(cellsOf(pixels));
        else boxes(pixels, s.fill);
        break;
      }
      case 'origin':
        s.originX = ev.x; s.originY = ev.y;
        break;
      case 'scale':
        s.scaleX = ev.sx; s.scaleY = ev.sy;
        break;
      case 'symbol':
        s.symbol = ev.symbol;
        break;
      case 'text': {
        const dots = textDots(ev, width, height, (x, y) => [tx(x), ty(y)]);
        if (ev.background !== null) boxes(dots.background, colourFromIndex(ev.background));
        if (ev.ink !== null) boxes(dots.ink, colourFromIndex(ev.ink));
        break;
      }
      case 'window':
      case 'cursor':
        // No visual side-effect in this renderer.
        break;
    }
  }

  return svg();
}

function colourFromIndex(i: number): string {
  const c = AGAT_PALETTE[Math.max(0, Math.min(15, i | 0))]!;
  const [r, g, b] = c;
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

function hex(n: number): string { return n.toString(16).padStart(2, '0'); }
