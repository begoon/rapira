import type {
  Expr, Stmt, Program, LValue, OutputDirection, OutputStream, Param,
  ProcDef, FuncDef, LoopHeader,
} from './ast.ts';
import { Env } from './environment.ts';
import {
  EMPTY, YES, NO,
  rInt, rReal, rText, rLog, rTuple, rSet,
  type RValue, type NativeFn,
  equals, compareNumeric, isMember, len, isTruthy,
  display, displayItem, typeName, arithmetic,
  indexValue, sliceValue, withIndexAssigned, withSliceAssigned, withFieldAssigned,
} from './values.ts';
import { FileError, RapiraError, RuntimeError, errorText, isStackOverflow, type Pos } from './errors.ts';
import { STANDARD, TAKES_FILE, UNSUPPORTED, normalize } from './keywords.ts';
import { msg } from './messages.ts';
import { type GraphicsSink, NullSink, BufferingSink } from './graphics.ts';
import { registerGraphics } from './stdlib/gfx.ts';
import { literal, type DebugAction, type DebugName, type DebugSession } from './debug.ts';
import { type FileHandle, type FileSystem, InMemoryFileSystem } from './fs.ts';
import { Printer } from './printer.ts';
import { DataReader, wordValue } from './data.ts';

// ---- Host interface ----

export interface Host {
  /** Write text to the output stream (no implicit newline). */
  write(s: string): void;
  /** Read one line of input (without the trailing newline); null at end of input. */
  readLine(): string | null;
  /** The next key pressed, as one symbol; null at end of input. With `wait` false, returns
   *  at once, with '' if there was none. Omit where single keys can't be read. */
  readKey?(wait: boolean): string | null;
  /** Graphics sink; defaults to a no-op for hosts without graphics. */
  gfx?: GraphicsSink;
  /** File system; omit to disable file I/O (web playground). */
  fs?: FileSystem;
  /** Synchronous blocking sleep for ПАУЗА. Optional — tests no-op. */
  pause?(ms: number): void;
  /** Called when the program pauses (СТОП, or after ШАГ). Hosts without it have no
   *  debugger: СТОП only prints itself. May throw to abandon the run. */
  debug?(session: DebugSession): DebugAction;
  /** Called before every statement and pass of a loop. May throw to abandon the run. */
  checkpoint?(): void;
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
  readLine(): string | null { return this.inputLines.shift() ?? null; }
  /** Keys for КЛАВ and НАЖАТО; '' stands for a moment when none is pressed. */
  keys: string[] = [];
  readKey(): string | null { return this.keys.shift() ?? null; }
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

/** The value of ПИ, until a program gives the name another one. */
const PI = rReal(Math.PI);

function defineNativeFns(env: Env): void {
  env.declare('ПИ', PI);

  const define = (name: string, arity: number | null, fn: NativeFn): void => {
    env.declare(name, { kind: 'native', name, arity, fn });
  };

  const numUnary = (name: string, op: (x: number) => number) =>
    define(name, 1, ([a]) => {
      const x = a!;
      if (x.kind !== 'int' && x.kind !== 'real') {
        throw new RuntimeError(msg.expectsGot(name, 'number', x));
      }
      const result = op(Number(x.value));
      if (!Number.isFinite(result)) throw new RuntimeError(msg.undefinedFor(name, display(x)));
      return rReal(result);
    });

  // §Appendix 3, plus a few common-sense aliases.
  const absImpl: NativeFn = ([a]) => {
    const x = a!;
    if (x.kind === 'int')  return rInt(x.value < 0n ? -x.value : x.value);
    if (x.kind === 'real') return rReal(Math.abs(x.value));
    throw new RuntimeError(msg.expectsGot('АБС', 'number', x));
  };
  define('АБС', 1, absImpl);
  // Latin alias per Appendix 3 (spec lists `ABS` Latin in its table). Both
  // forms refer to the same operation.
  define('ABS', 1, absImpl);
  define('ЦЕЛЧ', 1, ([a]) => {
    const x = a!;
    if (x.kind === 'int')  return x;
    if (x.kind === 'real') return rInt(Math.trunc(x.value));
    throw new RuntimeError(msg.expectsGot('ЦЕЛЧ', 'number', x));
  });
  numUnary('SQRT', Math.sqrt);
  numUnary('КОР', Math.sqrt);
  numUnary('SIN', Math.sin);
  numUnary('COS', Math.cos);
  numUnary('LN',  Math.log);

  define('КОД', 1, ([a]) => {
    const x = a!;
    if (x.kind !== 'text' || x.value.length !== 1) {
      throw new RuntimeError(msg.expects('КОД', 'letter'));
    }
    return rInt(x.value.codePointAt(0)!);
  });
  define('АЛФ', 1, ([a]) => {
    const x = a!;
    if (x.kind !== 'int') throw new RuntimeError(msg.expects('АЛФ', 'integer'));
    if (x.value < 0n || x.value > 0x10FFFFn) throw new RuntimeError(msg.noSuchCharacter(x.value));
    return rText(String.fromCodePoint(Number(x.value)));
  });

  define('ФТЕКСТ', 2, ([a, b]) => {
    const n = a!, ch = b!;
    if (n.kind !== 'int' || ch.kind !== 'text' || ch.value.length !== 1) {
      throw new RuntimeError(msg.expects('ФТЕКСТ', 'lengthAndLetter'));
    }
    return rText(ch.value.repeat(Math.max(0, Number(n.value))));
  });
  define('ФКОРТ', 2, ([a, b]) => {
    const n = a!, el = b!;
    if (n.kind !== 'int') throw new RuntimeError(msg.expects('ФКОРТ', 'length'));
    return rTuple(Array.from({ length: Math.max(0, Number(n.value)) }, () => el));
  });

  define('ВИД', 1, ([a]) => rText(typeName(a!)));
}

/** Runaway recursion, reported at a call site instead of as a JavaScript RangeError. */
function tooDeep(pos: Pos): RuntimeError {
  return new RuntimeError(msg.tooDeep, pos);
}

type Num = RValue & { kind: 'int' | 'real' };
const isNumber = (v: RValue): v is Num => v.kind === 'int' || v.kind === 'real';

/** The values of ДЛЯ … ОТ … ДО … ШАГ. */
function* progression(from: Num, to: Num, step: Num): Generator<RValue> {
  if (from.kind === 'int' && step.kind === 'int') {
    for (let i = from.value; step.value > 0n ? i <= to.value : i >= to.value; i += step.value) yield rInt(i);
    return;
  }
  const [start, end, by] = [Number(from.value), Number(to.value), Number(step.value)];
  for (let k = 0; ; k++) {
    // Adding the step again and again, or keeping the last digits, would lose the
    // end value: 0.1 + 0.1 + 0.1 is a little more than 0.3.
    const x = k === 0 ? start : Number((start + k * by).toPrecision(15));
    if (by > 0 ? !(x <= end) : !(x >= end)) return;
    yield k === 0 ? from : rReal(x);
  }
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
        throw new RuntimeError(msg.fieldNeedsRecord(step.field, obj), step.pos);
      }
      return fieldOf(obj, step.field, step.pos);
  }
}

function fieldOf(record: RValue & { kind: 'record' }, field: string, pos: Pos): RValue {
  const value = record.fields.get(field);
  if (value === undefined) throw new RuntimeError(msg.noField(field), pos);
  return value;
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
  let cur = env.peek(name);
  steps.forEach((step, i) => {
    enclosing.push(cur);
    if (i < steps.length - 1) cur = readStep(cur, step);
  });
  let next = value;
  for (let i = steps.length - 1; i >= 0; i--) {
    const obj = enclosing[i]!, step = steps[i]!;
    if (i === 0 && step.kind === 'index' && obj.kind === 'tuple' && obj.owned) {
      indexValue(obj, step.index, step.pos); // checks the index
      obj.items[Number((step.index as RValue & { kind: 'int' }).value) - 1] = next;
      return;
    }
    next = writeStep(obj, step, next);
  }
  const root = enclosing[0];
  if (root?.kind === 'tuple' && next.kind === 'tuple') env.setOwned(name, next);
  else env.set(name, next);
}

/** Whether evaluating `e` can run a routine, which could change any variable. */
const callsWithin = new WeakMap<Expr, boolean>();
function hasCall(e: Expr | null): boolean {
  if (!e || e.kind === 'Name' || e.kind === 'IntLit') return false;
  let known = callsWithin.get(e);
  if (known === undefined) {
    known = findCall(e);
    callsWithin.set(e, known);
  }
  return known;
}

function findCall(e: Expr): boolean {
  switch (e.kind) {
    case 'Call': return true;
    case 'TupleLit': case 'SetLit': return e.items.some(hasCall);
    case 'RecordLit': return e.fields.some((f) => hasCall(f.value));
    case 'Index': return hasCall(e.obj) || hasCall(e.index);
    case 'Slice': return hasCall(e.obj) || hasCall(e.from) || hasCall(e.to);
    case 'Field': return hasCall(e.obj);
    case 'UnOp':  return hasCall(e.operand);
    case 'BinOp': return hasCall(e.left) || hasCall(e.right);
    default: return false;
  }
}

/** What ВКЛ and ВЫКЛ call each kind of output. */
const STREAM_NAMES: Record<OutputStream, 'ВЫВОД' | 'ОТЛАДКУ'> = { program: 'ВЫВОД', debug: 'ОТЛАДКУ' };

/** Kinds of values in КАТАЛОГ ИМЕН. */
const SHORT_KINDS: Record<RValue['kind'], string> = {
  int: 'ЦЕЛ', real: 'ДРОБ', text: 'ТЕКСТ', logical: 'ЛОГ', tuple: 'КОРТ', set: 'МНОЖ', record: 'ЗАПИСЬ',
  file: 'ФАЙЛ', empty: 'ПУСТ', proc: 'ПРОЦ', func: 'ФУНК', native: 'ПРОЦ',
};

/** How СЛЕД calls a routine: by the name it was called by, if there was one. */
const calledName = (callee: Expr): string => callee.kind === 'Name' ? callee.segments.join("'") : '.ВЫР.';

/** An operation needs a value: name the variable that has none, not just its kind. */
function requireValue(e: Expr, v: RValue): RValue {
  if (v.kind === 'empty' && e.kind === 'Name') throw new RuntimeError(msg.noValue(e.segments.join("'")), e.pos);
  return v;
}

// ---- Interpreter ----

export class Interpreter {
  /** Top-level env: holds proc/func defs and top-level variable bindings. */
  readonly global = new Env(null);

  /** Current input prompt (set by ПРИГЛ, prepended to each console ВВОД token). */
  private inputPrompt = '';

  /** The file last opened under each name. A file can be used by its name even where
   *  the variable is out of sight or holds something else. */
  private openedAs = new Map<string, FileHandle>();

  /** Routines being executed, outermost first. */
  private calls: string[] = [];

  /** While stepping, pause at the next statement on another line than `stepFrom`,
   *  or when `stepFrom` itself comes round again in a loop. */
  private stepping = false;
  private stepFrom: Stmt | null = null;
  /** Statements typed at a pause must not pause in turn. */
  private paused = false;

  /** ВКЛ ПРОКРУТКУ. With `all`, `names` are the exceptions. */
  private tracedNames = { all: false, names: new Set<string>() };
  /** ВКЛ СЛЕД, ВКЛ СЛЕД СТРОК. */
  private traceCalls = false;
  private traceLines = false;
  private lastTraced: Stmt | null = null;

  private readonly console: Printer;
  private readonly files = new WeakMap<FileHandle, Printer>();
  /** ВКЛ ВЫВОД and ВКЛ ОТЛАДКУ: where each kind of output goes, unless a statement says. */
  private readonly outputs: Record<OutputStream, Set<'screen' | 'paper' | FileHandle>> = {
    program: new Set(['screen']), debug: new Set(['screen']),
  };
  /** ВКЛ ВВОД: the file that ВВОД reads instead of the keyboard. */
  private inputFile: FileHandle | null = null;
  /** For errors in tracing, which has no position of its own. */
  private current: Stmt | null = null;

  constructor(private readonly host: Host) {
    this.console = new Printer((text) => host.write(text));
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
        throw new RuntimeError(msg.filesUnavailableHere);
      }
      return host.fs;
    };

    // `nativeArgs` has replaced a file's name by the file.
    const handleArg = (v: RValue | undefined, name: string): FileHandle => {
      if (v?.kind !== 'file') throw new RuntimeError(msg.fileNameNotText(name));
      return v.handle;
    };

    define('ДСЧ', 0, () => rReal(host.random?.() ?? Math.random()));

    // ПОЗИЦИЯ_В(имя) — read current 1-based file position (our addition)
    define('ПОЗИЦИЯ_В', 1, ([h]) => rInt(requireFsOrThrow('ПОЗИЦИЯ_В').tell(handleArg(h, 'ПОЗИЦИЯ_В'))));

    // КФ(Ф) — end-of-file check, returns "Д" or "Н" (spec §Appendix 3)
    define('КФ', 1, ([h]) => rText(requireFsOrThrow('КФ').atEof(handleArg(h, 'КФ')) ? 'Д' : 'Н'));

    // ЧТФ(Ф, N) — read N chars as text (spec §Appendix 3)
    define('ЧТФ', 2, ([h, n]) => {
      const fs = requireFsOrThrow('ЧТФ');
      if (!n || n.kind !== 'int') throw new RuntimeError(msg.argumentNotInteger('ЧТФ'));
      return rText(fs.readChars(handleArg(h, 'ЧТФ'), Number(n.value)));
    });

    // ПАУЗА(N) — sleep N/10 seconds (spec §Appendix 3)
    define('ПАУЗА', 1, ([n]) => {
      if (!n || (n.kind !== 'int' && n.kind !== 'real')) {
        throw new RuntimeError(msg.expects('ПАУЗА', 'number'));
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
          throw new RuntimeError(msg.expects('ЗВУК', 'numbers'));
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

    // КЛАВ() — wait for a key; НАЖАТО() — the key pressed, or empty text (spec §Appendix 3)
    const readKey = (name: string, wait: boolean): string | null => {
      if (!host.readKey) throw new RuntimeError(msg.unsupported(name));
      return host.readKey(wait);
    };
    define('КЛАВ', 0, () => {
      const key = readKey('КЛАВ', true);
      return key === null ? EMPTY : rText(key); // like ВВОД at end of input
    });
    define('НАЖАТО', 0, () => rText(readKey('НАЖАТО', false) ?? ''));

    // ПРИГЛ(Л) — set the input prompt printed before each console ВВОД
    define('ПРИГЛ', 1, ([s]) => {
      if (!s || s.kind !== 'text') throw new RuntimeError(msg.expects('ПРИГЛ', 'text'));
      this.inputPrompt = s.value;
      return EMPTY;
    });
  }

  isBuiltIn(name: string): boolean {
    const value = this.global.peek(name);
    return value.kind === 'native' || value === PI;
  }

  /** Make the next `run` pause before its first statement. */
  pauseAtStart(): void {
    this.stepping = true;
    this.stepFrom = null;
  }

  private declareRoutines(body: Stmt[]): void {
    for (const s of body) {
      if ((s.kind === 'ProcDef' || s.kind === 'FuncDef') && this.global.protection(s.name)) this.checkAssignable(s.name, this.global, s.pos);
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
      this.console.endNumbers();
      this.console.startLine();
      this.stepping = false;
      this.calls = [];
    }
  }

  // -------- output and tracing --------

  /** Messages of the system, such as prompts, always go to the console. */
  private write(text: string): void {
    this.console.write(text);
  }

  private readLine(): string | null {
    const line = this.host.readLine();
    if (line !== null) this.console.startLine(); // what is typed ends with Enter
    return line;
  }

  /** Print on every device that `stream` is directed to. */
  private send(stream: OutputStream, pos: Pos | undefined, print: (printer: Printer) => void): void {
    const devices = this.outputs[stream];
    if (devices.has('screen') || devices.has('paper')) print(this.console); // we have no printer
    for (const file of devices) {
      if (typeof file === 'string') continue;
      try {
        print(this.filePrinter(file));
      } catch (e) {
        if (!(e instanceof FileError)) throw e;
        this.disconnect(file);
        throw new RuntimeError(msg.outputFileClosed(STREAM_NAMES[stream], file.name), pos);
      }
    }
  }

  /** After a failure nothing goes to or from the file any more, so says the manual. */
  private disconnect(file: FileHandle): void {
    for (const devices of Object.values(this.outputs)) devices.delete(file);
    if (this.inputFile === file) this.inputFile = null;
  }

  private redirectInput(s: Stmt & { kind: 'RedirectInput' }, env: Env): void {
    const fs = this.requireFs(s.pos);
    const file = this.fileNamed(s.handle, env);
    if (s.on || this.inputFile !== file) { // a closed file can still be switched off
      this.fileOp(s.on ? 'ВКЛ ВВОД' : 'ВЫКЛ ВВОД', s.pos, () => fs.tell(file)); // fails if it isn't open
    }
    if (s.on) this.inputFile = file;
    else if (this.inputFile === file) this.inputFile = null;
  }

  /** The next line of the file that ВКЛ ВВОД has chosen. */
  private readInputFile(file: FileHandle, pos: Pos): string {
    const fs = this.requireFs(pos);
    try {
      fs.tell(file);
    } catch {
      this.disconnect(file);
      throw new RuntimeError(msg.inputFileClosed(file.name), pos);
    }
    try {
      return this.fileOp('ВВОД ИЗ ФАЙЛА', pos, () => fs.readLine(file)); // fails at the end
    } catch (e) {
      this.disconnect(file);
      throw e;
    }
  }

  private filePrinter(file: FileHandle): Printer {
    let printer = this.files.get(file);
    if (!printer) this.files.set(file, printer = new Printer((text) => this.host.fs!.writeText(file, text)));
    return printer;
  }

  private redirect(s: Stmt & { kind: 'Redirect' }, env: Env): void {
    const devices = this.outputs[s.stream];
    let device: 'screen' | 'paper' | FileHandle;
    if (s.device.kind === 'file') {
      const fs = this.requireFs(s.pos);
      const file = device = this.fileNamed(s.device.handle, env);
      if (s.on || !devices.has(file)) { // a closed file can still be switched off
        this.fileOp(`${s.on ? 'ВКЛ' : 'ВЫКЛ'} ${STREAM_NAMES[s.stream]}`, s.pos, () => fs.tell(file)); // fails if it isn't open
      }
    } else {
      device = s.device.kind;
    }
    if (s.on) devices.add(device);
    else devices.delete(device);
  }

  /** A message of ПРОКРУТКА or СЛЕД, always on a line of its own. */
  private writeTrace(text: string): void {
    this.send('debug', this.current?.pos, (printer) => printer.message(text));
  }

  private setTrace(s: Stmt & { kind: 'Trace' }): void {
    if (s.what === 'calls') {
      this.traceCalls = s.on;
      if (!s.on) this.traceLines = false; // so says the manual
    } else if (s.what === 'lines') {
      this.traceLines = s.on;
      this.lastTraced = s;
    } else if (s.names === null) {
      this.tracedNames = { all: s.on, names: new Set() };
    } else {
      const { all, names } = this.tracedNames;
      for (const { name } of s.names) {
        if (s.on === all) names.delete(name);
        else names.add(name);
      }
    }
  }

  private traceLine(s: Stmt): void {
    if (s.kind === 'Empty' || s.kind === 'ProcDef' || s.kind === 'FuncDef' || this.paused) return;
    const last = this.lastTraced;
    if (last && s !== last && s.pos.line === last.pos.line) return;
    this.lastTraced = s;
    this.send('debug', s.pos, (printer) => printer.lineNumber(s.pos.line));
  }

  /** Report a value given to `name`, or to a part of it. */
  private traceValue(name: string, part: boolean, value: RValue): void {
    const { all, names } = this.tracedNames;
    if (all === names.has(name)) return;
    this.writeTrace(`${name}${part ? '[...]' : ''} = ${literal(value)}`);
  }

  private assign(place: Place, value: RValue, env: Env): void {
    writePlace(place, value, env);
    this.traceValue(place.name, place.steps.length > 0, value);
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
    this.console.endNumbers();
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
        if (value === PI || value.kind === 'native' || value.kind === 'proc' || value.kind === 'func') continue;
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
    this.host.checkpoint?.();
    this.current = s;
    if (this.stepping) this.stepTo(s, env);
    if (this.traceLines) this.traceLine(s);
    switch (s.kind) {
      case 'Empty': return;
      case 'Trace': return this.setTrace(s);
      case 'Protect': return this.setProtection(s, env);
      case 'RedirectInput': return this.redirectInput(s, env);
      case 'Redirect': return this.redirect(s, env);
      case 'Catalogue': return this.printTo(s.direction, this.catalogue(s.all, env), env, s.pos);
      case 'Stop':
        if (this.host.debug) this.pauseAt(s, env);
        else this.write('СТОП\n');
        return;
      case 'Run':   return;                                  // ПУСК only means something at a pause
      case 'Exit':  throw EXIT;
      case 'Assign':
        if (this.appendInPlace(s.target, s.value, env)) return;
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
          this.write('СРАБОТАЛ КОНТРОЛЬ\n');
          throw new RuntimeError(msg.assertionFailed, s.pos);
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
          throw new RuntimeError(msg.expectsGot('ОТКРЫТЬ', 'path', path), s.pos);
        }
        this.checkAssignable(s.handle, env, s.pos);
        const old = env.peek(s.handle);
        const handle: FileHandle = { name: s.handle };
        this.fileOp('ОТКРЫТЬ', s.pos, () => {
          fs.open(path.value, handle);
          if (old.kind === 'file' && !old.copied) fs.close(old.handle); // out of reach from now on
        });
        this.openedAs.set(s.handle, handle);
        const file: RValue = { kind: 'file', handle };
        env.set(s.handle, file);
        this.traceValue(s.handle, false, file);
        return;
      }
      case 'FileClose': {
        const fs = this.requireFs(s.pos);
        this.fileOp('ЗАКРЫТЬ', s.pos, () => s.handle === null ? fs.closeAll() : fs.close(this.fileNamed(s.handle, env)));
        return;
      }
      case 'FileErase': {
        const fs = this.requireFs(s.pos);
        const path = this.evalExpr(s.path, env);
        if (path.kind !== 'text') {
          throw new RuntimeError(msg.expectsGot('СТЕРЕТЬ', 'path', path), s.pos);
        }
        this.fileOp('СТЕРЕТЬ', s.pos, () => fs.erase(path.value));
        return;
      }
      case 'FilePosition': {
        const fs = this.requireFs(s.pos);
        const handle = this.evalExpr(s.handle, env);
        if (handle.kind !== 'text' && handle.kind !== 'file') throw new RuntimeError(msg.fileNameNotText('ПОЗИЦИЯ'), s.handle.pos);
        const file = handle.kind === 'file' ? handle.handle : this.fileNamed(handle.value, env);
        const v = this.evalExpr(s.value, env);
        if (v.kind !== 'int') {
          throw new RuntimeError(msg.expectsGot('ПОЗИЦИЯ', 'integer', v), s.pos);
        }
        this.fileOp('ПОЗИЦИЯ', s.pos, () => fs.seek(file, Number(v.value)));
        return;
      }
    }
  }

  /** The file that a program calls `name`. If there is none, using the result says so. */
  private fileNamed(name: string, env: Env): FileHandle {
    const key = normalize(name);
    const v = env.peek(key);
    return v.kind === 'file' ? v.handle : this.openedAs.get(key) ?? { name: key };
  }

  private requireFs(pos: Pos): FileSystem {
    if (!this.host.fs) {
      throw new RuntimeError(msg.filesUnavailable, pos);
    }
    return this.host.fs;
  }

  /** Run a file-system operation, attaching the position and statement name to its errors. */
  private fileOp<T>(name: string, pos: Pos, operation: () => T): T {
    try {
      return operation();
    } catch (e) {
      throw new RuntimeError(msg.within(name, errorText(e)), pos);
    }
  }

  private checkAssignable(name: string, env: Env, pos: Pos): void {
    switch (env.protection(name)) {
      case 'loop': throw new RuntimeError(msg.loopVariableProtected(name, !env.owns(name)), pos);
      case 'param':
        if (!this.paused) throw new RuntimeError(msg.parameterProtected(name), pos); // the debugger may
        return;
      case 'full': throw new RuntimeError(msg.nameProtected(name), pos);
      case 'ask':
        this.write(`${name}: ПРИСВАИВАТЬ (Д/Н)? `);
        if (!/^\s*Д/i.test(this.readLine() ?? '')) throw new RuntimeError(msg.assignmentRefused(name), pos);
        return;
    }
    if (env.peek(name).kind === 'native' && STANDARD.has(name)) throw new RuntimeError(msg.builtInProtected(name), pos);
  }

  private setProtection(s: Stmt & { kind: 'Protect' }, env: Env): void {
    for (const { name, pos } of s.names) {
      const now = env.protection(name);
      if (now === 'loop' || now === 'param' || (STANDARD.has(name) && env.peek(name).kind === 'native')) {
        throw new RuntimeError(msg.protectionFixed(name), pos);
      }
      if (s.level === null) {
        env.unprotect(name);
      } else {
        if (!env.has(name)) env.set(name, EMPTY);
        env.protect(name, s.level);
      }
    }
  }

  /** What КАТАЛОГ ИМЕН prints: names in use, marked if traced (*) or protected
   *  (П, Ч for "ask", А for a loop variable or input parameter). */
  private catalogue(all: boolean, env: Env): string {
    const routines: string[] = [], names: string[] = [];
    const seen = new Set<string>();
    for (const scope of env === this.global ? [env] : [env, this.global]) {
      for (const name of scope.names()) {
        const value = scope.peek(name);
        if (seen.has(name) || value.kind === 'native' || value === PI) continue;
        seen.add(name);
        if (value.kind === 'empty' && !all) continue;
        const level = scope.protection(name);
        const letter = level === 'full' ? 'П' : level === 'ask' ? 'Ч' : level ? 'А' : null;
        const marks = `${this.tracedNames.names.has(name) && !this.tracedNames.all ? '*' : ' '}${letter ? `(${letter})` : '   '}`;
        (value.kind === 'proc' || value.kind === 'func' ? routines : names)
          .push(`${marks} ${name.padEnd(20, '.')} ${SHORT_KINDS[value.kind]}\n`);
      }
    }
    return (routines.length > 0 ? `-- КАТАЛОГ ПРОЦЕДУР --\n${routines.join('')}` : '')
      + `-- КАТАЛОГ ИМЕН --\n${names.join('')}`;
  }

  /** Give a loop variable each of `values` in turn. Only the loop may change it meanwhile. */
  private countLoop(name: string, values: Iterable<RValue>, env: Env, pos: Pos, runBody: () => boolean): void {
    this.checkAssignable(name, env, pos);
    if (!env.has(name)) env.set(name, EMPTY);
    const release = env.protect(name, 'loop');
    try {
      for (const v of values) {
        env.set(name, v);
        this.traceValue(name, false, v);
        if (!runBody()) return;
      }
    } finally {
      release();
    }
  }

  private evalLoop(header: LoopHeader, body: Stmt[], env: Env): void {
    const runBody = (): boolean => {
      this.host.checkpoint?.();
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
        if (n.kind !== 'int') throw new RuntimeError(msg.expects('ПОВТОР', 'integer'), header.pos);
        if (n.value < 0n) throw new RuntimeError(msg.repeatNegative(n.value), header.pos);
        for (let i = 0; i < n.value; i++) if (!runBody()) return;
        return;
      }
      case 'ForRange': {
        const from = this.evalExpr(header.from, env);
        const to = this.evalExpr(header.to, env);
        const step = header.step ? this.evalExpr(header.step, env) : rInt(1);
        if (!isNumber(from) || !isNumber(to) || !isNumber(step)) {
          throw new RuntimeError(msg.countingLoopNeedsNumbers, header.pos);
        }
        if (step.value == 0) throw new RuntimeError(msg.zeroStep, header.pos);
        return this.countLoop(header.varName, progression(from, to, step), env, header.pos, runBody);
      }
      case 'ForIn': {
        const coll = this.evalExpr(header.collection, env);
        const items: RValue[] =
          coll.kind === 'tuple' || coll.kind === 'set' ? coll.items :
          coll.kind === 'text' ? Array.from(coll.value).map(rText) :
          (() => { throw new RuntimeError(msg.expectsGot('ДЛЯ … ИЗ', 'collection', coll), header.pos); })();
        return this.countLoop(header.varName, items, env, header.pos, runBody);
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
        parts.push(displayItem(v, w, p));
      } catch (e) {
        if (!(e instanceof RangeError) || isStackOverflow(e)) throw e;
        throw new RuntimeError(msg.badFormat, it.expr.pos);
      }
    }
    this.printTo(s.direction, parts.join('') + (s.suppressNewline ? '' : '\n'), env, s.pos);
  }

  private printTo(direction: OutputDirection, text: string, env: Env, pos: Pos): void {
    if (direction.kind === 'default') {
      this.send('program', pos, (printer) => printer.write(text));
    } else if (direction.kind === 'file') {
      this.requireFs(pos);
      const file = this.fileNamed(direction.handle, env);
      this.fileOp('ВЫВОД В ФАЙЛ', pos, () => this.filePrinter(file).write(text));
    } else {
      this.console.write(text); // there is no printer, so НА БУМАГУ comes here too
    }
  }

  private evalInput(s: Stmt & { kind: 'Input' }, env: Env): void {
    if (s.direction.kind === 'dzu') throw new RuntimeError(msg.unsupported('ВВОД ИЗ ДЗУ'), s.pos);
    // Source-of-bytes: console or open file. The web playground has neither
    // stdin nor an fs, so all branches do The Right Thing when missing.
    // Null means end of input, which is distinct from a blank line.
    const readLine = (): string | null => {
      if (s.direction.kind === 'file') {
        const fs = this.requireFs(s.pos);
        const handle = this.fileNamed(s.direction.handle, env);
        return this.fileOp('ВВОД ИЗ ФАЙЛА', s.pos, () => fs.readLine(handle)); // fails at the end
      }
      if (this.inputFile) return this.readInputFile(this.inputFile, s.pos);
      if (this.inputPrompt && s.direction.kind === 'console') this.write(this.inputPrompt);
      return this.readLine();
    };

    if (s.mode === 'texts') {
      for (const t of s.targets) this.evalAssign(t, rText(readLine() ?? ''), env);
      return;
    }
    if (s.mode === 'data') {
      const reader = new DataReader(readLine);
      for (const t of s.targets) {
        let v: RValue;
        try {
          v = reader.next() ?? EMPTY;
        } catch (e) {
          throw e instanceof RuntimeError && !e.pos ? new RuntimeError(e.text, s.pos) : e;
        }
        this.evalAssign(t, v, env);
      }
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
      this.evalAssign(t, tok === null ? EMPTY : wordValue(tok), env);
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
        throw new RuntimeError(msg.compoundAssignment(target.segments.join("'")), target.pos);
      }
      this.checkAssignable(target.segments[0]!, env, target.pos);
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
      from: slice.from ? this.evalBound(slice.from, env) : null,
      to:   slice.to   ? this.evalBound(slice.to,   env) : null,
    };
  }

  private evalBound(e: Expr, env: Env): number {
    const v = requireValue(e, this.evalExpr(e, env));
    if (!isNumber(v)) throw new RuntimeError(msg.sliceBoundNotNumber(v), e.pos);
    return Math.trunc(Number(v.value));
  }

  /** `Т + <…> -> Т` on tuples, without copying Т every time. */
  private appendInPlace(target: LValue, value: Expr, env: Env): boolean {
    if (target.kind !== 'Name' || target.segments.length !== 1) return false;
    if (value.kind !== 'BinOp' || value.op !== 'add' || value.left.kind !== 'Name') return false;
    const name = target.segments[0]!;
    if (value.left.segments.length !== 1 || value.left.segments[0] !== name || hasCall(value.right)) return false;
    if (env.peek(name).kind !== 'tuple') return false;
    this.checkAssignable(name, env, target.pos);

    const right = requireValue(value.right, this.evalExpr(value.right, env));
    const left = env.peek(name) as RValue & { kind: 'tuple' };
    if (right.kind !== 'tuple') throw new RuntimeError(msg.operatorUndefined('+', left, right), value.pos);
    if (left.owned) for (const x of right.items) left.items.push(x);
    else env.setOwned(name, { kind: 'tuple', items: [...left.items, ...right.items] });
    this.traceValue(name, false, env.peek(name));
    return true;
  }

  private evalAssign(target: LValue, value: RValue, env: Env): void {
    this.assign(this.resolve(target, env), value, env);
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
          throw new RuntimeError(msg.compoundName(e.segments.join("'")), e.pos);
        }
        return env.get(e.segments[0]!);
      case 'UnOp':
        if (e.op === 'at') return this.evalPosition(e.operand, env, e.pos);
        return this.evalUnary(e.op, requireValue(e.operand, this.evalInside(e.operand, env)), e.pos);
      case 'BinOp': return this.evalBinary(e.op, e.left, e.right, env, e.pos);
      case 'Index': {
        const obj = requireValue(e.obj, this.evalInside(e.obj, env, e.index));
        return indexValue(obj, requireValue(e.index, this.evalExpr(e.index, env)), e.pos);
      }
      case 'Slice': {
        const obj = requireValue(e.obj, this.evalInside(e.obj, env, e.from, e.to));
        const { from, to } = this.evalBounds(e, env);
        return sliceValue(obj, from, to, e.pos);
      }
      case 'Field': {
        const obj = requireValue(e.obj, this.evalExpr(e.obj, env));
        if (obj.kind !== 'record') {
          throw new RuntimeError(msg.fieldNeedsRecord(e.field, obj), e.pos);
        }
        return fieldOf(obj, e.field, e.pos);
      }
      case 'Call': return this.callExpr(e.callee, e.args, env, e.pos);
    }
  }

  /** `@Ф` — the current position in a file. */
  private evalPosition(operand: Expr, env: Env, pos: Pos): RValue {
    const fs = this.requireFs(pos);
    const v = this.fileArg(operand, env);
    if (v.kind !== 'file') throw new RuntimeError(msg.notFile('@', v), operand.pos);
    return rInt(this.fileOp('@', pos, () => fs.tell(v.handle)));
  }

  /** Evaluate an operand that should be a file. A name stands for the file opened under it,
   *  unless the variable holds a text, which is then the name. Other values come back as they are. */
  private fileArg(e: Expr, env: Env): RValue {
    const v = this.evalInside(e, env);
    if (v.kind === 'file') return v;
    if (v.kind === 'text') return { kind: 'file', handle: this.fileNamed(v.value, env) };
    return e.kind === 'Name' ? { kind: 'file', handle: this.fileNamed(e.segments.join("'"), env) } : v;
  }

  /** Evaluate an operand only to look inside it. `next` and `last` will be evaluated
   *  while its value is still held; see Env for why a call there matters. */
  private evalInside(e: Expr, env: Env, next: Expr | null = null, last: Expr | null = null): RValue {
    if (e.kind === 'Name' && e.segments.length === 1 && !hasCall(next) && !hasCall(last)) return env.peek(e.segments[0]!);
    return this.evalExpr(e, env);
  }

  private evalUnary(op: 'neg' | 'not' | 'len', v: RValue, pos: Pos): RValue {
    switch (op) {
      case 'neg':
        if (v.kind === 'int')  return rInt(-v.value);
        if (v.kind === 'real') return rReal(-v.value);
        throw new RuntimeError(msg.minusNeedsNumber(v), pos);
      case 'not':
        if (v.kind === 'logical') return rLog(!v.value);
        throw new RuntimeError(msg.expectsGot('НЕ', 'logical', v), pos);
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
    if ((l.kind === 'empty' || r.kind === 'empty') && op !== 'eq' && op !== 'neq' && op !== 'kind' && op !== 'in') {
      requireValue(lE, l);
      requireValue(rE, r);
    }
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
          throw new RuntimeError(msg.intDivNeedsIntegers, pos);
        }
        if (r.value === 0n) throw new RuntimeError(msg.divisionByZero, pos);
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
    throw new RuntimeError(msg.operatorUndefined('+', l, r), pos);
  }

  private subOp(l: RValue, r: RValue, pos: Pos): RValue {
    if ((l.kind === 'int' || l.kind === 'real') && (r.kind === 'int' || r.kind === 'real')) {
      return arithmetic('sub', l, r, pos);
    }
    if (l.kind === 'set' && r.kind === 'set') {
      return rSet(l.items.filter((x) => !r.items.some((y) => equals(x, y))));
    }
    throw new RuntimeError(msg.operatorUndefined('-', l, r), pos);
  }

  private mulOp(l: RValue, r: RValue, pos: Pos): RValue {
    if ((l.kind === 'int' || l.kind === 'real') && (r.kind === 'int' || r.kind === 'real')) {
      return arithmetic('mul', l, r, pos);
    }
    if (l.kind === 'set' && r.kind === 'set') {
      return rSet(l.items.filter((x) => r.items.some((y) => equals(x, y))));
    }
    throw new RuntimeError(msg.operatorUndefined('*', l, r), pos);
  }

  // -------- calls --------

  /** Natives don't know where they were called from; their errors get `pos` here. */
  private callNative(callee: RValue & { kind: 'native' }, args: RValue[], pos: Pos): RValue {
    if (callee.arity !== null && args.length !== callee.arity) {
      throw new RuntimeError(msg.nativeArity(callee.name, callee.arity, args.length), pos);
    }
    try {
      return callee.fn(args);
    } catch (e) {
      if (!(e instanceof Error) || isStackOverflow(e)) throw e; // not an Error: the host is stopping us
      if (e instanceof RapiraError) throw new RuntimeError(e.text, e.pos ?? pos);
      if (e instanceof RangeError) throw new RuntimeError(msg.badArgument(callee.name), pos);
      throw new RuntimeError(msg.within(callee.name, errorText(e)), pos);
    }
  }

  private nativeArgs(name: string, argsE: Expr[], env: Env): RValue[] {
    return argsE.map((a, i) => i === 0 && TAKES_FILE.has(name) ? this.fileArg(a, env) : this.evalExpr(a, env));
  }

  private notCallable(calleeE: Expr, callee: RValue, pos: Pos): RuntimeError {
    const name = calleeE.kind === 'Name' ? calleeE.segments.join("'") : null;
    if (callee.kind === 'empty' && name !== null && UNSUPPORTED.has(name)) {
      return new RuntimeError(msg.unsupported(name), pos);
    }
    return new RuntimeError(callee.kind === 'empty' ? msg.notDefined(name) : msg.notCallable(name, callee), pos);
  }

  private callExpr(calleeE: Expr, argsE: Expr[], env: Env, pos: Pos): RValue {
    const callee = this.evalExpr(calleeE, env);
    if (callee.kind === 'native') return this.callNative(callee, this.nativeArgs(callee.name, argsE, env), pos);
    if (callee.kind === 'func') {
      const args = argsE.map((a) => this.evalExpr(a, env));
      return this.runFunc(callee.def, args, pos, calledName(calleeE));
    }
    if (callee.kind === 'proc') {
      throw new RuntimeError(msg.procedureAsFunction(callee.def.name), pos);
    }
    throw this.notCallable(calleeE, callee, pos);
  }

  private callProcStatement(calleeE: Expr, argsE: Expr[], env: Env, pos: Pos): void {
    const callee = this.evalExpr(calleeE, env);
    if (callee.kind === 'native') {
      this.callNative(callee, this.nativeArgs(callee.name, argsE, env), pos); // ignore return
      return;
    }
    if (callee.kind === 'proc') {
      this.runProc(callee.def, argsE, env, pos, calledName(calleeE));
      return;
    }
    if (callee.kind === 'func') {
      // Calling a func as a statement: legal, result discarded.
      const args = argsE.map((a) => this.evalExpr(a, env));
      this.runFunc(callee.def, args, pos, calledName(calleeE));
      return;
    }
    throw this.notCallable(calleeE, callee, pos);
  }

  private runFunc(def: FuncDef, args: RValue[], pos: Pos, name: string): RValue {
    if (args.length !== def.params.length) {
      throw new RuntimeError(msg.arity(def.name, def.params.length, args.length), pos);
    }
    const local = new Env(this.global);
    def.params.forEach((p, i) => { local.declare(p.name, args[i]!); local.protect(p.name, 'param'); });
    for (const n of def.locals) local.declare(n, EMPTY);
    this.calls.push(def.name);
    if (this.traceCalls) this.writeTrace(`${name}(${args.map((v) => literal(v)).join(', ')})`);
    try {
      this.runRoutineBody(def.body, local);
      const result = this.evalExpr(def.result, local);
      if (this.traceCalls) this.writeTrace(`${name} => ${literal(result)}`);
      this.calls.pop();
      return result;
    } catch (e) {
      throw isStackOverflow(e) ? tooDeep(pos) : e;
    }
  }

  /** ВЫХОД leaves the enclosing routine only; РЕЗ and out/inout write-back still happen. */
  private runRoutineBody(body: Stmt[], local: Env): void {
    this.host.checkpoint?.();
    try {
      for (const s of body) this.evalStmt(s, local);
    } catch (e) {
      if (e !== EXIT) throw e;
    }
  }

  private runProc(def: ProcDef, argsE: Expr[], callerEnv: Env, pos: Pos, name: string): void {
    if (argsE.length !== def.params.length) {
      throw new RuntimeError(msg.arity(def.name, def.params.length, argsE.length), pos);
    }
    const local = new Env(this.global);
    // Bind each parameter according to its mode.
    const outputs: { param: Param; place: Place }[] = [];
    def.params.forEach((p, i) => {
      const argExpr = argsE[i]!;
      if (p.mode === 'in') {
        local.declare(p.name, this.evalExpr(argExpr, callerEnv));
        local.protect(p.name, 'param');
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
    if (this.traceCalls) {
      const shown = def.params.map((p) => {
        const place = outputs.find((o) => o.param === p)?.place;
        const target = place ? `${place.name}${place.steps.length > 0 ? '[...]' : ''}` : '';
        return p.mode === 'out' ? target : `${target}${place ? ' = ' : ''}${literal(local.peek(p.name))}`;
      });
      this.writeTrace(`${name}(${shown.join(', ')})`);
    }
    try {
      this.runRoutineBody(def.body, local);
      this.calls.pop();
      if (this.traceCalls) this.writeTrace(`КОНЕЦ РАБОТЫ "${name}"`);
    } catch (e) {
      throw isStackOverflow(e) ? tooDeep(pos) : e;
    }

    // Write back out / inout parameters to the places resolved at the call.
    for (const { param, place } of outputs) this.assign(place, local.get(param.name), callerEnv);
  }

  private exprToLValue(e: Expr): LValue {
    switch (e.kind) {
      case 'Name':  return { kind: 'Name',  segments: e.segments, pos: e.pos };
      case 'Index': return { kind: 'Index', obj: this.exprToLValue(e.obj), index: e.index, pos: e.pos };
      case 'Slice': return { kind: 'Slice', obj: this.exprToLValue(e.obj), from: e.from, to: e.to, pos: e.pos };
      case 'Field': return { kind: 'Field', obj: this.exprToLValue(e.obj), field: e.field, pos: e.pos };
      default: throw new RuntimeError(msg.outputNeedsPlace, e.pos);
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
