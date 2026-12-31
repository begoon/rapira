/**
 * Render a GfxEvent stream onto an HTMLCanvasElement, in as many pieces as it arrives. Mirrors the
 * semantics of cli/svg.ts (origin/scale state machine, palette
 * mapping) so the playground and CLI render the same picture.
 */

import type { GfxEvent } from '../../src/graphics.ts';
import { AGAT_PALETTE } from '../../src/graphics.ts';
import { arcPixels, cellsOf, lineCells, rectCells, symbolDots, textDots, type Box } from '../../src/raster.ts';

interface State {
  stroke: string;
  fill: string;
  originX: number;
  originY: number;
  scaleX: number;
  scaleY: number;
  symbol: string;
}

/** Clear the canvas and return a function that draws the next events of one run. */
export function startRendering(canvas: HTMLCanvasElement): (events: ReadonlyArray<GfxEvent>) => void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  ctx.imageSmoothingEnabled = false;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const s: State = { stroke: '#000000', fill: '#000000', originX: 0, originY: 0, scaleX: 1, scaleY: 1, symbol: '' };
  const tx = (x: number): number => Math.round(s.originX + x * s.scaleX) + 0.5;
  const ty = (y: number): number => Math.round(s.originY + y * s.scaleY) + 0.5;

  const { width, height } = canvas;
  const px = (x: number): number => Math.round(s.originX + x * s.scaleX);
  const py = (y: number): number => Math.round(s.originY + y * s.scaleY);
  const boxes = (all: Box[], colour: string): void => {
    ctx.fillStyle = colour;
    for (const b of all) ctx.fillRect(b.x, b.y, b.w, b.h);
  };
  const drawCells = (cells: Box[]): void => {
    boxes(cells, '#ffffff');
    boxes(cells.flatMap((cell) => symbolDots(s.symbol, cell)), s.fill);
  };

  return (events) => {
    for (const ev of events) {
      switch (ev.type) {
        case 'clear':
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          break;
        case 'color':
          s.stroke = paletteHex(ev.index);
          s.fill = s.stroke;
          ctx.strokeStyle = s.stroke;
          ctx.fillStyle = s.fill;
          break;
        case 'point':
          if (s.symbol) { drawCells(lineCells(px(ev.x), py(ev.y), px(ev.x), py(ev.y), width, height)); break; }
          ctx.fillStyle = s.fill;
          ctx.fillRect(Math.round(s.originX + ev.x * s.scaleX), Math.round(s.originY + ev.y * s.scaleY), 1, 1);
          break;
        case 'line': {
          if (s.symbol) { drawCells(lineCells(px(ev.x1), py(ev.y1), px(ev.x2), py(ev.y2), width, height)); break; }
          ctx.strokeStyle = s.stroke;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(tx(ev.x1), ty(ev.y1));
          ctx.lineTo(tx(ev.x2), ty(ev.y2));
          ctx.stroke();
          break;
        }
        case 'rect': {
          const x1 = Math.round(s.originX + ev.x1 * s.scaleX);
          const y1 = Math.round(s.originY + ev.y1 * s.scaleY);
          const x2 = Math.round(s.originX + ev.x2 * s.scaleX);
          const y2 = Math.round(s.originY + ev.y2 * s.scaleY);
          if (s.symbol) { drawCells(rectCells(x1, y1, x2, y2, width, height)); break; }
          const x = Math.min(x1, x2), y = Math.min(y1, y2);
          const w = Math.abs(x2 - x1), h = Math.abs(y2 - y1);
          ctx.strokeStyle = s.stroke;
          ctx.lineWidth = 1;
          ctx.strokeRect(x + 0.5, y + 0.5, w, h);
          break;
        }
        case 'arc': {
          // Negative scales turn the axes round. 90° stays up, and 0° points where x grows.
          const mirrored = s.scaleX < 0;
          const pixels = arcPixels({
            x: px(ev.x), y: py(ev.y),
            rx: Math.round(ev.rx * Math.abs(s.scaleX)), ry: Math.round(ev.ry * Math.abs(s.scaleY)),
            from: mirrored ? 180 - ev.to : ev.from, to: mirrored ? 180 - ev.from : ev.to,
          }, width, height);
          if (s.symbol) drawCells(cellsOf(pixels));
          else boxes(pixels, s.fill);
          break;
        }
        case 'fill':
          ctx.fillStyle = s.fill;
          ctx.fillRect(Math.round(s.originX + ev.x * s.scaleX), Math.round(s.originY + ev.y * s.scaleY), 2, 2);
          break;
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
          const dots = textDots(ev, width, height, (x, y) => [px(x), py(y)]);
          if (ev.background !== null) boxes(dots.background, paletteHex(ev.background));
          if (ev.ink !== null) boxes(dots.ink, paletteHex(ev.ink));
          break;
        }
        case 'window':
        case 'cursor':
          // no visual effect in this renderer
          break;
      }
    }
  };
}

function paletteHex(i: number): string {
  const idx = Math.max(0, Math.min(15, i | 0));
  const [r, g, b] = AGAT_PALETTE[idx]!;
  return `rgb(${r}, ${g}, ${b})`;
}
