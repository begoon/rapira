/** Marks in the editor: warnings, and the place of the latest error or the line a program is paused at. */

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

const setMark = StateEffect.define<{ error: ErrorPlace } | { pausedLine: number } | null>();

function decorateError(state: EditorState, place: ErrorPlace): DecorationSet {
  const range = errorRange(state.doc, place);
  if (!range) return Decoration.none;
  return Decoration.set([
    Decoration.line({ class: 'cm-error-line' }).range(state.doc.lineAt(range.from).from),
    Decoration.mark({ class: 'cm-error-mark', attributes: { title: place.message } }).range(range.from, range.to),
  ]);
}

function decoratePause(state: EditorState, line: number): DecorationSet {
  if (line < 1 || line > state.doc.lines) return Decoration.none;
  return Decoration.set(Decoration.line({ class: 'cm-paused-line' }).range(state.doc.line(line).from));
}

const marks = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(current, tr) {
    let next = tr.docChanged ? Decoration.none : current; // an edit may have fixed it
    for (const effect of tr.effects) {
      if (!effect.is(setMark)) continue;
      const mark = effect.value;
      next = !mark ? Decoration.none
        : 'error' in mark ? decorateError(tr.state, mark.error)
        : decoratePause(tr.state, mark.pausedLine);
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const setWarnings = StateEffect.define<ErrorPlace[]>();

const warningMarks = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(current, tr) {
    let next = tr.docChanged ? Decoration.none : current;
    for (const effect of tr.effects) {
      if (!effect.is(setWarnings)) continue;
      next = Decoration.set(effect.value.flatMap((place) => {
        const range = errorRange(tr.state.doc, place);
        const mark = Decoration.mark({ class: 'cm-warning-mark', attributes: { title: place.message } });
        return range ? [mark.range(range.from, range.to)] : [];
      }), true);
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

export const editorMarks: Extension = [marks, warningMarks];

export function markWarnings(view: EditorView, warnings: ErrorPlace[]): void {
  view.dispatch({ effects: setWarnings.of(warnings) });
}

export function clearMark(view: EditorView): void {
  view.dispatch({ effects: setMark.of(null) });
}

export function markError(view: EditorView, error: ErrorPlace): void {
  view.dispatch({ effects: setMark.of({ error }) });
}

/** Mark the line about to be executed, and bring it into view. */
export function markPausedLine(view: EditorView, line: number): void {
  const effects: StateEffect<unknown>[] = [setMark.of({ pausedLine: line })];
  if (line >= 1 && line <= view.state.doc.lines) {
    effects.push(EditorView.scrollIntoView(view.state.doc.line(line).from, { yMargin: 40 }));
  }
  view.dispatch({ effects });
}
