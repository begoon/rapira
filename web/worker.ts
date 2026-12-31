/**
 * Web Worker: runs the Rapira interpreter off the UI thread.
 *
 * Protocol — the page sends one `run`; the worker answers `start`, `warnings`
 * once the program is parsed, any number of `progress` messages, then `done`, `error` or `paused`. To cancel, the page
 * terminates this worker and spawns a fresh one.
 */

import { tokenize } from '../src/lexer.ts';
import { parse } from '../src/parser.ts';
import { unsetNames } from '../src/check.ts';
import { Interpreter } from '../src/interpreter.ts';
import { RapiraError, errorText } from '../src/errors.ts';
import type { Lang } from '../src/messages.ts';
import { Paused, PlaygroundHost, type DebugScript, type PausedState, type Progress } from './lib/playground-host.ts';

export type WorkerIn  = { kind: 'run'; lang: Lang; source: string; input: string[]; sound: boolean; debug: DebugScript & { pauseAtStart: boolean } };
export type WorkerOut =
  | { kind: 'start' }
  | { kind: 'warnings'; warnings: { line: number; col: number; message: string }[] }
  | ({ kind: 'progress' } & Progress)
  | ({ kind: 'paused' } & PausedState)
  | { kind: 'done';  durationMs: number; inputExhausted: boolean; soundSkipped: boolean }
  | { kind: 'error'; message: string; line?: number; col?: number; inputExhausted: boolean };

const post = (msg: WorkerOut): void => (self as unknown as Worker).postMessage(msg);

self.onmessage = (e: MessageEvent<WorkerIn>): void => {
  if (e.data.kind !== 'run') return;
  const t0 = performance.now();
  const host = new PlaygroundHost(e.data.input, (progress) => post({ kind: 'progress', ...progress }), e.data.debug, e.data.lang, e.data.sound);
  post({ kind: 'start' });
  try {
    const interp = new Interpreter(host);
    if (e.data.debug.pauseAtStart) interp.pauseAtStart();
    const program = parse(tokenize(e.data.source));
    post({
      kind: 'warnings',
      warnings: unsetNames(program, (name) => interp.isBuiltIn(name))
        .map(({ text, pos }) => ({ line: pos.line, col: pos.col, message: text[e.data.lang] })),
    });
    interp.run(program);
    host.flush();
    post({
      kind: 'done',
      durationMs: Math.round(performance.now() - t0),
      inputExhausted: host.inputExhausted,
      soundSkipped: host.soundSkipped,
    });
  } catch (err) {
    host.flush();
    if (err instanceof Paused) {
      post({ kind: 'paused', ...err.state });
      return;
    }
    const pos = err instanceof RapiraError ? err.pos : undefined;
    post({
      kind: 'error',
      message: errorText(err)[e.data.lang],
      ...(pos ? { line: pos.line, col: pos.col } : {}),
      inputExhausted: host.inputExhausted,
    });
  }
};
