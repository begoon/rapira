import type { ProcDef, FuncDef } from './ast.ts';
import type { FileHandle } from './fs.ts';
import { RuntimeError, type Pos } from './errors.ts';
import { KIND_NAMES, msg } from './messages.ts';

export type RValue =
  | { kind: 'int';     value: bigint }                   // arbitrary precision (§2.2)
  | { kind: 'real';    value: number }
  | { kind: 'logical'; value: boolean }
  | { kind: 'text';    value: string }
  | { kind: 'tuple';   items: RValue[]; owned?: boolean } // `owned`: see Env
  | { kind: 'set';     items: RValue[] }                  // canonical-form deduped
  | { kind: 'record';  fields: ReadonlyMap<string, RValue> }
  | { kind: 'empty' }
  | { kind: 'file';    handle: FileHandle; copied?: boolean } // `copied`: see Env
  | { kind: 'proc';    def: ProcDef }
  | { kind: 'func';    def: FuncDef }
  | { kind: 'native';  name: string; arity: number | null; fn: NativeFn };

export type NativeFn = (args: RValue[]) => RValue;

export const EMPTY: RValue = { kind: 'empty' };
export const YES:   RValue = { kind: 'logical', value: true };
export const NO:    RValue = { kind: 'logical', value: false };

/** Build an integer. A `number` argument must already be integral. */
export const rInt  = (n: number | bigint): RValue => {
  if (typeof n === 'number' && !Number.isInteger(n)) {
    throw new RuntimeError(msg.notInteger(n));
  }
  return { kind: 'int', value: BigInt(n) };
};
export const rReal = (n: number): RValue => ({ kind: 'real', value: n });
export const rText = (s: string): RValue => ({ kind: 'text', value: s });
export const rLog  = (b: boolean): RValue => (b ? YES : NO);
export const rTuple = (xs: RValue[]): RValue => ({ kind: 'tuple', items: xs });
export const rSet   = (xs: RValue[]): RValue => ({ kind: 'set',   items: dedupe(xs) });

/** What ВИД returns and ВИДА compares. */
export function typeName(v: RValue): string {
  return KIND_NAMES[v.kind].ru;
}

/** Deep universal equality (`=` operator). */
export function equals(a: RValue, b: RValue): boolean {
  if (a === b) return true;
  // numeric coercion between int and real
  if ((a.kind === 'int' || a.kind === 'real') && (b.kind === 'int' || b.kind === 'real')) {
    return a.value == b.value; // loose: exact across bigint / number
  }
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case 'logical': return a.value === (b as typeof a).value;
    case 'text':    return a.value === (b as typeof a).value;
    case 'tuple': {
      const ai = a.items, bi = (b as typeof a).items;
      if (ai.length !== bi.length) return false;
      return ai.every((x, i) => equals(x, bi[i]!));
    }
    case 'set': {
      const ai = a.items, bi = (b as typeof a).items;
      if (ai.length !== bi.length) return false;
      return ai.every((x) => bi.some((y) => equals(x, y)));
    }
    case 'record': {
      const af = a.fields, bf = (b as typeof a).fields;
      if (af.size !== bf.size) return false;
      for (const [k, v] of af) {
        const bv = bf.get(k);
        if (bv === undefined || !equals(v, bv)) return false;
      }
      return true;
    }
    case 'empty':   return true;
    case 'file':    return a.handle === (b as typeof a).handle;
    case 'proc':    return a.def === (b as typeof a).def;
    case 'func':    return a.def === (b as typeof a).def;
    case 'native':  return a.fn  === (b as typeof a).fn;
    default:        return false;
  }
}

/** Comparison for the `<`, `>`, `<=`, `>=` operators (numbers only per spec §2.5). */
export function compareNumeric(a: RValue, b: RValue, pos: Pos): number {
  if ((a.kind !== 'int' && a.kind !== 'real') || (b.kind !== 'int' && b.kind !== 'real')) {
    throw new RuntimeError(msg.comparesNumbersOnly(a, b), pos);
  }
  return a.value < b.value ? -1 : a.value > b.value ? 1 : 0;
}

/** Returns true for ИЗ (membership): char in text, element in tuple/set. */
export function isMember(needle: RValue, haystack: RValue, pos: Pos): boolean {
  switch (haystack.kind) {
    case 'tuple':
    case 'set':
      return haystack.items.some((x) => equals(x, needle));
    case 'text':
      if (needle.kind !== 'text' || needle.value.length !== 1) return false;
      return haystack.value.includes(needle.value);
    default:
      throw new RuntimeError(msg.membershipNeedsCollection(haystack), pos);
  }
}

/** Length / cardinality / # operator. */
export function len(v: RValue, pos: Pos): number {
  switch (v.kind) {
    case 'text':  return v.value.length;
    case 'tuple':
    case 'set':   return v.items.length;
    default: throw new RuntimeError(msg.lengthNeedsCollection(v), pos);
  }
}

export function isTruthy(v: RValue, pos: Pos): boolean {
  if (v.kind === 'logical') return v.value;
  if (v.kind === 'empty')   return false;
  throw new RuntimeError(msg.conditionNotLogical(v), pos);
}

/** How ВЫВОД shows a value (§28; manual, 5.3.10). A text has quotes only inside a tuple,
 *  set or record, which are shown as they are written in a program. */
export function display(v: RValue): string {
  switch (v.kind) {
    case 'int':     return String(v.value);
    case 'real':    return formatReal(v.value);
    case 'logical': return v.value ? 'да' : 'нет';
    case 'text':    return v.value;
    case 'tuple':   return `<${v.items.map(displayInside).join(', ')}>`;
    case 'set':     return `<*${v.items.map(displayInside).join(', ')}*>`;
    case 'record':  return `<¤ ${[...v.fields].map(([name, x]) => `${name}: ${displayInside(x)}`).join(', ')} ¤>`;
    case 'empty':   return '.пусто';
    case 'file':    return `<файл ${v.handle.name}>`;
    case 'proc':    return `<процедура ${v.def.name}>`;
    case 'func':    return `<функция ${v.def.name}>`;
    case 'native':  return `<встр.функция ${v.name}>`;
  }
}

/** `display` with quotes round a text, so that "1" and 1 differ. */
export function displayInside(v: RValue): string {
  return v.kind === 'text' ? `"${v.value.replaceAll('"', '""')}"` : display(v);
}

function formatReal(n: number): string {
  if (Number.isNaN(n)) return 'NaN';
  if (!Number.isFinite(n)) return n > 0 ? '+∞' : '-∞';
  // Use exponential form for very large / very small; otherwise fixed.
  const abs = Math.abs(n);
  if (abs >= MAX_FIXED) return exponential(n);
  if (Number.isInteger(n)) return n.toFixed(1); // distinguish from integer display
  if (abs < 1e-4 || abs >= 1e15) return exponential(n);
  return String(n);
}

/** `toFixed` gives up on numbers from here on. */
const MAX_FIXED = 1e21;

/** As on the Agat: a mantissa from 0.1 to 1 and a Russian Е, `0.9227Е126`. */
function exponential(n: number): string {
  const [mantissa, exponent] = Math.abs(n).toExponential().split('e') as [string, string];
  const e = Number(exponent) + 1;
  return `${n < 0 ? '-' : ''}0.${mantissa.replace('.', '')}Е${e < 0 ? '-' : ''}${String(Math.abs(e)).padStart(2, '0')}`;
}

/** An item of ВЫВОД, with its `:width:precision` if any (manual, 5.3.10). A number has a space
 *  before it, which keeps it apart from its neighbour, unless it fits the width given.
 *  Numbers are moved to the right of their column, other values to the left, and a text
 *  that is too long is cut. So is the fraction of a real number, unless a precision is given. */
export function displayItem(v: RValue, width: number | null, precision: number | null): string {
  if (v.kind !== 'int' && v.kind !== 'real') {
    const text = display(v);
    if (width === null || width <= 0) return text;
    return v.kind === 'text' ? text.slice(0, width).padEnd(width, ' ') : text.padEnd(width, ' ');
  }
  let s = display(v);
  if (precision !== null) {
    if (v.kind === 'int') s = precision > 0 ? `${v.value}.${'0'.repeat(precision)}` : s;
    else if (Math.abs(v.value) < MAX_FIXED) s = v.value.toFixed(precision);
  } else if (v.kind === 'real' && width) {
    s = shortenReal(s, width);
  }
  return width && s.length <= width ? s.padStart(width, ' ') : ` ${s}`;
}

/** Drop last digits of the fraction to fit `width`, but not all of them: 12.345 → 12.3,
 *  0.1234Е30 → 0.1Е30. If that isn't enough, the number stays whole. */
function shortenReal(s: string, width: number): string {
  const [, whole, fraction, exponent = ''] = /^(-?\d+\.)(\d+)(Е.*)?$/.exec(s) ?? [];
  if (whole === undefined || fraction === undefined) return s;
  const room = width - whole.length - exponent.length;
  return room >= 1 ? whole + fraction.slice(0, room) + exponent : s;
}

function dedupe(xs: RValue[]): RValue[] {
  const out: RValue[] = [];
  for (const x of xs) if (!out.some((y) => equals(x, y))) out.push(x);
  return out;
}

/** Integer powers beyond this many bits are refused rather than left to exhaust memory. */
const MAX_POWER_BITS = 10_000_000;

function intPower(base: bigint, exp: bigint, pos: Pos): RValue {
  if (exp === 0n || base === 1n) return rInt(1);
  if (base === -1n) return rInt(exp % 2n === 0n ? 1 : -1);
  if (exp < 0n) {
    if (base === 0n) throw new RuntimeError(msg.divisionByZero, pos);
    return rReal(Number(base) ** Number(exp));
  }
  if (base === 0n) return rInt(0);
  const magnitude = base < 0n ? -base : base;
  if ((magnitude.toString(2).length - 1) * Number(exp) > MAX_POWER_BITS) {
    throw new RuntimeError(msg.powerTooLarge, pos);
  }
  return rInt(base ** exp);
}

/**
 * Numeric `+ - * / **`. Integers stay exact. `/` on two integers yields an
 * integer when it divides evenly: the spec's own СТЕПЕНЬ example (Appendix 4)
 * tests evenness with `N/2 ВИДА 0`.
 */
export function arithmetic(op: 'add' | 'sub' | 'mul' | 'div' | 'pow', a: RValue, b: RValue, pos: Pos): RValue {
  if ((a.kind !== 'int' && a.kind !== 'real') || (b.kind !== 'int' && b.kind !== 'real')) {
    throw new RuntimeError(msg.needsNumbers(a, b), pos);
  }
  if (op === 'div' && b.value == 0) throw new RuntimeError(msg.divisionByZero, pos);
  if (a.kind === 'int' && b.kind === 'int') {
    switch (op) {
      case 'add': return rInt(a.value + b.value);
      case 'sub': return rInt(a.value - b.value);
      case 'mul': return rInt(a.value * b.value);
      case 'pow': return intPower(a.value, b.value, pos);
      case 'div':
        if (a.value % b.value === 0n) return rInt(a.value / b.value);
    }
  }
  const x = Number(a.value), y = Number(b.value);
  switch (op) {
    case 'add': return rReal(x + y);
    case 'sub': return rReal(x - y);
    case 'mul': return rReal(x * y);
    case 'div': return rReal(x / y);
    case 'pow': return rReal(x ** y);
  }
}

/** 1-based indexing into tuple/text. */
export function indexValue(obj: RValue, index: RValue, pos: Pos): RValue {
  if (index.kind !== 'int') throw new RuntimeError(msg.indexNotInteger, pos);
  const i = Number(index.value);
  if (obj.kind === 'tuple') {
    if (i < 1 || i > obj.items.length) throw new RuntimeError(msg.indexOutOfRange(i, obj.items.length), pos);
    return obj.items[i - 1]!;
  }
  if (obj.kind === 'text') {
    if (i < 1 || i > obj.value.length) throw new RuntimeError(msg.indexOutOfRange(i, obj.value.length), pos);
    return rText(obj.value[i - 1]!);
  }
  throw new RuntimeError(msg.cannotIndex(obj), pos);
}

/** Bounds of a slice in a value of length `n`. An omitted end is the end of the value,
 *  and only then may the slice be empty: `Т[2:]` when Т has one element. */
function sliceBounds(from: number | null, to: number | null, n: number, pos: Pos): [number, number] {
  const a = from ?? 1, b = to ?? n;
  const open = from === null || to === null;
  if (a < 1 || b > n || a > b + (open ? 1 : 0)) throw new RuntimeError(msg.sliceOutOfRange(a, b, n), pos);
  return [a, b];
}

/** Slice [a:b] inclusive on tuple/text, 1-based; null where a bound is omitted. */
export function sliceValue(obj: RValue, from: number | null, to: number | null, pos: Pos): RValue {
  if (obj.kind === 'tuple') {
    const [a, b] = sliceBounds(from, to, obj.items.length, pos);
    return rTuple(obj.items.slice(a - 1, b));
  }
  if (obj.kind === 'text') {
    const [a, b] = sliceBounds(from, to, obj.value.length, pos);
    return rText(obj.value.slice(a - 1, b));
  }
  throw new RuntimeError(msg.cannotSlice(obj), pos);
}

/** Replace items in a tuple/text by index for assignment targets. */
export function withIndexAssigned(obj: RValue, idx: RValue, value: RValue, pos: Pos): RValue {
  if (idx.kind !== 'int') throw new RuntimeError(msg.indexNotInteger, pos);
  const i = Number(idx.value);
  if (obj.kind === 'tuple') {
    if (i < 1 || i > obj.items.length) throw new RuntimeError(msg.indexOutOfRange(i, obj.items.length), pos);
    const next = obj.items.slice();
    next[i - 1] = value;
    return rTuple(next);
  }
  if (obj.kind === 'text') {
    if (value.kind !== 'text' || value.value.length !== 1) {
      throw new RuntimeError(msg.elementNeedsCharacter, pos);
    }
    if (i < 1 || i > obj.value.length) throw new RuntimeError(msg.indexOutOfRange(i, obj.value.length), pos);
    return rText(obj.value.slice(0, i - 1) + value.value + obj.value.slice(i));
  }
  throw new RuntimeError(msg.cannotAssignIndex(obj), pos);
}

/** Return a new record with one field updated/added. Field name should already
 *  be in canonical form (upper-case via `normalize`). */
export function withFieldAssigned(obj: RValue, field: string, value: RValue, pos: Pos): RValue {
  if (obj.kind !== 'record') {
    throw new RuntimeError(msg.cannotAssignField(obj), pos);
  }
  const next = new Map(obj.fields);
  next.set(field, value);
  return { kind: 'record', fields: next };
}

/** The slice keeps its length: the new value must have the same (manual, 5.2.3). */
export function withSliceAssigned(obj: RValue, from: number | null, to: number | null, value: RValue, pos: Pos): RValue {
  const bounds = (n: number, given: number): [number, number] => {
    const [a, b] = sliceBounds(from, to, n, pos);
    if (b - a + 1 !== given) throw new RuntimeError(msg.sliceLength(b - a + 1, given), pos);
    return [a, b];
  };
  if (obj.kind === 'tuple') {
    if (value.kind !== 'tuple') throw new RuntimeError(msg.sliceNeedsTuple, pos);
    const [a, b] = bounds(obj.items.length, value.items.length);
    return rTuple([...obj.items.slice(0, a - 1), ...value.items, ...obj.items.slice(b)]);
  }
  if (obj.kind === 'text') {
    if (value.kind !== 'text') throw new RuntimeError(msg.sliceNeedsText, pos);
    const [a, b] = bounds(obj.value.length, value.value.length);
    return rText(obj.value.slice(0, a - 1) + value.value + obj.value.slice(b));
  }
  throw new RuntimeError(msg.cannotAssignSlice(obj), pos);
}
