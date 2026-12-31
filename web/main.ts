/**
 * Web playground — entry point.
 *
 * Vanilla DOM + CodeMirror 6. The interpreter runs in a Web Worker so the
 * UI thread stays responsive; we debounce edits 300 ms and terminate any
 * in-flight worker before spawning a fresh one (cancel-on-edit).
 */

import { EditorView, keymap, lineNumbers, highlightActiveLine } from '@codemirror/view';
import { Compartment, EditorState, type Text } from '@codemirror/state';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { bracketMatching, foldGutter } from '@codemirror/language';

import { rapira, type RapiraTheme } from './lib/rapira-mode.ts';
import { describeCalls } from '../src/debug.ts';
import { clearMark, editorMarks, markErrors, markPausedLine, markWarnings } from './lib/editor-marks.ts';
import { decodeShare, encodeShare } from './lib/share.ts';
import { inputLines, type PausedState } from './lib/playground-host.ts';
import { startRendering } from './lib/renderer.ts';
import { mayPlay, play, startSound, stopSound } from './lib/sound.ts';
import { STRINGS, type Lang } from './lib/strings.ts';
import { builtAt, formatBuildTime, version } from './lib/build-info.ts';
import { isSound, type GfxEvent } from '../src/graphics.ts';
import type { WorkerIn, WorkerOut } from './worker.ts';

type Theme = 'light' | 'dark';

// ---- language ----

const lang: Lang = document.documentElement.lang === 'en' ? 'en' : 'ru';
const t = STRINGS[lang];
/** The site root as seen from this page: `/` in Russian, `/en/` in English. */
const root = lang === 'en' ? '../' : './';
const otherLang: Lang = lang === 'en' ? 'ru' : 'en';
const otherPlayground = lang === 'en' ? '../' : './en/';

// ---- DOM scaffold ----

const app = document.getElementById('app');
if (!app) throw new Error('No #app element');

app.innerHTML = `
  <div class="layout">
    <header class="header">
      <h1>РАПИРА</h1>
      <select id="example-select" aria-label="${t.loadExample}">
        <option value="">${t.chooseExample}</option>
      </select>
      <span class="run-controls">
        <button id="run-button" type="button">${t.run}</button>
        <button id="step-button" type="button" title="${t.stepHint}">${t.step}</button>
        <button id="stop-button" type="button" disabled>${t.stop}</button>
        <button id="share-button" type="button" title="${t.shareHint}">${t.share}</button>
      </span>
      <span id="status" class="status" role="status">${t.ready}</span>
      <a href="${root}${lang === 'en' ? 'en/docs/' : 'docs/'}">${t.docs}</a>
      <a id="language-link" href="${otherPlayground}" lang="${otherLang}" hreflang="${otherLang}">${lang === 'en' ? 'Русский' : 'English'}</a>
      <button id="theme-button" type="button" aria-label="${t.switchTheme}" title="${t.switchTheme}">◐</button>
    </header>
    <section class="pane editor-pane">
      <div class="pane-title">${t.program}</div>
      <div id="editor"></div>
      <label class="pane-title" for="input">${t.input}</label>
      <textarea id="input" class="text-input" rows="4" spellcheck="false" autocomplete="off"></textarea>
    </section>
    <section class="pane">
      <div class="pane-title">${t.output}</div>
      <div class="output-pane">
        <div id="text-out" class="text-output"></div>
        <div id="debug-panel" class="debug-panel" hidden>
          <div class="pane-title">${t.names}</div>
          <dl id="names" class="names"></dl>
          <div id="no-names" class="no-names">${t.noNames}</div>
          <form id="command-form" class="command-form">
            <label for="command">${t.debugPrompt.replace('>', '&gt;')}</label>
            <input id="command" type="text" placeholder="${t.debugExample}" spellcheck="false" autocomplete="off">
          </form>
        </div>
        <div id="canvas-host" class="canvas-host" hidden>
          <canvas id="canvas" width="256" height="256"></canvas>
        </div>
      </div>
    </section>
    <footer class="footer">${t.version(version)} · ${t.updated} <time datetime="${builtAt}">${formatBuildTime(builtAt, lang)}</time></footer>
  </div>
`;

const statusElement     = document.getElementById('status')         as HTMLSpanElement;
const editorHost   = document.getElementById('editor')         as HTMLDivElement;
const textOutElement    = document.getElementById('text-out')       as HTMLDivElement;
const canvasHost   = document.getElementById('canvas-host')    as HTMLDivElement;
const canvas       = document.getElementById('canvas')         as HTMLCanvasElement;
const runButton    = document.getElementById('run-button')     as HTMLButtonElement;
const stopButton   = document.getElementById('stop-button')    as HTMLButtonElement;
const stepButton   = document.getElementById('step-button')    as HTMLButtonElement;
const debugPanel   = document.getElementById('debug-panel')    as HTMLDivElement;
const namesElement = document.getElementById('names')          as HTMLDListElement;
const noNamesElement = document.getElementById('no-names')     as HTMLDivElement;
const commandForm  = document.getElementById('command-form')   as HTMLFormElement;
const commandInput = document.getElementById('command')        as HTMLInputElement;
const shareButton   = document.getElementById('share-button')   as HTMLButtonElement;
const inputElement = document.getElementById('input')          as HTMLTextAreaElement;
const exampleSel   = document.getElementById('example-select') as HTMLSelectElement;
const themeButton  = document.getElementById('theme-button')   as HTMLButtonElement;
const languageLink = document.getElementById('language-link')  as HTMLAnchorElement;

function setStatus(msg: string, error = false): void {
  statusElement.textContent = msg;
  statusElement.classList.toggle('error', error);
}

// ---- theme ----

const THEME_KEY = 'rapira-theme';
function getStoredTheme(): Theme {
  const v = localStorage.getItem(THEME_KEY);
  return v === 'dark' ? 'dark' : 'light';
}
function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem(THEME_KEY, theme);
  // Compartment.reconfigure returns a StateEffect — it has to be dispatched
  // onto the live EditorView for the swap to take effect. (`view` may not
  // exist yet on the very first `applyTheme` call during init; the editor
  // is constructed with the initial extensions inline, so we skip then.)
  if (view) {
    view.dispatch({ effects: editorTheme.reconfigure(makeEditorExtensions(theme)) });
  }
}

function makeEditorExtensions(theme: Theme): import('@codemirror/state').Extension {
  const cmTheme = EditorView.theme(
    {
      '&':                    { backgroundColor: 'var(--bg)', color: 'var(--fg)' },
      '.cm-gutters':          { backgroundColor: 'var(--panel)', color: 'var(--muted)', border: 'none' },
      '.cm-activeLine':       { backgroundColor: theme === 'dark' ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.04)' },
      '.cm-activeLineGutter': { backgroundColor: theme === 'dark' ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)' },
      '.cm-content':          { caretColor: 'var(--accent)' },
    },
    { dark: theme === 'dark' },
  );
  return [cmTheme, rapira(theme as RapiraTheme)];
}

const editorTheme = new Compartment();

// ---- worker management ----

/** The worker of the program now running, if any. */
let worker: Worker | undefined;
let debounceTimer: ReturnType<typeof setTimeout> | undefined;
/** Whether the latest run has drawn anything. */
let hasGraphics = false;

/** What to replay to get back to a pause; see DebugScript. */
interface Run { doc: Text; input: string; sound: boolean; seed: number; pauseAtStart: boolean; commands: string[] }

/** The run now paused, if any. */
let pausedRun: Run | undefined;

/** `sound` is for runs the user asked for: the ones that follow typing would
 *  play a melody over and over, and browsers block sound before a click. */
function runNow({ sound = false, pauseAtStart = false } = {}): void {
  if (!view) return;
  start({
    doc: view.state.doc,
    input: inputElement.value,
    sound,
    seed: Math.floor(Math.random() * 2 ** 32),
    pauseAtStart,
    commands: [],
  });
}

/** Give a debugger command to the paused program. */
function command(text: string): void {
  if (pausedRun) start({ ...pausedRun, sound: true, commands: [...pausedRun.commands, text] });
}

function start(run: Run): void {
  if (!view) return;
  cancelRun();
  const editor = view;
  const { doc } = run;
  if (run.sound && mayPlay(doc.toString())) startSound();
  else stopSound();
  const current = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker = current;
  stopButton.disabled = false;
  setStatus(t.running);

  let warning = '';
  let draw = (_events: GfxEvent[]): void => {};

  const finish = (status: string, error = false): void => {
    cancelRun();
    canvasHost.hidden = !hasGraphics;
    debugPanel.hidden = true; // showPause brings it back
    setStatus(status, error);
  };

  current.onmessage = (e: MessageEvent<WorkerOut>): void => {
    if (worker !== current) return; // sent before it was terminated
    const r = e.data;
    switch (r.kind) {
      case 'start':
        // Clear only now, so quick reruns while typing don't flicker.
        textOutElement.textContent = '';
        hasGraphics = false;
        clearMark(editor);
        markWarnings(editor, []);
        draw = startRendering(canvas);
        break;
      case 'warnings': {
        if (editor.state.doc.eq(doc)) markWarnings(editor, r.warnings);
        const first = r.warnings[0];
        if (first) warning = t.warning(first.message) + t.place(first.line, first.col);
        break;
      }
      case 'progress':
        textOutElement.append(r.output);
        r.gfx.filter(isSound).forEach(play);
        if (!r.gfx.every(isSound)) {
          hasGraphics = true;
          canvasHost.hidden = false;
          draw(r.gfx);
        }
        break;
      case 'paused':
        finish(t.paused(r.line, describeCalls(r.calls, t.moreCalls)));
        if (editor.state.doc.eq(doc)) showPause(run, r);
        break;
      case 'done':
        finish(t.done(r.durationMs) + inputNote(r.inputExhausted) + (r.soundSkipped ? t.soundSkipped : '') + warning);
        break;
      case 'syntax': {
        if (editor.state.doc.eq(doc)) markErrors(editor, r.errors);
        const first = r.errors[0]!;
        const more = r.errors.length - 1;
        if (more > 0) { // the status line has room for one
          textOutElement.append(r.errors.map((x) => `${x.line}:${x.col}  ${x.message}\n`).join(''));
        }
        finish(t.failed(first.message) + t.place(first.line, first.col) + (more > 0 ? t.moreErrors(more) : ''), true);
        break;
      }
      case 'error': {
        // While typing, a run can fail on text that has since changed.
        if (r.line && r.col && editor.state.doc.eq(doc)) {
          markErrors(editor, [{ line: r.line, col: r.col, message: r.message }]);
        }
        const where = r.line && r.col ? t.place(r.line, r.col) : '';
        finish(t.failed(r.message) + where + inputNote(r.inputExhausted), true);
        break;
      }
    }
  };
  current.onerror = (): void => {
    if (worker === current) finish(t.workerFailed, true);
  };

  const msg: WorkerIn = {
    kind: 'run',
    lang,
    source: doc.toString(),
    input: inputLines(run.input),
    sound: run.sound,
    debug: { commands: run.commands, seed: run.seed, pauseAtStart: run.pauseAtStart },
  };
  current.postMessage(msg);
}

const inputNote = (exhausted: boolean): string => exhausted ? t.inputExhausted : '';

/** Stop the running program and any run waiting for typing to pause. */
function cancelRun(): void {
  if (debounceTimer !== undefined) clearTimeout(debounceTimer);
  debounceTimer = undefined;
  worker?.terminate();
  worker = undefined;
  stopButton.disabled = true;
  leavePause();
}

// ---- debugger ----

function showPause(run: Run, state: PausedState): void {
  if (!view) return;
  pausedRun = run;
  markPausedLine(view, state.line);
  runButton.textContent = t.resume;
  stopButton.disabled = false;
  namesElement.replaceChildren(...state.names.flatMap(({ name, value, local }) => {
    const term = document.createElement('dt');
    term.textContent = name;
    if (!local && state.calls.length > 0) {
      term.classList.add('global');
      term.title = t.globalName;
    }
    const definition = document.createElement('dd');
    definition.textContent = value;
    return [term, definition];
  }));
  noNamesElement.hidden = state.names.length > 0;
  debugPanel.hidden = false;
}

function leavePause(): void {
  if (!pausedRun) return;
  pausedRun = undefined;
  runButton.textContent = t.run;
}

commandForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = commandInput.value.trim();
  if (text === '') return;
  commandInput.value = '';
  command(text);
});

/** A run waiting for typing to pause. */
function scheduleRun(): void {
  leavePause(); // the pause was in the old text
  debugPanel.hidden = true;
  if (debounceTimer !== undefined) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => runNow(), 300);
}

runButton.addEventListener('click', () => {
  if (pausedRun) command('ПУСК');
  else runNow({ sound: true });
});
stepButton.addEventListener('click', () => {
  if (pausedRun) command('ШАГ');
  else runNow({ sound: true, pauseAtStart: true });
});
stopButton.addEventListener('click', () => {
  cancelRun();
  stopSound();
  canvasHost.hidden = !hasGraphics;
  debugPanel.hidden = true;
  if (view) clearMark(view);
  setStatus(t.stopped);
});
inputElement.addEventListener('input', () => {
  scheduleRun();
  void updateLanguageLink();
});

// ---- CodeMirror editor ----

let view: EditorView | undefined;
view = new EditorView({
  state: EditorState.create({
    doc: t.sample,
    extensions: [
      lineNumbers(),
      foldGutter(),
      history(),
      bracketMatching(),
      highlightActiveLine(),
      keymap.of([...defaultKeymap, ...historyKeymap]),
      editorMarks,
      editorTheme.of(makeEditorExtensions(getStoredTheme())),
      EditorView.updateListener.of((u) => {
        if (!u.docChanged) return;
        scheduleRun();
        void updateLanguageLink();
      }),
    ],
  }),
  parent: editorHost,
});

function replaceDocument(text: string): void {
  if (!view) return;
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
}

// ---- example selector ----

interface ExampleEntry { name: string; title: Record<Lang, string> }

async function populateExamples(): Promise<void> {
  try {
    const r = await fetch(`${root}examples/index.json`);
    if (!r.ok) return;
    const items = await r.json() as ExampleEntry[];
    for (const it of items) {
      const opt = document.createElement('option');
      opt.value = it.name;
      opt.textContent = `${it.name} — ${it.title[lang]}`;
      exampleSel.appendChild(opt);
    }
  } catch (e) {
    console.warn('failed to load examples', e);
  }
}

exampleSel.addEventListener('change', async () => {
  const name = exampleSel.value;
  if (!name) return;
  try {
    const r = await fetch(`${root}examples/${name}.rap`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const src = await r.text();
    replaceDocument(src);
  } catch (e) {
    setStatus(t.exampleFailed((e as Error).message), true);
  }
});

// ---- theme button ----

themeButton.addEventListener('click', () => {
  applyTheme(getStoredTheme() === 'dark' ? 'light' : 'dark');
});

// ---- shareable links ----

shareButton.addEventListener('click', async () => {
  if (!view) return;
  try {
    const hash = await encodeShare({ program: view.state.doc.toString(), input: inputElement.value });
    window.history.replaceState(null, '', hash);
  } catch (e) {
    setStatus(t.shareFailed((e as Error).message), true);
    return;
  }
  try {
    await navigator.clipboard.writeText(location.href);
    setStatus(t.shareCopied);
  } catch {
    setStatus(t.shareInAddressBar);
  }
});

/** Keep the link to the other language carrying the current program. It is kept
 *  ready rather than built on click, so opening it in a new tab works too. */
async function updateLanguageLink(): Promise<void> {
  if (!view) return;
  const doc = view.state.doc;
  const input = inputElement.value;
  const program = doc.toString();
  // The untouched sample has its own version in each language.
  const hash = program === t.sample && input === '' ? '' : await encodeShare({ program, input });
  if (view.state.doc.eq(doc) && inputElement.value === input) languageLink.href = otherPlayground + hash;
}

/** Show and run the program in the address bar. Returns false if there is none. */
async function openShared(): Promise<boolean> {
  try {
    const shared = await decodeShare(location.hash);
    if (!shared) return false;
    inputElement.value = shared.input;
    replaceDocument(shared.program);
    void updateLanguageLink(); // the input alone may have changed
    runNow();
  } catch {
    cancelRun();
    setStatus(t.shareDamaged, true);
  }
  return true;
}

// Pasting another link into an open playground only changes the fragment.
window.addEventListener('hashchange', () => { void openShared(); });

// ---- init ----

applyTheme(getStoredTheme());
void populateExamples();
void openShared().then((opened) => { if (!opened) runNow(); });
