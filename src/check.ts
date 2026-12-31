/**
 * Warnings about a program before it runs. The language gives `.пусто` to a
 * name without a value (§2.4), so a misspelled name is not an error, and a
 * condition on it just takes the "no" branch. To stay clear of false alarms,
 * only names that nothing in the whole program could set are reported.
 */

import type { Expr, LValue, ProcDef, Program, Stmt } from './ast.ts';
import type { Pos } from './errors.ts';
import { TAKES_FILE } from './keywords.ts';
import { msg, type Message } from './messages.ts';

export interface Warning { text: Message; pos: Pos }

/** Names that are read but never given a value, each at its first use. */
export function unsetNames(program: Program, isBuiltIn: (name: string) => boolean): Warning[] {
  const set = new Set<string>();
  const reads = new Map<string, Pos>();
  const procs = new Map<string, ProcDef>();

  const read = (e: Expr): void => {
    switch (e.kind) {
      case 'Name': {
        const name = e.segments[0]!;
        if (e.segments.length === 1 && !reads.has(name)) reads.set(name, e.pos);
        return;
      }
      case 'TupleLit': case 'SetLit': e.items.forEach(read); return;
      case 'RecordLit': e.fields.forEach((f) => read(f.value)); return;
      case 'Index': read(e.obj); read(e.index); return;
      case 'Slice': read(e.obj); readAll(e.from, e.to); return;
      case 'Field': read(e.obj); return;
      case 'Call':  call(e.callee, e.args); return;
      case 'UnOp':  if (e.op !== 'at' || e.operand.kind !== 'Name') read(e.operand); return; // @Ф: a file's name
      case 'BinOp': read(e.left); read(e.right); return;
    }
  };
  const readAll = (...es: (Expr | null)[]): void => { for (const e of es) if (e) read(e); };

  const write = (target: LValue | Expr): void => {
    switch (target.kind) {
      case 'Name':  set.add(target.segments[0]!); return;
      case 'Index': write(target.obj); read(target.index); return;
      case 'Slice': write(target.obj); readAll(target.from, target.to); return;
      case 'Field': write(target.obj); return;
      default:      read(target);
    }
  };

  const call = (callee: Expr, args: Expr[]): void => {
    // Calling an unknown name is an error of its own, so the callee is not a read.
    const name = callee.kind === 'Name' ? callee.segments[0]! : null;
    if (name === null) read(callee);
    const proc = name === null ? undefined : procs.get(name);
    const known = proc !== undefined || (name !== null && isBuiltIn(name));
    args.forEach((arg, i) => {
      if (i === 0 && arg.kind === 'Name' && name !== null && TAKES_FILE.has(name)) return; // a file's name
      // A procedure held in a variable might set any of its arguments.
      const mode = known ? proc?.params[i]?.mode ?? 'in' : 'out';
      (mode === 'in' ? read : write)(arg);
    });
  };

  const findProcs = (body: Stmt[]): void => {
    for (const s of body) {
      if (s.kind !== 'ProcDef' && s.kind !== 'FuncDef') continue;
      if (s.kind === 'ProcDef') procs.set(s.name, s);
      findProcs(s.body);
    }
  };

  const walk = (body: Stmt[]): void => body.forEach((s) => {
    switch (s.kind) {
      case 'Assign':   read(s.value); write(s.target); return;
      case 'ProcCall': call(s.callee, s.args); return;
      case 'If':       read(s.cond); walk(s.then); walk(s.else ?? []); return;
      case 'Case':
        readAll(s.discriminant);
        for (const w of s.whens) { w.values.forEach(read); walk(w.body); }
        walk(s.else ?? []);
        return;
      case 'Loop': {
        const h = s.header;
        switch (h.kind) {
          case 'While':    read(h.cond); break;
          case 'Repeat':   read(h.count); break;
          case 'ForRange': set.add(h.varName); readAll(h.from, h.to, h.step); break;
          case 'ForIn':    set.add(h.varName); read(h.collection); break;
        }
        walk(s.body);
        return;
      }
      case 'Output':  for (const it of s.items) readAll(it.expr, it.width, it.precision); return;
      case 'Input':   s.targets.forEach(write); return;
      case 'Control': read(s.cond); return;
      case 'Trace': case 'Protect': for (const n of s.names ?? []) if (!reads.has(n.name)) reads.set(n.name, n.pos); return;
      case 'FileOpen':  read(s.path); set.add(s.handle); return;
      case 'FileErase': read(s.path); return;
      case 'FilePosition': read(s.handle); read(s.value); return;
      case 'ProcDef': case 'FuncDef':
        set.add(s.name);
        for (const p of s.params) set.add(p.name);
        for (const n of s.locals) set.add(n);
        walk(s.body);
        if (s.kind === 'FuncDef') read(s.result);
        return;
    }
  });

  findProcs(program.body);
  walk(program.body);

  return [...reads]
    .filter(([name]) => !set.has(name) && !isBuiltIn(name))
    .map(([name, pos]) => {
      const twin = [...set].find((other) => sameLook(name) === sameLook(other));
      const similar = twin ?? [...set].find((other) => oneEditApart(name, other));
      return { pos, text: msg.neverSet(name, similar ?? null, twin !== undefined) };
    })
    .sort((a, b) => a.pos.offset - b.pos.offset);
}

/** Latin letters replaced by the Russian ones that look the same. */
function sameLook(name: string): string {
  const LATIN = 'ABCEHKMOPTXY', RUSSIAN = 'АВСЕНКМОРТХУ';
  return name.replace(/[A-Z]/g, (c) => RUSSIAN[LATIN.indexOf(c)] ?? c);
}

/** One letter added, dropped, changed or swapped with its neighbour. Short names
 *  such as А and Б are all "one apart", so they don't count. */
function oneEditApart(a: string, b: string): boolean {
  if (Math.min(a.length, b.length) < 3 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [restA, restB] = [a.slice(i), b.slice(i)];
  return restA.slice(1) === restB || restA === restB.slice(1) || restA.slice(1) === restB.slice(1)
    || (restA[0] === restB[1] && restA[1] === restB[0] && restA.slice(2) === restB.slice(2));
}
