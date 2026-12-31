export interface Pos {
  line: number;   // 1-based
  col: number;    // 1-based
  offset: number; // 0-based char index
}

/** Messages are in Russian and exclude the location: hosts render `pos` themselves. */
export class RapiraError extends Error {
  constructor(message: string, public readonly pos?: Pos) {
    super(message);
    this.name = 'RapiraError';
  }
}

class SourceError extends RapiraError {
  /** `incomplete`: the source ended too early, so more input could still fix it (REPL). */
  constructor(message: string, pos: Pos, public readonly incomplete = false) {
    super(message, pos);
  }
}

export class LexError extends SourceError { override name = 'LexError'; }
export class ParseError extends SourceError { override name = 'ParseError'; }
export class RuntimeError extends RapiraError { override name = 'RuntimeError'; }

/** No regex here: this runs at the stack limit, where V8 cannot even compile one. */
export function isStackOverflow(e: unknown): boolean {
  if (!(e instanceof Error)) return false;
  return e.message.includes('call stack')            // V8, JavaScriptCore: RangeError
      || e.message.includes('too much recursion');   // Firefox: InternalError
}
