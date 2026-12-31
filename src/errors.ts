import type { Message } from './messages.ts';

export interface Pos {
  line: number;   // 1-based
  col: number;    // 1-based
  offset: number; // 0-based char index
}

/** `text` has the message in both languages; `message` is the Russian one.
 *  Neither includes the location: hosts render `pos` themselves. */
export class RapiraError extends Error {
  constructor(readonly text: Message, public readonly pos?: Pos) {
    super(text.ru);
    this.name = 'RapiraError';
  }
}

export class SourceError extends RapiraError {
  /** `incomplete`: the source ended too early, so more input could still fix it (REPL). */
  constructor(text: Message, pos: Pos, public readonly incomplete = false) {
    super(text, pos);
  }
}

export class LexError extends SourceError { override name = 'LexError'; }
export class ParseError extends SourceError { override name = 'ParseError'; }
export class RuntimeError extends RapiraError { override name = 'RuntimeError'; }

/** A failed file operation. The interpreter adds the statement and its position. */
export class FileError extends Error {
  override name = 'FileError';
  constructor(readonly text: Message) { super(text.ru); }
}

/** Both languages of an error's message; anything unforeseen reads the same in both. */
export function errorText(e: unknown): Message {
  if (e instanceof RapiraError || e instanceof FileError) return e.text;
  const message = e instanceof Error ? e.message : String(e);
  return { ru: message, en: message };
}

/** No regex here: this runs at the stack limit, where V8 cannot even compile one. */
export function isStackOverflow(e: unknown): boolean {
  if (!(e instanceof Error)) return false;
  return e.message.includes('call stack')            // V8, JavaScriptCore: RangeError
      || e.message.includes('too much recursion');   // Firefox: InternalError
}
