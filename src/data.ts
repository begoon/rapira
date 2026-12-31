/**
 * Values typed as input for ВВОД and ВВОД ДАННЫХ, written as in a program:
 * numbers, texts in quotes, tuples and sets.
 */

import { RuntimeError } from './errors.ts';
import { msg } from './messages.ts';
import { rInt, rReal, rSet, rText, rTuple, type RValue } from './values.ts';

/** A number if `word` looks like one, otherwise a text. */
export function wordValue(word: string): RValue {
  if (/^-?\d+$/.test(word)) return rInt(BigInt(word));
  if (/^-?\d+(\.\d+)?([eEЕе][+-]?\d+)?$/.test(word)) return rReal(parseFloat(word.replace(/[Ее]/g, 'e')));
  return rText(word);
}

/** Reads values one by one, asking `nextLine` for a line when it needs one (null: no more). */
export class DataReader {
  private line = '';
  private at = 0;

  constructor(private readonly nextLine: () => string | null) {}

  /** The next value; null at the end of input. */
  next(): RValue | null {
    return this.skip(/[\s,]+/y) ? this.value(/[^\s,]+/y) : null;
  }

  /** The text matching `pattern` at the current place, passing over it. */
  private take(pattern: RegExp): string | null {
    pattern.lastIndex = this.at;
    const found = pattern.exec(this.line)?.[0] ?? null;
    if (found !== null) this.at += found.length;
    return found;
  }

  /** Go to the next symbol that is not a `gap`, on this line or a later one. */
  private skip(gap: RegExp): boolean {
    for (;;) {
      this.take(gap);
      if (this.at < this.line.length) return true;
      const line = this.nextLine();
      if (line === null) return false;
      this.line = line;
      this.at = 0;
    }
  }

  private value(word: RegExp): RValue {
    if (this.line[this.at] === '"') {
      const text = this.take(/"(?:[^"]|"")*"/y);
      if (text === null) throw new RuntimeError(msg.dataTextNotClosed);
      return rText(text.slice(1, -1).replaceAll('""', '"'));
    }
    if (this.take(/<\*/y)) return rSet(this.items('*>'));
    if (this.take(/</y)) return rTuple(this.items('>'));
    const negative = this.take(/-\s*(?=\d)/y) ? '-' : '';
    return wordValue(negative + this.take(word)!);
  }

  /** Elements up to and including `closing`. */
  private items(closing: '>' | '*>'): RValue[] {
    const items: RValue[] = [];
    const closed = (): boolean => {
      if (!this.skip(/\s+/y)) throw new RuntimeError(msg.dataNotClosed(closing));
      return this.take(closing === '>' ? />/y : /\*>/y) !== null;
    };
    if (closed()) return items;
    for (;;) {
      const unexpected = this.line[this.at]!;
      if (/[,>*]/.test(unexpected)) throw new RuntimeError(msg.dataSeparator(closing, unexpected));
      items.push(this.value(/[^\s,<>*"]+/y));
      if (closed()) return items;
      if (!this.take(/,/y)) throw new RuntimeError(msg.dataSeparator(closing, this.line[this.at]!));
      if (!this.skip(/\s+/y)) throw new RuntimeError(msg.dataNotClosed(closing));
    }
  }
}
