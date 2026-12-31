/**
 * A drawing as pixels, each a palette index. The playground shows it as it is; the SVG
 * renderer needs it for ОБЛ, which has to know what has been drawn.
 */

import type { GfxEvent } from './graphics.ts';
import { arcPixels, cellsOf, lineCells, linePixels, rectCells, symbolDots, textDots, type Box } from './raster.ts';

/** What the canvas is before anything is drawn. */
export const BACKGROUND = 15;

export class Picture {
  readonly pixels: Uint8Array;

  private colour = 0;
  private originX = 0;
  private originY = 0;
  private scaleX = 1;
  private scaleY = 1;
  private symbol = '';

  constructor(readonly width: number, readonly height: number) {
    this.pixels = new Uint8Array(width * height).fill(BACKGROUND);
  }

  private x(x: number): number { return Math.round(this.originX + x * this.scaleX); }
  private y(y: number): number { return Math.round(this.originY + y * this.scaleY); }

  draw(ev: GfxEvent): void {
    const { width, height } = this;
    switch (ev.type) {
      case 'clear': this.pixels.fill(BACKGROUND); return;
      case 'color': this.colour = ev.index; return;
      case 'point': return this.line(this.x(ev.x), this.y(ev.y), this.x(ev.x), this.y(ev.y));
      case 'line':  return this.line(this.x(ev.x1), this.y(ev.y1), this.x(ev.x2), this.y(ev.y2));
      case 'rect': {
        const x1 = this.x(ev.x1), y1 = this.y(ev.y1), x2 = this.x(ev.x2), y2 = this.y(ev.y2);
        if (this.symbol) return this.cells(rectCells(x1, y1, x2, y2, width, height));
        this.line(x1, y1, x2, y1);
        this.line(x2, y1, x2, y2);
        this.line(x2, y2, x1, y2);
        this.line(x1, y2, x1, y1);
        return;
      }
      case 'arc': {
        // Negative scales turn the axes round. 90° stays up, and 0° points where x grows.
        const mirrored = this.scaleX < 0;
        const pixels = arcPixels({
          x: this.x(ev.x), y: this.y(ev.y),
          rx: Math.round(ev.rx * Math.abs(this.scaleX)), ry: Math.round(ev.ry * Math.abs(this.scaleY)),
          from: mirrored ? 180 - ev.to : ev.from, to: mirrored ? 180 - ev.from : ev.to,
        }, width, height);
        if (this.symbol) this.cells(cellsOf(pixels));
        else this.boxes(pixels, this.colour);
        return;
      }
      case 'fill':   return this.fill(this.x(ev.x), this.y(ev.y));
      case 'origin': this.originX = ev.x; this.originY = ev.y; return;
      case 'scale':  this.scaleX = ev.sx; this.scaleY = ev.sy; return;
      case 'symbol': this.symbol = ev.symbol; return;
      case 'text': {
        const dots = textDots(ev, width, height, (x, y) => [this.x(x), this.y(y)]);
        if (ev.background !== null) this.boxes(dots.background, ev.background);
        if (ev.ink !== null) this.boxes(dots.ink, ev.ink);
        return;
      }
      case 'window': case 'cursor': return; // no effect here
    }
  }

  private line(x1: number, y1: number, x2: number, y2: number): void {
    if (this.symbol) this.cells(lineCells(x1, y1, x2, y2, this.width, this.height));
    else linePixels(x1, y1, x2, y2, this.width, this.height, (x, y) => { this.pixels[y * this.width + x] = this.colour; });
  }

  private cells(cells: Box[]): void {
    this.boxes(cells, BACKGROUND);
    for (const cell of cells) this.boxes(symbolDots(this.symbol, cell), this.colour);
  }

  private boxes(boxes: Box[], colour: number): void {
    for (const b of boxes) {
      const left = Math.max(0, b.x), right = Math.min(this.width, b.x + b.w);
      const bottom = Math.min(this.height, b.y + b.h);
      for (let y = Math.max(0, b.y); y < bottom; y++) {
        if (left < right) this.pixels.fill(colour, y * this.width + left, y * this.width + right);
      }
    }
  }

  /** ОБЛ: the area of one colour around a pixel. It spreads up, down and sideways but
   *  not diagonally, so a line one pixel wide holds it. */
  private fill(startX: number, startY: number): void {
    const { width, height, pixels, colour } = this;
    if (startX < 0 || startY < 0 || startX >= width || startY >= height) return;
    const old = pixels[startY * width + startX];
    if (old === colour) return;
    const todo = [startY * width + startX];
    while (todo.length > 0) {
      const at = todo.pop()!;
      if (pixels[at] !== old) continue;
      const row = at - (at % width);
      let left = at, right = at;
      while (left > row && pixels[left - 1] === old) left--;
      while (right < row + width - 1 && pixels[right + 1] === old) right++;
      pixels.fill(colour, left, right + 1);
      for (const next of [-width, width]) {
        if (row + next < 0 || row + next >= pixels.length) continue;
        for (let i = left; i <= right; i++) {
          // One pixel of each run is enough: the whole run is found from it.
          if (pixels[i + next] === old && (i === left || pixels[i + next - 1] !== old)) todo.push(i + next);
        }
      }
    }
  }
}
