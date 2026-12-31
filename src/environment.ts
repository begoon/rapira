import { EMPTY, type RValue } from './values.ts';

/** Why a name can't be assigned to: it counts a ДЛЯ loop, is an input parameter, or the
 *  program has said so, for good ('full') or unless the user agrees ('ask'). */
export type Protection = 'loop' | 'param' | 'full' | 'ask';

/**
 * Variable scope. Each Env has its own bindings and an optional parent.
 *
 * Per spec §2.4: "Если имя не получило каким-либо способом явное определение,
 * то оно имеет значение .пусто" — reads of unknown names return .пусто.
 *
 * Procedures and functions are not nestable (§3), so the scope chain is
 * at most two deep in practice: a global Env, and a per-routine local Env.
 *
 * Values are immutable, with one exception that keeps loops over long tuples
 * fast. A tuple the interpreter has just built for a variable is `owned`: only
 * the binding refers to it, so an assignment may change it in place. `get` hands
 * out a second reference and ends that; `peek` doesn't, and its result must be
 * let go before any other code of the program runs.
 *
 * In the same way `get` marks a file as `copied`: something besides the variable
 * may refer to it, so opening another file under that name must not close it.
 */
export class Env {
  private bindings = new Map<string, RValue>();
  /** Names of this scope that the program must not assign to. */
  private protections: Map<string, Protection> | null = null;
  constructor(public readonly parent: Env | null = null) {}

  /** Read with auto-default to .пусто. */
  get(name: string): RValue {
    return shared(this.peek(name));
  }

  /** `get` for a look inside the value, keeping it owned. */
  peek(name: string): RValue {
    return this.bindings.get(name) ?? this.parent?.peek(name) ?? EMPTY;
  }

  /** Assign a tuple that nothing else refers to. */
  setOwned(name: string, value: RValue & { kind: 'tuple' }): void {
    value.owned = true;
    this.set(name, value);
  }

  /** Assign to the variable that `name` refers to here. A new name is global: a routine's
   *  own names are its parameters and those in ИМЕНА (manual, 5.5.4). */
  set(name: string, value: RValue): void {
    let cur: Env = this;
    while (cur.parent && !cur.bindings.has(name)) cur = cur.parent;
    cur.bindings.set(name, value);
  }

  /** Predeclare a binding directly in this scope (params, ИМЕНА locals). */
  declare(name: string, value: RValue = EMPTY): void {
    this.bindings.set(name, value);
  }

  /** The protection of the variable that `name` refers to here. */
  protection(name: string): Protection | undefined {
    return this.scopeOf(name)?.protections?.get(name);
  }

  /** Protect the variable that `name` refers to here; returns what puts it back as it was. */
  protect(name: string, why: Protection): () => void {
    const scope = this.scopeOf(name) ?? this;
    const protections = scope.protections ??= new Map();
    const before = protections.get(name);
    protections.set(name, why);
    return () => {
      if (before) protections.set(name, before);
      else protections.delete(name);
    };
  }

  unprotect(name: string): void {
    this.scopeOf(name)?.protections?.delete(name);
  }

  private scopeOf(name: string): Env | null {
    let cur: Env | null = this;
    while (cur && !cur.bindings.has(name)) cur = cur.parent;
    return cur;
  }

  /** Bindings of this scope only, in order of creation. */
  own(): [string, RValue][] { return [...this.bindings].map(([name, value]) => [name, shared(value)]); }

  names(): Iterable<string> { return this.bindings.keys(); }

  /** Whether `name` belongs to this very scope. */
  owns(name: string): boolean { return this.bindings.has(name); }

  has(name: string): boolean {
    if (this.bindings.has(name)) return true;
    return this.parent ? this.parent.has(name) : false;
  }
}

function shared(value: RValue): RValue {
  if (value.kind === 'tuple' && value.owned) value.owned = false;
  if (value.kind === 'file') value.copied = true;
  return value;
}
