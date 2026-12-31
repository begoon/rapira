/**
 * Everything the playground page says, in both languages. The page's own
 * `<html lang>` picks one, so there is a single playground served at `/` and
 * `/en/`. The interpreter's own messages are in `src/messages.ts`.
 */

import type { Lang } from '../../src/messages.ts';

export type { Lang };

const ru = {
  title: 'РАПИРА — редактор программ',
  description: 'Пишите и запускайте программы на РАПИРЕ, советском учебном языке программирования, прямо в браузере.',

  sample: `(* Чертёжник рисует звезду *)
ЦВЕТ(1);
ПОВТОР 5 РАЗА ::
   ВПЕРЕД(80);
   НАПРАВО(144)
ВСЕ;

? "Готово!";
`,

  chooseExample: '— примеры —',
  loadExample: 'Загрузить пример',
  run: '▶ Запустить',
  resume: '▶ Продолжить',
  step: '↷ Шаг',
  stepHint: 'Выполнять программу по одной строке',
  stop: '■ Стоп',
  share: 'Поделиться',
  shareHint: 'Скопировать ссылку на программу и её данные',
  docs: 'Документация',
  switchTheme: 'Сменить тему',
  version: (v: string) => `Интерпретатор РАПИРЫ ${v}`,
  updated: 'обновлено',

  program: 'программа',
  input: 'входные данные, построчно',
  output: 'вывод',
  names: 'имена',
  noNames: 'пока нет',
  globalName: 'общее имя',
  debugPrompt: 'отладка>',
  debugExample: '? Х;  или  5 -> Х;',

  ready: 'готов',
  running: 'выполняется…',
  stopped: 'остановлено',
  done: (ms: number) => `выполнено за ${ms} мс`,
  failed: (message: string) => `ошибка: ${message}`,
  soundSkipped: ' — чтобы услышать звук, нажмите «Запустить»',
  warning: (message: string) => ` — предупреждение: ${message}`,
  place: (line: number, col: number) => ` (стр. ${line}:${col})`,
  moreErrors: (n: number) => ` — и ещё ошибок: ${n}`,
  inputExhausted: ' — программе не хватило строк ввода',
  paused: (line: number, calls: string) => `пауза перед строкой ${line}${calls ? ` в ${calls}` : ''}`,
  moreCalls: (n: number) => `ещё ${n}`,
  workerFailed: 'не удалось запустить интерпретатор, обновите страницу',
  exampleFailed: (reason: string) => `не удалось загрузить пример: ${reason}`,
  shareFailed: (reason: string) => `не удалось создать ссылку: ${reason}`,
  shareCopied: 'ссылка скопирована',
  shareInAddressBar: 'ссылка — в адресной строке, скопируйте её оттуда',
  shareDamaged: 'ссылка повреждена: программу из неё не открыть',
};

export type Strings = typeof ru;

const en: Strings = {
  title: 'Rapira playground',
  description: 'Write and run programs in Rapira, the Soviet teaching language with Russian keywords, in your browser.',

  sample: `(* The turtle draws a star *)
ЦВЕТ(1);
ПОВТОР 5 РАЗА ::
   ВПЕРЕД(80);
   НАПРАВО(144)
ВСЕ;

? "Готово!";
`,

  chooseExample: '— examples —',
  loadExample: 'Load an example',
  run: '▶ Run',
  resume: '▶ Continue',
  step: '↷ Step',
  stepHint: 'Run the program one line at a time',
  stop: '■ Stop',
  share: 'Share',
  shareHint: 'Copy a link to the program and its input',
  docs: 'Docs',
  switchTheme: 'Switch theme',
  version: (v) => `Rapira interpreter ${v}`,
  updated: 'updated',

  program: 'program',
  input: 'input, line by line',
  output: 'output',
  names: 'names',
  noNames: 'none yet',
  globalName: 'global name',
  debugPrompt: 'debug>',
  debugExample: '? Х;  or  5 -> Х;',

  ready: 'ready',
  running: 'running…',
  stopped: 'stopped',
  done: (ms) => `finished in ${ms} ms`,
  failed: (message) => `error: ${message}`,
  soundSkipped: ' — press Run to hear the sound',
  warning: (message) => ` — warning: ${message}`,
  place: (line, col) => ` (line ${line}:${col})`,
  moreErrors: (n) => ` — and ${n} more error${n === 1 ? '' : 's'}`,
  inputExhausted: ' — the program ran out of input lines',
  paused: (line, calls) => `paused before line ${line}${calls ? ` in ${calls}` : ''}`,
  moreCalls: (n) => `${n} more`,
  workerFailed: "couldn't start the interpreter, reload the page",
  exampleFailed: (reason) => `couldn't load the example: ${reason}`,
  shareFailed: (reason) => `couldn't create a link: ${reason}`,
  shareCopied: 'link copied',
  shareInAddressBar: 'the link is in the address bar, copy it from there',
  shareDamaged: "the link is damaged, its program can't be opened",
};

export const STRINGS: Record<Lang, Strings> = { ru, en };
