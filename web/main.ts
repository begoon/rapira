/**
 * Web playground — entry point.
 *
 * Vanilla DOM + CodeMirror 6. The interpreter runs in a Web Worker so the
 * UI thread stays responsive; we debounce edits 300 ms and terminate any
 * in-flight worker before spawning a fresh one (cancel-on-edit).
 */

import { EditorView, keymap, lineNumbers, highlightActiveLine } from '@codemirror/view';
import { Compartment, EditorState } from '@codemirror/state';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { bracketMatching, foldGutter } from '@codemirror/language';

import { rapira, type RapiraTheme } from './lib/rapira-mode.ts';
import { errorMarks, markError } from './lib/error-mark.ts';
import { decodeShare, encodeShare } from './lib/share.ts';
import { inputLines } from './lib/playground-host.ts';
import { startRendering } from './lib/renderer.ts';
import type { GfxEvent } from '../src/graphics.ts';
import type { WorkerIn, WorkerOut } from './worker.ts';

type Theme = 'light' | 'dark';

const SAMPLE = `(* Чертёжник рисует звезду *)
ЦВЕТ(1);
ПОВТОР 5 РАЗА ::
   ВПЕРЕД(80);
   НАПРАВО(144)
ВСЕ;

? "Готово!";
`;

// ---- DOM scaffold ----

const app = document.getElementById('app');
if (!app) throw new Error('No #app element');

app.innerHTML = `
  <div class="layout">
    <header class="header">
      <h1>РАПИРА</h1>
      <label for="example-select">Пример:</label>
      <select id="example-select" aria-label="Загрузить пример">
        <option value="">— выбрать —</option>
      </select>
      <span class="run-controls">
        <button id="run-button" type="button">▶ Запустить</button>
        <button id="stop-button" type="button" disabled>■ Стоп</button>
        <button id="share-button" type="button" title="Скопировать ссылку на программу и её данные">Поделиться</button>
      </span>
      <span id="status" class="status" role="status">готов</span>
      <label for="theme-select">Тема:</label>
      <select id="theme-select" aria-label="Тема оформления">
        <option value="light">светлая</option>
        <option value="dark">тёмная</option>
      </select>
    </header>
    <section class="pane editor-pane">
      <div class="pane-title">программа</div>
      <div id="editor"></div>
      <label class="pane-title" for="input">входные данные, построчно</label>
      <textarea id="input" class="text-input" rows="4" spellcheck="false" autocomplete="off"></textarea>
    </section>
    <section class="pane">
      <div class="pane-title">вывод</div>
      <div class="output-pane">
        <div id="text-out" class="text-output"></div>
        <div id="canvas-host" class="canvas-host" hidden>
          <canvas id="canvas" width="256" height="256"></canvas>
        </div>
      </div>
    </section>
  </div>
`;

const statusElement     = document.getElementById('status')         as HTMLSpanElement;
const editorHost   = document.getElementById('editor')         as HTMLDivElement;
const textOutElement    = document.getElementById('text-out')       as HTMLDivElement;
const canvasHost   = document.getElementById('canvas-host')    as HTMLDivElement;
const canvas       = document.getElementById('canvas')         as HTMLCanvasElement;
const runButton    = document.getElementById('run-button')     as HTMLButtonElement;
const stopButton   = document.getElementById('stop-button')    as HTMLButtonElement;
const shareButton  = document.getElementById('share-button')   as HTMLButtonElement;
const inputElement = document.getElementById('input')          as HTMLTextAreaElement;
const exampleSel   = document.getElementById('example-select') as HTMLSelectElement;
const themeSel     = document.getElementById('theme-select')   as HTMLSelectElement;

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
  themeSel.value = theme;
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

function runNow(): void {
  if (!view) return;
  cancelRun();
  const editor = view;
  const doc = editor.state.doc;
  const current = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker = current;
  stopButton.disabled = false;
  setStatus('выполняется…');

  let draw = (_events: GfxEvent[]): void => {};

  const finish = (status: string, error = false): void => {
    cancelRun();
    canvasHost.hidden = !hasGraphics;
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
        markError(editor, null);
        draw = startRendering(canvas);
        break;
      case 'progress':
        textOutElement.append(r.output);
        if (r.gfx.length > 0) {
          hasGraphics = true;
          canvasHost.hidden = false;
          draw(r.gfx);
        }
        break;
      case 'done':
        finish(`выполнено за ${r.durationMs} мс${inputNote(r.inputExhausted)}`);
        break;
      case 'error': {
        // While typing, a run can fail on text that has since changed.
        if (r.line && r.col && editor.state.doc.eq(doc)) {
          markError(editor, { line: r.line, col: r.col, message: r.message });
        }
        const where = r.line ? ` (стр. ${r.line}:${r.col})` : '';
        finish(`ошибка: ${r.message}${where}${inputNote(r.inputExhausted)}`, true);
        break;
      }
    }
  };
  current.onerror = (): void => {
    if (worker === current) finish('не удалось запустить интерпретатор, обновите страницу', true);
  };

  const msg: WorkerIn = {
    kind: 'run',
    source: doc.toString(),
    input: inputLines(inputElement.value),
  };
  current.postMessage(msg);
}

const inputNote = (exhausted: boolean): string => exhausted ? ' — программе не хватило строк ввода' : '';

/** Stop the running program and any run waiting for typing to pause. */
function cancelRun(): void {
  if (debounceTimer !== undefined) clearTimeout(debounceTimer);
  debounceTimer = undefined;
  worker?.terminate();
  worker = undefined;
  stopButton.disabled = true;
}

function scheduleRun(): void {
  if (debounceTimer !== undefined) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(runNow, 300);
}

runButton.addEventListener('click', runNow);
stopButton.addEventListener('click', () => {
  cancelRun();
  canvasHost.hidden = !hasGraphics;
  setStatus('остановлено');
});
inputElement.addEventListener('input', scheduleRun);

// ---- CodeMirror editor ----

let view: EditorView | undefined;
view = new EditorView({
  state: EditorState.create({
    doc: SAMPLE,
    extensions: [
      lineNumbers(),
      foldGutter(),
      history(),
      bracketMatching(),
      highlightActiveLine(),
      keymap.of([...defaultKeymap, ...historyKeymap]),
      errorMarks,
      editorTheme.of(makeEditorExtensions(getStoredTheme())),
      EditorView.updateListener.of((u) => {
        if (u.docChanged) scheduleRun();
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

interface ExampleEntry { name: string; title: string }

async function populateExamples(): Promise<void> {
  try {
    const r = await fetch('./examples/index.json');
    if (!r.ok) return;
    const items = await r.json() as ExampleEntry[];
    for (const it of items) {
      const opt = document.createElement('option');
      opt.value = it.name;
      opt.textContent = `${it.name} — ${it.title}`;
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
    const r = await fetch(`./examples/${name}.rap`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const src = await r.text();
    replaceDocument(src);
  } catch (e) {
    setStatus(`не удалось загрузить пример: ${(e as Error).message}`, true);
  }
});

// ---- theme selector ----

themeSel.addEventListener('change', () => {
  applyTheme(themeSel.value === 'dark' ? 'dark' : 'light');
});

// ---- shareable links ----

shareButton.addEventListener('click', async () => {
  if (!view) return;
  try {
    const hash = await encodeShare({ program: view.state.doc.toString(), input: inputElement.value });
    window.history.replaceState(null, '', hash);
  } catch (e) {
    setStatus(`не удалось создать ссылку: ${(e as Error).message}`, true);
    return;
  }
  try {
    await navigator.clipboard.writeText(location.href);
    setStatus('ссылка скопирована');
  } catch {
    setStatus('ссылка — в адресной строке, скопируйте её оттуда');
  }
});

/** Show and run the program in the address bar. Returns false if there is none. */
async function openShared(): Promise<boolean> {
  try {
    const shared = await decodeShare(location.hash);
    if (!shared) return false;
    inputElement.value = shared.input;
    replaceDocument(shared.program);
    runNow();
  } catch {
    cancelRun();
    setStatus('ссылка повреждена: программу из неё не открыть', true);
  }
  return true;
}

// Pasting another link into an open playground only changes the fragment.
window.addEventListener('hashchange', () => { void openShared(); });

// ---- init ----

applyTheme(getStoredTheme());
void populateExamples();
void openShared().then((opened) => { if (!opened) runNow(); });
