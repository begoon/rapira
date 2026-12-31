/**
 * Interpreter host for the playground worker. Output and graphics are sent to
 * the page while the program runs, so stopping it keeps what it produced.
 */

import { RuntimeError } from '../../src/errors.ts';
import type { GfxEvent, GraphicsSink } from '../../src/graphics.ts';
import type { Host } from '../../src/interpreter.ts';

export interface Progress { output: string; gfx: GfxEvent[] }

/** Send at once this many times, then at most once per interval. A program that
 *  prints a little and then hangs shows everything; one that prints in a tight
 *  loop doesn't flood the page. */
const IMMEDIATE_SENDS = 1000;
const SEND_INTERVAL_MS = 50;

/** Beyond these an endless loop would exhaust the tab's memory. */
const MAX_OUTPUT_CHARS = 1_000_000;
const MAX_GFX_EVENTS = 200_000;

export class PlaygroundHost implements Host {
  // No `fs`: file operations throw cleanly via the interpreter's requireFs check.
  readonly gfx: GraphicsSink = { emit: (event) => this.draw(event) };
  /** The program asked for more input than there was. */
  inputExhausted = false;

  private pending: Progress = { output: '', gfx: [] };
  private outputChars = 0;
  private gfxEvents = 0;
  private sends = 0;
  private lastSend = 0;

  constructor(
    private readonly input: string[],
    private readonly send: (progress: Progress) => void,
  ) {}

  write(s: string): void {
    this.outputChars += s.length;
    if (this.outputChars > MAX_OUTPUT_CHARS) {
      throw new RuntimeError('Слишком много вывода, программа остановлена');
    }
    this.pending.output += s;
    this.sendSoon();
  }

  writeln(): void { this.write('\n'); }

  /** Input is echoed, so the output reads like a terminal session. */
  readLine(): string | null {
    const line = this.input.shift();
    if (line === undefined) {
      this.inputExhausted = true;
      return null;
    }
    this.write(`${line}\n`);
    return line;
  }

  pause(ms: number): void {
    this.flush();
    if (ms > 0) Atomics.wait(new Int32Array(sharedBuffer()), 0, 0, ms);
  }

  flush(): void {
    if (this.pending.output === '' && this.pending.gfx.length === 0) return;
    this.send(this.pending);
    this.pending = { output: '', gfx: [] };
    this.sends++;
    this.lastSend = performance.now();
  }

  private draw(event: GfxEvent): void {
    if (++this.gfxEvents > MAX_GFX_EVENTS) {
      throw new RuntimeError('Слишком много графики, программа остановлена');
    }
    this.pending.gfx.push(event);
    this.sendSoon();
  }

  private sendSoon(): void {
    if (this.sends < IMMEDIATE_SENDS || performance.now() - this.lastSend >= SEND_INTERVAL_MS) this.flush();
  }
}

/** Shared memory for Atomics.wait. Browsers hide the SharedArrayBuffer constructor
 *  on pages without cross-origin isolation headers, which GitHub Pages can't send;
 *  WebAssembly memory still provides one. */
function sharedBuffer(): SharedArrayBuffer {
  if (typeof SharedArrayBuffer !== 'undefined') return new SharedArrayBuffer(4);
  return new WebAssembly.Memory({ initial: 1, maximum: 1, shared: true }).buffer as unknown as SharedArrayBuffer;
}

/** Split the input box into lines; a final newline doesn't add an empty one. */
export function inputLines(text: string): string[] {
  if (text === '') return [];
  return text.replace(/\n$/, '').split('\n');
}
