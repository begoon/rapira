/**
 * Interpreter host for the playground worker. Output and graphics are sent to
 * the page while the program runs, so stopping it keeps what it produced.
 */

import { debugCommand, literal, type DebugAction, type DebugSession } from '../../src/debug.ts';
import { RapiraError, RuntimeError } from '../../src/errors.ts';
import { BEEP, isSound, type GfxEvent, type GraphicsSink, type SoundEvent } from '../../src/graphics.ts';
import type { Host } from '../../src/interpreter.ts';
import { msg, type Lang } from '../../src/messages.ts';

/**
 * The worker can't wait for the page (that needs shared memory, see
 * `sharedBuffer`), so a pause ends the run. To go on, the page starts the same
 * run again with one more command: the replay obeys the earlier commands, gets
 * to the same pause, and carries on from there. Hence `seed`: everything a
 * program can observe must be the same every time.
 */
export interface DebugScript { commands: string[]; seed: number }

export interface PausedState {
  line: number;
  calls: string[];
  names: { name: string; value: string; local: boolean }[];
}

/** Thrown to end a run at a pause that has no command yet. */
export class Paused {
  constructor(readonly state: PausedState) {}
}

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
  readonly gfx: GraphicsSink = { emit: (event) => isSound(event) ? this.play(event) : this.draw(event) };
  /** The program asked for more input than there was. */
  inputExhausted = false;
  /** The program made a sound in a run that is not to be heard. */
  soundSkipped = false;

  private pending: Progress = { output: '', gfx: [] };
  private outputChars = 0;
  private gfxEvents = 0;
  private sends = 0;
  private lastSend = 0;

  private readonly commands: string[];
  readonly random: () => number;

  constructor(
    private readonly input: string[],
    private readonly send: (progress: Progress) => void,
    script: DebugScript = { commands: [], seed: 0 },
    private readonly lang: Lang = 'ru',
    private readonly sound = false,
  ) {
    this.commands = [...script.commands];
    this.random = seededRandom(script.seed);
  }

  debug(session: DebugSession): DebugAction {
    for (;;) {
      const command = this.commands.shift();
      if (command === undefined) {
        throw new Paused({
          line: session.pos.line,
          calls: session.calls,
          names: session.names().map(({ name, value, local }) => ({ name, value: literal(value), local })),
        });
      }
      try {
        const action = debugCommand(session, command, 1);
        if (action) return action;
      } catch (e) {
        if (!(e instanceof RapiraError)) throw e;
        this.write(`${msg.debugger[this.lang]}: ${e.text[this.lang]}\n`);
      }
    }
  }

  write(s: string): void {
    this.outputChars += s.length;
    if (this.outputChars > MAX_OUTPUT_CHARS) {
      throw new RuntimeError(msg.tooMuchOutput);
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
    if (this.commands.length > 0) return; // replaying: the user has already waited
    this.sleep(ms);
  }

  /** A sound holds the program up while it lasts, so that the notes of a melody
   *  and the drawing between them come in order. */
  private play(event: SoundEvent): void {
    if (this.commands.length > 0) return; // replaying: it has been heard
    if (!this.sound) {
      this.soundSkipped = true;
      return;
    }
    this.draw(event);
    this.sleep(event.type === 'beep' ? BEEP.durationMs : event.durationMs);
  }

  private sleep(ms: number): void {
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
      throw new RuntimeError(msg.tooManyGraphics);
    }
    this.pending.gfx.push(event);
    this.sendSoon();
  }

  private sendSoon(): void {
    if (this.sends < IMMEDIATE_SENDS || performance.now() - this.lastSend >= SEND_INTERVAL_MS) this.flush();
  }
}

/** Mulberry32: small, and good enough for ДСЧ. */
function seededRandom(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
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
