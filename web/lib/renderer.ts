/** Render a GfxEvent stream onto an HTMLCanvasElement, in as many pieces as it arrives. */

import { AGAT_PALETTE, type GfxEvent } from '../../src/graphics.ts';
import { Picture } from '../../src/picture.ts';

/** The palette as the bytes R, G, B, A of a canvas pixel, read as one number. */
const COLOURS = AGAT_PALETTE.map((rgb) => new Uint32Array(new Uint8Array([...rgb, 255]).buffer)[0]!);

/** Clear the canvas and return a function that draws the next events of one run. */
export function startRendering(canvas: HTMLCanvasElement): (events: ReadonlyArray<GfxEvent>) => void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  const picture = new Picture(canvas.width, canvas.height);
  const image = ctx.createImageData(canvas.width, canvas.height);
  const target = new Uint32Array(image.data.buffer);

  const show = (): void => {
    for (let i = 0; i < target.length; i++) target[i] = COLOURS[picture.pixels[i]!]!;
    ctx.putImageData(image, 0, 0);
  };
  show();

  return (events) => {
    if (events.length === 0) return;
    for (const ev of events) picture.draw(ev);
    show();
  };
}
