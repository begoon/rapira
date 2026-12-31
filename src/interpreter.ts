import type {
  Expr, Stmt, Program, LValue, Param,
  ProcDef, FuncDef, LoopHeader,
} from './ast.ts';
import { Env } from './environment.ts';
import {
  EMPTY, YES, NO,
  rInt, rReal, rText, rLog, rTuple, rSet,
  type RValue, type NativeFn,
  equals, compareNumeric, isMember, len, isTruthy,
  display, displayFormatted, typeName, arithmetic,
  indexValue, sliceValue, withIndexAssigned, withSliceAssigned, withFieldAssigned,
} from './values.ts';
import { RapiraError, RuntimeError, isStackOverflow, type Pos } from './errors.ts';
import { type GraphicsSink, NullSink, BufferingSink } from './graphics.ts';
import { registerGraphics } from './stdlib/gfx.ts';
import type { DebugAction, DebugName, DebugSession } from './debug.ts';
import { type FileSystem, InMemoryFileSystem } from './fs.ts';

// ---- Host interface ----

export interface Host {
  /** Write text to the output stream (no implicit newline). */
  write(s: string): void;
  /** Write the platform line separator. */
  writeln(): void;
  /** Read one line of input (without the trailing newline); null at end of input. */
  readLine(): string | null;
  /** Graphics sink; defaults to a no-op for hosts without graphics. */
  gfx?: GraphicsSink;
  /** File system; omit to disable file I/O (web playground). */
  fs?: FileSystem;
  /** Synchronous blocking sleep for ПАУЗА. Optional — tests no-op. */
  pause?(ms: number): void;
  /** Called when the program pauses (СТОП, or after ШАГ). Hosts without it have no
   *  debugger: СТОП only prints itself. May throw to abandon the run. */
  debug?(session: DebugSession): DebugAction;
  /** Source of ДСЧ, in [0; 1). Defaults to Math.random. */
  random?(): number;
}

export class BufferedHost implements Host {
  out = '';
  inputLines: string[] = [];
  gfx: BufferingSink = new BufferingSink();
  fs: InMemoryFileSystem = new InMemoryFileSystem();
  /** Captured ПАУЗА durations (ms) so tests can assert without sleeping. */
  pauses: number[] = [];
  write(s: string): void { this.out += s; }
  writeln(): void { this.out += '\n'; }
  readLine(): string | null { return this.inputLines.shift() ?? null; }
  pause(ms: number): void { this.pauses.push(ms); }
}

// ---- Control-flow signals (thrown / caught) ----

class LoopExitSignal {}
class ExitSignal {}                                          // ВЫХОД: leave the routine / program

class QuitSignal {}                                          // ВЫХОД in the debugger: leave the program

const QUIT      = new QuitSignal();
const LOOP_EXIT = new LoopExitSignal();
const EXIT      = new ExitSignal();

// ---- Native built-ins ----
//
// Math/text natives have no host dependency; they're registered by the
// host-free defineNativeFns below. File/sound/timing natives close over
// the Host and are registered separately in the Interpreter constructor.

function defineNativeFns(env: Env): void {
  const define = (name: string, arity: number | null, fn: NativeFn): void => {
    env.declare(name, { kind: 'native', name, arity, fn });
  };

  const numUnary = (name: string, op: (x: number) => number) =>
    define(name, 1, ([a]) => {
      const x = a!;
      if (x.kind !== 'int' && x.kind !== 'real') {
        throw new RuntimeError(`${name} ожидает число (получено: ${typeName(x)})`);
      }
      const result = op(Number(x.value));
      if (!Number.isFinite(result)) throw new RuntimeError(`${name} не определён для ${display(x)}`);
      return rReal(result);
    });

  // §Appendix 3, plus a few common-sense aliases.
  const absImpl: NativeFn = ([a]) => {
    const x = a!;
    if (x.kind === 'int')  return rInt(x.value < 0n ? -x.value : x.value);
    if (x.kind === 'real') return rReal(Math.abs(x.value));
    throw new RuntimeError(`АБС ожидает число (получено: ${typeName(x)})`);
  };
  define('АБС', 1, absImpl);
  // Latin alias per Appendix 3 (spec lists `ABS` Latin in its table). Both
  // forms refer to the same operation.
  define('ABS', 1, absImpl);
  define('ЦЕЛЧ', 1, ([a]) => {
    const x = a!;
    if (x.kind === 'int')  return x;
    if (x.kind === 'real') return rInt(Math.trunc(x.value));
    throw new RuntimeError(`ЦЕЛЧ ожидает число (получено: ${typeName(x)})`);
  });
  numUnary('SQRT', Math.sqrt);
  numUnary('КОР', Math.sqrt);
  numUnary('SIN', Math.sin);
  numUnary('COS', Math.cos);
  numUnary('LN',  Math.log);

  define('КОД', 1, ([a]) => {
    const x = a!;
    if (x.kind !== 'text' || x.value.length !== 1) {
      throw new RuntimeError('КОД ожидает текст из одной литеры');
    }
    return rInt(x.value.codePointAt(0)!);
  });
  define('АЛФ', 1, ([a]) => {
    const x = a!;
    if (x.kind !== 'int') throw new RuntimeError('АЛФ ожидает целое');
    if (x.value < 0n || x.value > 0x10FFFFn) throw new RuntimeError(`АЛФ: нет литеры с кодом ${x.value}`);
    return rText(String.fromCodePoint(Number(x.value)));
  });

  define('ФТЕКСТ', 2, ([a, b]) => {
    const n = a!, ch = b!;
    if (n.kind !== 'int' || ch.kind !== 'text' || ch.value.length !== 1) {
      throw new RuntimeError('ФТЕКСТ ожидает целую длину и текст из одной литеры');
    }
    return rText(ch.value.repeat(Math.max(0, Number(n.value))));
  });
  define('ФКОРТ', 2, ([a, b]) => {
    const n = a!, el = b!;
    if (n.kind !== 'int') throw new RuntimeError('ФКОРТ ожидает целую длину');
    return rTuple(Array.from({ length: Math.max(0, Number(n.value)) }, () => el));
  });

  define('ВИД', 1, ([a]) => rText(typeName(a!)));
}

/** Runaway recursion, reported at a call site instead of as a JavaScript RangeError. */
function tooDeep(pos: Pos): RuntimeError {
  return new RuntimeError('Слишком глубокая рекурсия', pos);
}

// ---- Assignable places ----

type Step =
  | { kind: 'index'; index: RValue; pos: Pos }
  | { kind: 'slice'; from: number | null; to: number | null; pos: Pos }
  | { kind: 'field'; field: string; pos: Pos };

/** An assignment target with its indices already evaluated. */
interface Place { name: string; steps: Step[] }

function readStep(obj: RValue, step: Step): RValue {
  switch (step.kind) {
    case 'index': return indexValue(obj, step.index, step.pos);
    case 'slice': return sliceValue(obj, step.from, step.to, step.pos);
    case 'field':
      if (obj.kind !== 'record') {
        throw new RuntimeError(`.${step.field} требует запись (получено: ${typeName(obj)})`, step.pos);
      }
      return obj.fields.get(step.field) ?? EMPTY;
  }
}

function writeStep(obj: RValue, step: Step, value: RValue): RValue {
  switch (step.kind) {
    case 'index': return withIndexAssigned(obj, step.index, value, step.pos);
    case 'slice': return withSliceAssigned(obj, step.from, step.to, value, step.pos);
    case 'field': return withFieldAssigned(obj, step.field, value, step.pos);
  }
}

function readPlace(place: Place, env: Env): RValue {
  return place.steps.reduce(readStep, env.get(place.name));
}

/** Values are immutable, so rebuild the enclosing ones from the inside out. */
function writePlace(place: Place, value: RValue, env: Env): void {
  const { name, steps } = place;
  const enclosing: RValue[] = [];
  let cur = env.get(name);
  steps.forEach((step, i) => {
    enclosing.push(cur);
    if (i < steps.length - 1) cur = readStep(cur, step);
  });
  let next = value;
  for (let i = steps.length - 1; i >= 0; i--) next = writeStep(enclosing[i]!, steps[i]!, next);
  env.set(name, next);
}

// ---- Interpreter ----

export class Interpreter {
  /** Top-level env: holds proc/func defs and top-level variable bindings. */
  readonly global = new Env(null);

  /** Current input prompt (set by ПРИГЛ, prepended to each console ВВОД token). */
  private inputPrompt = '';

  /** Routines being executed, outermost first. */
  private calls: string[] = [];

  /** While stepping, pause at the next statement on another line than `stepFrom`,
   *  or when `stepFrom` itself comes round again in a loop. */
  private stepping = false;
  private stepFrom: Stmt | null = null;
  /** Statements typed at a pause must not pause in turn. */
  private paused = false;

  constructor(private readonly host: Host) {
    defineNativeFns(this.global);
    registerGraphics(this.global, host.gfx ?? new NullSink());
    this.registerHostNatives();
  }

  private registerHostNatives(): void {
    const host = this.host;
    const env = this.global;
    const define = (name: string, arity: number | null, fn: NativeFn): void => {
      env.declare(name, { kind: 'native', name, arity, fn });
    };

    const requireFsOrThrow = (name: string): FileSystem => {
      if (!host.fs) {
        throw new RuntimeError('файлы недоступны в этой среде исполнения');
      }
      return host.fs;
    };

    const handleArg = (v: RValue | undefined, name: string): string => {
      if (!v || v.kind !== 'text') {
        throw new RuntimeError(`${name}: имя файла должно быть текстом`);
      }
      return v.value;
    };

    define('ДСЧ', 0, () => rReal(host.random?.() ?? Math.random()));

    // ПОЗИЦИЯ_В(имя) — read current 1-based file position (our addition)
    define('ПОЗИЦИЯ_В', 1, ([h]) => rInt(requireFsOrThrow('ПОЗИЦИЯ_В').tell(handleArg(h, 'ПОЗИЦИЯ_В'))));

    // КФ(Ф) — end-of-file check, returns "Д" or "Н" (spec §Appendix 3)
    define('КФ', 1, ([h]) => rText(requireFsOrThrow('КФ').atEof(handleArg(h, 'КФ')) ? 'Д' : 'Н'));

    // ЧТФ(Ф, N) — read N chars as text (spec §Appendix 3)
    define('ЧТФ', 2, ([h, n]) => {
      const fs = requireFsOrThrow('ЧТФ');
      if (!n || n.kind !== 'int') throw new RuntimeError('ЧТФ: второй аргумент должен быть целым');
      return rText(fs.readChars(handleArg(h, 'ЧТФ'), Number(n.value)));
    });

    // ПАУЗА(N) — sleep N/10 seconds (spec §Appendix 3)
    define('ПАУЗА', 1, ([n]) => {
      if (!n || (n.kind !== 'int' && n.kind !== 'real')) {
        throw new RuntimeError('ПАУЗА ожидает число');
      }
      if (host.pause) host.pause(Math.max(0, Math.round(Number(n.value) * 100)));
      return EMPTY;
    });

    // ЗВОН() — bell (gfx event 'beep')
    define('ЗВОН', 0, () => {
      host.gfx?.emit({ type: 'beep' });
      return EMPTY;
    });

    // ЗВУК(N1, N2) — tone: N1 = duration in 1/10 sec, N2 = frequency in Hz
    define('ЗВУК', 2, ([dur, freq]) => {
      const toN = (v: RValue | undefined): number => {
        if (!v || (v.kind !== 'int' && v.kind !== 'real')) {
          throw new RuntimeError('ЗВУК ожидает числовые аргументы');
        }
        return Number(v.value);
      };
      host.gfx?.emit({
        type: 'tone',
        freqHz: Math.max(0, toN(freq)),
        durationMs: Math.max(0, Math.round(toN(dur) * 100)),
      });
      return EMPTY;
    });

    // ПРИГЛ(Л) — set the input prompt printed before each console ВВОД
    define('ПРИГЛ', 1, ([s]) => {
      if (!s || s.kind !== 'text') throw new RuntimeError('ПРИГЛ ожидает текст');
      this.inputPrompt = s.value;
      return EMPTY;
    });
  }

  /** Make the next `run` pause before its first statement. */
  pauseAtStart(): void {
    this.stepping = true;
    this.stepFrom = null;
  }

  private declareRoutines(body: Stmt[]): void {
    for (const s of body) {
      if (s.kind === 'ProcDef') this.global.declare(s.name, { kind: 'proc', def: s as ProcDef });
      else if (s.kind === 'FuncDef') this.global.declare(s.name, { kind: 'func', def: s as FuncDef });
    }
  }

  run(program: Program): void {
    // First pass: register all proc/func defs in the global env so they can
    // be called from anywhere in the program regardless of source order.
    this.declareRoutines(program.body);
    // Second pass: execute top-level statements (skip definitions).
    try {
      for (const s of program.body) {
        if (s.kind === 'ProcDef' || s.kind === 'FuncDef') continue;
        this.evalStmt(s, this.global);
      }
    } catch (e) {
      if (e === EXIT || e === QUIT) return;
      throw e;
    } finally {
      this.stepping = false;
      this.calls = [];
    }
  }

  // -------- debugger --------

  private stepTo(s: Stmt, env: Env): void {
    if (s.kind === 'Empty' || s.kind === 'ProcDef' || s.kind === 'FuncDef') return;
    if (s.kind === 'Stop') return; // pauses by itself
    const from = this.stepFrom;
    if (from && s !== from && s.pos.line === from.pos.line) return;
    this.pauseAt(s, env);
  }

  private pauseAt(s: Stmt, env: Env): void {
    if (!this.host.debug || this.paused) return;
    this.stepping = false;
    this.paused = true;
    let action: DebugAction;
    try {
      action = this.host.debug({
        pos: s.pos,
        calls: [...this.calls].reverse(),
        names: () => this.visibleNames(env),
        execute: (source, firstLine) => this.executePaused(source, firstLine, env),
      });
    } finally {
      this.paused = false;
    }
    if (action === 'quit') throw QUIT;
    this.stepping = action === 'step';
    this.stepFrom = s;
  }

  private visibleNames(env: Env): DebugName[] {
    const names: DebugName[] = [];
    const add = (scope: Env, local: boolean): void => {
      for (const [name, value] of scope.own()) {
        if (value.kind === 'native' || value.kind === 'proc' || value.kind === 'func') continue;
        if (!local && env !== this.global && names.some((n) => n.name === name)) continue; // hidden by a local
        names.push({ name, value, local });
      }
    };
    if (env !== this.global) add(env, true);
    add(this.global, false);
    return names;
  }

  private executePaused(source: string, firstLine: number, env: Env): void {
    const { body } = parse(tokenize(source, firstLine));
    const { calls } = this;
    this.calls = [...calls]; // an error may leave it unwound
    try {
      if (env === this.global) this.declareRoutines(body);
      for (const s of body) this.evalStmt(s, env);
    } catch (e) {
      if (e !== EXIT) throw e;
    } finally {
      this.calls = calls;
    }
  }

  // -------- statements --------

  private evalStmt(s: Stmt, env: Env): void {
    if (this.stepping) this.stepTo(s, env);
    switch (s.kind) {
      case 'Empty': return;
      case 'Stop':
        if (this.host.debug) this.pauseAt(s, env);
        else this.host.write('СТОП\n');
        return;
      case 'Run':   return;                                  // ПУСК only means something at a pause
      case 'Exit':  throw EXIT;
      case 'Assign':
        this.evalAssign(s.target, this.evalExpr(s.value, env), env);
        return;
      case 'ProcCall':
        this.callProcStatement(s.callee, s.args, env, s.pos);
        return;
      case 'If': {
        if (isTruthy(this.evalExpr(s.cond, env), s.cond.pos)) {
          for (const st of s.then) this.evalStmt(st, env);
        } else if (s.else) {
          for (const st of s.else) this.evalStmt(st, env);
        }
        return;
      }
      case 'Case': {
        if (s.discriminant) {
          const d = this.evalExpr(s.discriminant, env);
          for (const w of s.whens) {
            if (w.values.some((v) => equals(d, this.evalExpr(v, env)))) {
              for (const st of w.body) this.evalStmt(st, env);
              return;
            }
          }
        } else {
          for (const w of s.whens) {
            if (isTruthy(this.evalExpr(w.values[0]!, env), w.values[0]!.pos)) {
              for (const st of w.body) this.evalStmt(st, env);
              return;
            }
          }
        }
        if (s.else) for (const st of s.else) this.evalStmt(st, env);
        return;
      }
      case 'Loop':   return this.evalLoop(s.header, s.body, env);
      case 'Output': return this.evalOutput(s, env);
      case 'Input':  return this.evalInput(s, env);
      case 'Control': {
        const v = this.evalExpr(s.cond, env);
        if (!isTruthy(v, s.cond.pos)) {
          this.host.write('СРАБОТАЛ КОНТРОЛЬ\n');
          throw new RuntimeError('КОНТРОЛЬ нарушен', s.pos);
        }
        return;
      }
      case 'ProcDef': case 'FuncDef':
        // Local procedure/function definitions: register in the current env.
        // (Top-level ones are already registered by the pre-pass.)
        if (env !== this.global) {
          const v: RValue = s.kind === 'ProcDef'
            ? { kind: 'proc', def: s as ProcDef }
            : { kind: 'func', def: s as FuncDef };
          env.declare(s.name, v);
        }
        return;
      case 'FileOpen': {
        const fs = this.requireFs(s.pos);
        const path = this.evalExpr(s.path, env);
        if (path.kind !== 'text') {
          throw new RuntimeError(`ОТКРЫТЬ ожидает текстовый путь (получено: ${typeName(path)})`, s.pos);
        }
        this.fileOp('ОТКРЫТЬ', s.pos, () => fs.open(path.value, s.handle));
        return;
      }
      case 'FileClose': {
        const fs = this.requireFs(s.pos);
        this.fileOp('ЗАКРЫТЬ', s.pos, () => s.handle === null ? fs.closeAll() : fs.close(s.handle));
        return;
      }
      case 'FilePosition': {
        const fs = this.requireFs(s.pos);
        const v = this.evalExpr(s.value, env);
        if (v.kind !== 'int') {
          throw new RuntimeError(`ПОЗИЦИЯ ожидает целое (получено: ${typeName(v)})`, s.pos);
        }
        this.fileOp('ПОЗИЦИЯ', s.pos, () => fs.seek(s.handle, Number(v.value)));
        return;
      }
    }
  }

  private requireFs(pos: Pos): FileSystem {
    if (!this.host.fs) {
      throw new RuntimeError('Файлы недоступны в этой среде исполнения', pos);
    }
    return this.host.fs;
  }

  /** Run a file-system operation, attaching the position and statement name to its errors. */
  private fileOp<T>(name: string, pos: Pos, operation: () => T): T {
    try {
      return operation();
    } catch (e) {
      throw new RuntimeError(`${name}: ${(e as Error).message}`, pos);
    }
  }

  private evalLoop(header: LoopHeader, body: Stmt[], env: Env): void {
    const runBody = (): boolean => {
      try {
        for (const st of body) this.evalStmt(st, env);
        return true;
      } catch (e) {
        if (e === LOOP_EXIT) return false;
        throw e;
      }
    };
    switch (header.kind) {
      case 'While': {
        while (isTruthy(this.evalExpr(header.cond, env), header.cond.pos)) if (!runBody()) return;
        return;
      }
      case 'Repeat': {
        const n = this.evalExpr(header.count, env);
        if (n.kind !== 'int') throw new RuntimeError('ПОВТОР ожидает целое', header.pos);
        for (let i = 0; i < n.value; i++) if (!runBody()) return;
        return;
      }
      case 'ForRange': {
        const from = this.evalExpr(header.from, env);
        const to = this.evalExpr(header.to, env);
        const step = header.step ? this.evalExpr(header.step, env) : rInt(1);
        if (from.kind !== 'int' || to.kind !== 'int' || step.kind !== 'int') {
          throw new RuntimeError('ДЛЯ … ОТ … ДО … [ШАГ …] ожидает целые', header.pos);
        }
        const stepN = step.value;
        if (stepN === 0n) throw new RuntimeError('ШАГ не может быть 0', header.pos);
        for (
          let i = from.value;
          stepN > 0n ? i <= to.value : i >= to.value;
          i += stepN
        ) {
          env.set(header.varName, rInt(i));
          if (!runBody()) return;
        }
        return;
      }
      case 'ForIn': {
        const coll = this.evalExpr(header.collection, env);
        const items: RValue[] =
          coll.kind === 'tuple' || coll.kind === 'set' ? coll.items :
          coll.kind === 'text' ? Array.from(coll.value).map(rText) :
          (() => { throw new RuntimeError(`ДЛЯ … ИЗ ожидает кортеж/множество/текст (получено: ${typeName(coll)})`, header.pos); })();
        for (const v of items) {
          env.set(header.varName, v);
          if (!runBody()) return;
        }
        return;
      }
    }
  }

  private evalOutput(s: Stmt & { kind: 'Output' }, env: Env): void {
    const parts: string[] = [];
    for (const it of s.items) {
      const v = this.evalExpr(it.expr, env);
      const w = it.width ? this.toIntOrNull(this.evalExpr(it.width, env)) : null;
      const p = it.precision ? this.toIntOrNull(this.evalExpr(it.precision, env)) : null;
      try {
        parts.push(displayFormatted(v, w, p));
      } catch (e) {
        if (!(e instanceof RangeError) || isStackOverflow(e)) throw e;
        throw new RuntimeError('Недопустимая ширина или точность вывода', it.expr.pos);
      }
    }
    const text = parts.join('') + (s.suppressNewline ? '' : '\n');
    if (s.direction.kind === 'file') {
      const fs = this.requireFs(s.pos);
      const { handle } = s.direction;
      this.fileOp('ВЫВОД В ФАЙЛ', s.pos, () => fs.writeText(handle, text));
      return;
    }
    if (s.direction.kind === 'paper') {
      // No printer in this implementation — fall back to stdout with a marker
      this.host.write(text);
      return;
    }
    this.host.write(parts.join(''));
    if (!s.suppressNewline) this.host.writeln();
  }

  private evalInput(s: Stmt & { kind: 'Input' }, env: Env): void {
    // Source-of-bytes: console or open file. The web playground has neither
    // stdin nor an fs, so all branches do The Right Thing when missing.
    // Null means end of input, which is distinct from a blank line.
    const readLine = (): string | null => {
      if (s.direction.kind === 'file') {
        const fs = this.requireFs(s.pos);
        const { handle } = s.direction;
        return this.fileOp('ВВОД ИЗ ФАЙЛА', s.pos, () => fs.atEof(handle) ? null : fs.readLine(handle));
      }
      if (this.inputPrompt && s.direction.kind === 'console') this.host.write(this.inputPrompt);
      return this.host.readLine();
    };

    if (s.mode === 'texts') {
      for (const t of s.targets) this.evalAssign(t, rText(readLine() ?? ''), env);
      return;
    }
    let tokens: string[] = [];
    const nextToken = (): string | null => {
      while (tokens.length === 0) {
        const line = readLine();
        if (line === null) return null;
        tokens = line.split(/\s+/).filter(Boolean);
      }
      return tokens.shift()!;
    };
    for (const t of s.targets) {
      const tok = nextToken();
      let v: RValue;
      if (tok === null)                         v = EMPTY;
      else if (/^-?\d+$/.test(tok))             v = rInt(BigInt(tok));
      else if (/^-?\d+(\.\d+)?([eEЕе][+-]?\d+)?$/.test(tok)) {
        v = rReal(parseFloat(tok.replace(/[Ее]/g, 'e')));
      } else                                    v = rText(tok);
      this.evalAssign(t, v, env);
    }
  }

  private toIntOrNull(v: RValue): number | null {
    if (v.kind === 'int')  return Number(v.value);
    if (v.kind === 'real') return Math.trunc(v.value);
    return null;
  }

  // -------- assignment to LValue --------

  /** Evaluate a target's indices, once: an index with side effects must select
   *  the same element when the enclosing tuple is read and when it is written. */
  private resolve(target: LValue, env: Env): Place {
    if (target.kind === 'Name') {
      if (target.segments.length !== 1) {
        throw new RuntimeError(`Составные имена пока не поддерживаются в присваивании: ${target.segments.join("'")}`, target.pos);
      }
      return { name: target.segments[0]!, steps: [] };
    }
    const { name, steps } = this.resolve(target.obj, env);
    const { pos } = target;
    switch (target.kind) {
      case 'Index': steps.push({ kind: 'index', index: this.evalExpr(target.index, env), pos }); break;
      case 'Slice': steps.push({ kind: 'slice', ...this.evalBounds(target, env), pos }); break;
      case 'Field': steps.push({ kind: 'field', field: target.field, pos }); break;
    }
    return { name, steps };
  }

  private evalBounds(slice: { from: Expr | null; to: Expr | null }, env: Env): { from: number | null; to: number | null } {
    return {
      from: slice.from ? this.toIntOrNull(this.evalExpr(slice.from, env)) : null,
      to:   slice.to   ? this.toIntOrNull(this.evalExpr(slice.to,   env)) : null,
    };
  }

  private evalAssign(target: LValue, value: RValue, env: Env): void {
    writePlace(this.resolve(target, env), value, env);
  }

  // -------- expressions --------

  private evalExpr(e: Expr, env: Env): RValue {
    switch (e.kind) {
      case 'IntLit':   return rInt(e.value);
      case 'RealLit':  return rReal(e.value);
      case 'TextLit':  return rText(e.value);
      case 'EmptyLit': return EMPTY;
      case 'TupleLit': return rTuple(e.items.map((x) => this.evalExpr(x, env)));
      case 'SetLit':   return rSet(e.items.map((x) => this.evalExpr(x, env)));
      case 'RecordLit': {
        const m = new Map<string, RValue>();
        for (const f of e.fields) m.set(f.name, this.evalExpr(f.value, env));
        return { kind: 'record', fields: m };
      }
      case 'Name':
        if (e.segments.length !== 1) {
          throw new RuntimeError(`Составные имена пока не поддерживаются: ${e.segments.join("'")}`, e.pos);
        }
        return env.get(e.segments[0]!);
      case 'UnOp':  return this.evalUnary(e.op, this.evalExpr(e.operand, env), e.pos);
      case 'BinOp': return this.evalBinary(e.op, e.left, e.right, env, e.pos);
      case 'Index': return indexValue(this.evalExpr(e.obj, env), this.evalExpr(e.index, env), e.pos);
      case 'Slice': {
        const obj = this.evalExpr(e.obj, env);
        const { from, to } = this.evalBounds(e, env);
        return sliceValue(obj, from, to, e.pos);
      }
      case 'Field': {
        const obj = this.evalExpr(e.obj, env);
        if (obj.kind !== 'record') {
          throw new RuntimeError(`.${e.field} требует запись (получено: ${typeName(obj)})`, e.pos);
        }
        const v = obj.fields.get(e.field);
        return v ?? EMPTY;
      }
      case 'Call': return this.callExpr(e.callee, e.args, env, e.pos);
    }
  }

  private evalUnary(op: 'neg' | 'not' | 'len', v: RValue, pos: Pos): RValue {
    switch (op) {
      case 'neg':
        if (v.kind === 'int')  return rInt(-v.value);
        if (v.kind === 'real') return rReal(-v.value);
        throw new RuntimeError(`Унарный минус ожидает число (получено: ${typeName(v)})`, pos);
      case 'not':
        if (v.kind === 'logical') return rLog(!v.value);
        throw new RuntimeError(`НЕ ожидает логическое (получено: ${typeName(v)})`, pos);
      case 'len': return rInt(len(v, pos));
    }
  }

  private evalBinary(op: import('./ast.ts').BinOp, lE: Expr, rE: Expr, env: Env, pos: Pos): RValue {
    // Short-circuit for И / ИЛИ.
    if (op === 'and') {
      const l = this.evalExpr(lE, env);
      if (!isTruthy(l, lE.pos)) return NO;
      return rLog(isTruthy(this.evalExpr(rE, env), rE.pos));
    }
    if (op === 'or') {
      const l = this.evalExpr(lE, env);
      if (isTruthy(l, lE.pos)) return YES;
      return rLog(isTruthy(this.evalExpr(rE, env), rE.pos));
    }
    const l = this.evalExpr(lE, env);
    const r = this.evalExpr(rE, env);
    switch (op) {
      case 'eq':  return rLog( equals(l, r));
      case 'neq': return rLog(!equals(l, r));
      case 'lt':  return rLog(compareNumeric(l, r, pos) < 0);
      case 'gt':  return rLog(compareNumeric(l, r, pos) > 0);
      case 'leq': return rLog(compareNumeric(l, r, pos) <= 0);
      case 'geq': return rLog(compareNumeric(l, r, pos) >= 0);
      case 'in':   return rLog(isMember(l, r, pos));
      case 'kind': return rLog(typeName(l) === typeName(r));
      case 'add': return this.addOp(l, r, pos);
      case 'sub': return this.subOp(l, r, pos);
      case 'mul': return this.mulOp(l, r, pos);
      case 'div': return arithmetic('div', l, r, pos);
      case 'intdiv': {
        if (l.kind !== 'int' || r.kind !== 'int') {
          throw new RuntimeError('// ожидает целые', pos);
        }
        if (r.value === 0n) throw new RuntimeError('Деление на 0', pos);
        return rInt(l.value / r.value);
      }
      case 'pow': return arithmetic('pow', l, r, pos);
    }
  }

  private addOp(l: RValue, r: RValue, pos: Pos): RValue {
    if ((l.kind === 'int' || l.kind === 'real') && (r.kind === 'int' || r.kind === 'real')) {
      return arithmetic('add', l, r, pos);
    }
    if (l.kind === 'text' && r.kind === 'text') return rText(l.value + r.value);
    if (l.kind === 'tuple' && r.kind === 'tuple') return rTuple([...l.items, ...r.items]);
    if (l.kind === 'set' && r.kind === 'set')     return rSet([...l.items, ...r.items]);
    throw new RuntimeError(`+ не определён для ${typeName(l)} и ${typeName(r)}`, pos);
  }

  private subOp(l: RValue, r: RValue, pos: Pos): RValue {
    if ((l.kind === 'int' || l.kind === 'real') && (r.kind === 'int' || r.kind === 'real')) {
      return arithmetic('sub', l, r, pos);
    }
    if (l.kind === 'set' && r.kind === 'set') {
      return rSet(l.items.filter((x) => !r.items.some((y) => equals(x, y))));
    }
    throw new RuntimeError(`- не определён для ${typeName(l)} и ${typeName(r)}`, pos);
  }

  private mulOp(l: RValue, r: RValue, pos: Pos): RValue {
    if ((l.kind === 'int' || l.kind === 'real') && (r.kind === 'int' || r.kind === 'real')) {
      return arithmetic('mul', l, r, pos);
    }
    if (l.kind === 'set' && r.kind === 'set') {
      return rSet(l.items.filter((x) => r.items.some((y) => equals(x, y))));
    }
    throw new RuntimeError(`* не определён для ${typeName(l)} и ${typeName(r)}`, pos);
  }

  // -------- calls --------

  /** Natives don't know where they were called from; their errors get `pos` here. */
  private callNative(callee: RValue & { kind: 'native' }, args: RValue[], pos: Pos): RValue {
    if (callee.arity !== null && args.length !== callee.arity) {
      throw new RuntimeError(`${callee.name} ожидает ${callee.arity} арг., получено ${args.length}`, pos);
    }
    try {
      return callee.fn(args);
    } catch (e) {
      if (isStackOverflow(e)) throw e;
      if (e instanceof RapiraError) throw new RuntimeError(e.message, e.pos ?? pos);
      if (e instanceof RangeError) throw new RuntimeError(`${callee.name}: недопустимое значение аргумента`, pos);
      throw new RuntimeError(`${callee.name}: ${(e as Error).message}`, pos);
    }
  }

  private notCallable(calleeE: Expr, callee: RValue, pos: Pos): RuntimeError {
    const name = calleeE.kind === 'Name' ? `«${calleeE.segments.join("'")}»` : 'Значение';
    return new RuntimeError(
      callee.kind === 'empty'
        ? `${name} не определено: нет такой процедуры или функции`
        : `${name} — не процедура и не функция (получено: ${typeName(callee)})`,
      pos,
    );
  }

  private callExpr(calleeE: Expr, argsE: Expr[], env: Env, pos: Pos): RValue {
    const callee = this.evalExpr(calleeE, env);
    if (callee.kind === 'native') {
      const args = argsE.map((a) => this.evalExpr(a, env));
      return this.callNative(callee, args, pos);
    }
    if (callee.kind === 'func') {
      const args = argsE.map((a) => this.evalExpr(a, env));
      return this.runFunc(callee.def, args, pos);
    }
    if (callee.kind === 'proc') {
      throw new RuntimeError(`Процедура «${callee.def.name}» вызвана как функция`, pos);
    }
    throw this.notCallable(calleeE, callee, pos);
  }

  private callProcStatement(calleeE: Expr, argsE: Expr[], env: Env, pos: Pos): void {
    const callee = this.evalExpr(calleeE, env);
    if (callee.kind === 'native') {
      const args = argsE.map((a) => this.evalExpr(a, env));
      this.callNative(callee, args, pos);                    // ignore return
      return;
    }
    if (callee.kind === 'proc') {
      this.runProc(callee.def, argsE, env, pos);
      return;
    }
    if (callee.kind === 'func') {
      // Calling a func as a statement: legal, result discarded.
      const args = argsE.map((a) => this.evalExpr(a, env));
      this.runFunc(callee.def, args, pos);
      return;
    }
    throw this.notCallable(calleeE, callee, pos);
  }

  private runFunc(def: FuncDef, args: RValue[], pos: Pos): RValue {
    if (args.length !== def.params.length) {
      throw new RuntimeError(`${def.name}: ожидалось ${def.params.length} арг., получено ${args.length}`, pos);
    }
    const local = new Env(this.global);
    def.params.forEach((p, i) => local.declare(p.name, args[i]!));
    for (const n of def.locals) local.declare(n, EMPTY);
    this.calls.push(def.name);
    try {
      this.runRoutineBody(def.body, local);
      const result = this.evalExpr(def.result, local);
      this.calls.pop();
      return result;
    } catch (e) {
      throw isStackOverflow(e) ? tooDeep(pos) : e;
    }
  }

  /** ВЫХОД leaves the enclosing routine only; РЕЗ and out/inout write-back still happen. */
  private runRoutineBody(body: Stmt[], local: Env): void {
    try {
      for (const s of body) this.evalStmt(s, local);
    } catch (e) {
      if (e !== EXIT) throw e;
    }
  }

  private runProc(def: ProcDef, argsE: Expr[], callerEnv: Env, pos: Pos): void {
    if (argsE.length !== def.params.length) {
      throw new RuntimeError(`${def.name}: ожидалось ${def.params.length} арг., получено ${argsE.length}`, pos);
    }
    const local = new Env(this.global);
    // Bind each parameter according to its mode.
    const outputs: { param: Param; place: Place }[] = [];
    def.params.forEach((p, i) => {
      const argExpr = argsE[i]!;
      if (p.mode === 'in') {
        local.declare(p.name, this.evalExpr(argExpr, callerEnv));
      } else if (p.mode === 'out') {
        local.declare(p.name, EMPTY);
        outputs.push({ param: p, place: this.resolve(this.exprToLValue(argExpr), callerEnv) });
      } else { // inout
        const place = this.resolve(this.exprToLValue(argExpr), callerEnv);
        local.declare(p.name, readPlace(place, callerEnv));
        outputs.push({ param: p, place });
      }
    });
    for (const n of def.locals) local.declare(n, EMPTY);

    this.calls.push(def.name);
    try {
      this.runRoutineBody(def.body, local);
      this.calls.pop();
    } catch (e) {
      throw isStackOverflow(e) ? tooDeep(pos) : e;
    }

    // Write back out / inout parameters to the places resolved at the call.
    for (const { param, place } of outputs) writePlace(place, local.get(param.name), callerEnv);
  }

  private exprToLValue(e: Expr): LValue {
    switch (e.kind) {
      case 'Name':  return { kind: 'Name',  segments: e.segments, pos: e.pos };
      case 'Index': return { kind: 'Index', obj: this.exprToLValue(e.obj), index: e.index, pos: e.pos };
      case 'Slice': return { kind: 'Slice', obj: this.exprToLValue(e.obj), from: e.from, to: e.to, pos: e.pos };
      case 'Field': return { kind: 'Field', obj: this.exprToLValue(e.obj), field: e.field, pos: e.pos };
      default: throw new RuntimeError('Выходному или возвратному параметру нужно имя, элемент, вырезка или поле, а не выражение', e.pos);
    }
  }
}

// ---- convenience runner ----

import { tokenize } from './lexer.ts';
import { parse } from './parser.ts';

export interface RunResult { out: string; gfx: import('./graphics.ts').GfxEvent[] }

export function run(src: string, input: string[] = []): RunResult {
  const host = new BufferedHost();
  host.inputLines = input.slice();
  const interp = new Interpreter(host);
  interp.run(parse(tokenize(src)));
  return { out: host.out, gfx: host.gfx.events };
}

/** Top-level VS code-style API: run a program with a callback host (for CLI/web). */
export function runWith(src: string, host: Host): void {
  const interp = new Interpreter(host);
  interp.run(parse(tokenize(src)));
}

// `LOOP_EXIT` is currently unused publicly; reserved for future ВЫХОД-as-break semantics.
// ВЫХОД leaves the enclosing routine, or the program at top level; it is not a loop break
// (see ПОИСК in Appendix 4, which relies on it skipping the code after the loop). If a `прервать` keyword is later added, route it here.
export { LOOP_EXIT as LoopExit };
