/** Marks the place of the latest error in the editor. */

import { StateEffect, StateField, type EditorState, type Extension, type Text } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';

export interface ErrorPlace { line: number; col: number; message: string }

/** What to underline: the word, text literal or symbol at the 1-based position.
 *  Where there is none (typically the end of the program), the symbol before it. */
export function errorRange(doc: Text, place: { line: number; col: number }): { from: number; to: number } | null {
  if (place.line < 1 || place.line > doc.lines) return null;
  const line = doc.line(place.line);
  const from = Math.min(line.from + place.col - 1, line.to);
  const token = /^(?:[\p{L}\p{N}_]+|"[^"]*"?|\S)/u.exec(doc.sliceString(from, line.to));
  if (token) return { from, to: from + token[0].length };

  const last = /\S\s*$/u.exec(doc.sliceString(0, from));
  if (!last) return null;
  return { from: last.index, to: last.index + String.fromCodePoint(last[0].codePointAt(0)!).length };
}

const setPlace = StateEffect.define<ErrorPlace | null>();

function decorate(state: EditorState, place: ErrorPlace): DecorationSet {
  const range = errorRange(state.doc, place);
  if (!range) return Decoration.none;
  return Decoration.set([
    Decoration.line({ class: 'cm-error-line' }).range(state.doc.lineAt(range.from).from),
    Decoration.mark({ class: 'cm-error-mark', attributes: { title: place.message } }).range(range.from, range.to),
  ]);
}

const marks = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(current, tr) {
    let next = tr.docChanged ? Decoration.none : current; // an edit may have fixed it
    for (const effect of tr.effects) {
      if (effect.is(setPlace)) next = effect.value ? decorate(tr.state, effect.value) : Decoration.none;
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

export const errorMarks: Extension = marks;

/** Mark an error, or clear the mark with null. */
export function markError(view: EditorView, place: ErrorPlace | null): void {
  view.dispatch({ effects: setPlace.of(place) });
}
