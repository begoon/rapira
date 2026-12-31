import type { ProcDef, FuncDef } from './ast.ts';
import { RuntimeError, type Pos } from './errors.ts';

export type RValue =
  | { kind: 'int';     value: bigint }                   // arbitrary precision (§2.2)
  | { kind: 'real';    value: number }
  | { kind: 'logical'; value: boolean }
  | { kind: 'text';    value: string }
  | { kind: 'tuple';   items: RValue[] }
  | { kind: 'set';     items: RValue[] }                  // canonical-form deduped
  | { kind: 'record';  fields: ReadonlyMap<string, RValue> }
  | { kind: 'empty' }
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
    throw new RuntimeError(`Значение не представимо целым числом: ${n}`);
  }
  return { kind: 'int', value: BigInt(n) };
};
export const rReal = (n: number): RValue => ({ kind: 'real', value: n });
export const rText = (s: string): RValue => ({ kind: 'text', value: s });
export const rLog  = (b: boolean): RValue => (b ? YES : NO);
export const rTuple = (xs: RValue[]): RValue => ({ kind: 'tuple', items: xs });
export const rSet   = (xs: RValue[]): RValue => ({ kind: 'set',   items: dedupe(xs) });

export function typeName(v: RValue): string {
  switch (v.kind) {
    case 'int':     return 'целое';
    case 'real':    return 'дробное';
    case 'logical': return 'логич';
    case 'text':    return 'текст';
    case 'tuple':   return 'кортеж';
    case 'set':     return 'множ';
    case 'record':  return 'запись';
    case 'empty':   return 'пусто';
    case 'proc':    return 'процедура';
    case 'func':    return 'функция';
    case 'native':  return 'функция';
  }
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
    case 'proc':    return a.def === (b as typeof a).def;
    case 'func':    return a.def === (b as typeof a).def;
    case 'native':  return a.fn  === (b as typeof a).fn;
    default:        return false;
  }
}

/** Comparison for the `<`, `>`, `<=`, `>=` operators (numbers only per spec §2.5). */
export function compareNumeric(a: RValue, b: RValue, pos: Pos): number {
  if ((a.kind !== 'int' && a.kind !== 'real') || (b.kind !== 'int' && b.kind !== 'real')) {
    throw new RuntimeError(`Сравнения <, > определены только для чисел (получено: ${typeName(a)} и ${typeName(b)})`, pos);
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
      throw new RuntimeError(`ИЗ ожидает кортеж/множество/текст справа (получено: ${typeName(haystack)})`, pos);
  }
}

/** Length / cardinality / # operator. */
export function len(v: RValue, pos: Pos): number {
  switch (v.kind) {
    case 'text':  return v.value.length;
    case 'tuple':
    case 'set':   return v.items.length;
    default: throw new RuntimeError(`# ожидает текст / кортеж / множество (получено: ${typeName(v)})`, pos);
  }
}

export function isTruthy(v: RValue, pos: Pos): boolean {
  if (v.kind === 'logical') return v.value;
  if (v.kind === 'empty')   return false;
  throw new RuntimeError(`Условие должно быть логическим (получено: ${typeName(v)})`, pos);
}

/** Spec §28 textual representation used by ВЫВОД. */
export function display(v: RValue): string {
  switch (v.kind) {
    case 'int':     return String(v.value);
    case 'real':    return formatReal(v.value);
    case 'logical': return v.value ? 'да' : 'нет';
    case 'text':    return v.value;          // ВЫВОД prints text without quotes
    case 'tuple':   return '<' + v.items.map(display).join(', ') + '>';
    case 'set':     return '<*' + v.items.map(display).join(', ') + '*>';
    case 'record': {
      const parts: string[] = [];
      for (const [k, val] of v.fields) parts.push(`${k}: ${display(val)}`);
      return '<¤ ' + parts.join(', ') + ' ¤>';
    }
    case 'empty':   return '.пусто';
    case 'proc':    return `<процедура ${v.def.name}>`;
    case 'func':    return `<функция ${v.def.name}>`;
    case 'native':  return `<встр.функция ${v.name}>`;
  }
}

function formatReal(n: number): string {
  if (Number.isNaN(n)) return 'NaN';
  if (!Number.isFinite(n)) return n > 0 ? '+∞' : '-∞';
  if (Number.isInteger(n)) return n.toFixed(1); // distinguish from integer display
  // Use exponential form for very large / very small; otherwise fixed.
  const abs = Math.abs(n);
  if (abs !== 0 && (abs < 1e-4 || abs >= 1e15)) return n.toExponential();
  return String(n);
}

/** Apply :width:precision formatting (§28). Best-effort, matches Agat spirit. */
export function displayFormatted(v: RValue, width: number | null, precision: number | null): string {
  let s: string;
  if (precision !== null && (v.kind === 'int' || v.kind === 'real')) {
    s = v.kind === 'real' ? v.value.toFixed(precision)
      : precision > 0 ? `${v.value}.${'0'.repeat(precision)}`
      : String(v.value);
  } else {
    s = display(v);
  }
  if (width !== null && s.length < width) s = s.padStart(width, ' ');
  return s;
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
    if (base === 0n) throw new RuntimeError('Деление на 0', pos);
    return rReal(Number(base) ** Number(exp));
  }
  if (base === 0n) return rInt(0);
  const magnitude = base < 0n ? -base : base;
  if ((magnitude.toString(2).length - 1) * Number(exp) > MAX_POWER_BITS) {
    throw new RuntimeError('Слишком большой результат возведения в степень', pos);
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
    throw new RuntimeError(`Числовая операция требует чисел (получено: ${typeName(a)} и ${typeName(b)})`, pos);
  }
  if (op === 'div' && b.value == 0) throw new RuntimeError('Деление на 0', pos);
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
export function indexValue(obj: RValue, indices: RValue[], pos: Pos): RValue {
  let cur = obj;
  for (const idx of indices) {
    if (idx.kind !== 'int') throw new RuntimeError(`Индекс должен быть целым`, pos);
    const i = Number(idx.value);
    if (cur.kind === 'tuple') {
      if (i < 1 || i > cur.items.length) throw new RuntimeError(`Индекс ${i} вне диапазона 1..${cur.items.length}`, pos);
      cur = cur.items[i - 1]!;
    } else if (cur.kind === 'text') {
      if (i < 1 || i > cur.value.length) throw new RuntimeError(`Индекс ${i} вне диапазона 1..${cur.value.length}`, pos);
      cur = rText(cur.value[i - 1]!);
    } else {
      throw new RuntimeError(`Индексирование требует кортеж или текст`, pos);
    }
  }
  return cur;
}

/** Slice [a:b] inclusive on tuple/text. `from`/`to` are 1-based; nulls default to 1 / length. */
export function sliceValue(obj: RValue, from: number | null, to: number | null, pos: Pos): RValue {
  if (obj.kind === 'tuple') {
    const n = obj.items.length;
    const a = Math.max(1, from ?? 1);
    const b = Math.min(n, to ?? n);
    return rTuple(a > b ? [] : obj.items.slice(a - 1, b));
  }
  if (obj.kind === 'text') {
    const n = obj.value.length;
    const a = Math.max(1, from ?? 1);
    const b = Math.min(n, to ?? n);
    return rText(a > b ? '' : obj.value.slice(a - 1, b));
  }
  throw new RuntimeError(`Вырезка требует кортеж или текст (получено: ${typeName(obj)})`, pos);
}

/** Replace items in a tuple/text by index for assignment targets. */
export function withIndexAssigned(obj: RValue, indices: RValue[], value: RValue, pos: Pos): RValue {
  if (indices.length !== 1) throw new RuntimeError('Поддерживается только одномерное индексное присваивание', pos);
  const idx = indices[0]!;
  if (idx.kind !== 'int') throw new RuntimeError('Индекс должен быть целым', pos);
  const i = Number(idx.value);
  if (obj.kind === 'tuple') {
    if (i < 1 || i > obj.items.length) throw new RuntimeError(`Индекс ${i} вне диапазона 1..${obj.items.length}`, pos);
    const next = obj.items.slice();
    next[i - 1] = value;
    return rTuple(next);
  }
  if (obj.kind === 'text') {
    if (value.kind !== 'text' || value.value.length !== 1) {
      throw new RuntimeError('Присваивание элементу текста ожидает одиночный символ', pos);
    }
    if (i < 1 || i > obj.value.length) throw new RuntimeError(`Индекс ${i} вне диапазона 1..${obj.value.length}`, pos);
    return rText(obj.value.slice(0, i - 1) + value.value + obj.value.slice(i));
  }
  throw new RuntimeError(`Индексное присваивание требует кортеж или текст (получено: ${typeName(obj)})`, pos);
}

/** Return a new record with one field updated/added. Field name should already
 *  be in canonical form (upper-case via `normalize`). */
export function withFieldAssigned(obj: RValue, field: string, value: RValue, pos: Pos): RValue {
  if (obj.kind !== 'record') {
    throw new RuntimeError(`Присваивание полю требует запись (получено: ${typeName(obj)})`, pos);
  }
  const next = new Map(obj.fields);
  next.set(field, value);
  return { kind: 'record', fields: next };
}

export function withSliceAssigned(obj: RValue, from: number | null, to: number | null, value: RValue, pos: Pos): RValue {
  if (obj.kind === 'tuple') {
    if (value.kind !== 'tuple') throw new RuntimeError('Срезу кортежа можно присвоить только кортеж', pos);
    const n = obj.items.length;
    const a = Math.max(1, from ?? 1);
    const b = Math.min(n, to ?? n);
    return rTuple([...obj.items.slice(0, a - 1), ...value.items, ...obj.items.slice(b)]);
  }
  if (obj.kind === 'text') {
    if (value.kind !== 'text') throw new RuntimeError('Срезу текста можно присвоить только текст', pos);
    const n = obj.value.length;
    const a = Math.max(1, from ?? 1);
    const b = Math.min(n, to ?? n);
    return rText(obj.value.slice(0, a - 1) + value.value + obj.value.slice(b));
  }
  throw new RuntimeError(`Присваивание срезу требует кортеж или текст (получено: ${typeName(obj)})`, pos);
}
