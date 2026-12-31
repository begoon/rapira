/**
 * Step debugger (§6). The interpreter calls `Host.debug` when it pauses, at
 * СТОП or after ШАГ, and acts on what it returns. Hosts share the command
 * language below and differ only in where commands come from.
 */

import type { Pos } from './errors.ts';
import { normalize } from './keywords.ts';
import { display, type RValue } from './values.ts';

export type DebugAction =
  | 'run'    // ПУСК: carry on to the next СТОП
  | 'step'   // ШАГ: execute up to the next line
  | 'quit';  // ВЫХОД: abandon the program

export interface DebugName { name: string; value: RValue; local: boolean }

/** A paused program. The statement at `pos` has not been executed yet. */
export interface DebugSession {
  pos: Pos;
  /** Routines being executed, innermost first; empty at top level. */
  calls: string[];
  /** Local names, then global ones, without routines. */
  names(): DebugName[];
  /** Execute statements in the paused scope. Error positions count from `firstLine`. */
  execute(source: string, firstLine: number): void;
}

/** Obey one command: a debugger word, or statements to execute in the paused program. */
export function debugCommand(session: DebugSession, text: string, firstLine: number): DebugAction | null {
  switch (normalize(text.replace(/[\s;]+$/, '').trim())) {
    case 'ПУСК':  return 'run';
    case 'ШАГ':   return 'step';
    case 'ВЫХОД': return 'quit';
  }
  session.execute(text, firstLine);
  return null;
}

/** `ВНУТР ← ВНЕШ`, shortened for deep recursion; empty at top level. */
export function describeCalls(calls: string[], more = (n: number): string => `ещё ${n}`): string {
  const SHOWN = 4;
  const rest = calls.length - SHOWN;
  return calls.slice(0, SHOWN).join(' ← ') + (rest > 0 ? ` ← … (${more(rest)})` : '');
}

/** A value as it would be written in a program, so that "1" and 1 differ. */
export function literal(v: RValue, maxLength = 200): string {
  const full = write(v);
  return full.length > maxLength ? `${full.slice(0, maxLength)}…` : full;
}

function write(v: RValue): string {
  switch (v.kind) {
    case 'text':   return `"${v.value.replaceAll('"', '""')}"`;
    case 'tuple':  return `<${v.items.map(write).join(', ')}>`;
    case 'set':    return `<*${v.items.map(write).join(', ')}*>`;
    case 'record': return `<¤ ${[...v.fields].map(([k, x]) => `${k}: ${write(x)}`).join(', ')} ¤>`;
    default:       return display(v);
  }
}
