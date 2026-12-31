/**
 * What the CLI itself says to someone running a program, in both languages.
 * The interpreter's messages are in `src/messages.ts`. Help and complaints
 * about the command line are in English only.
 */

import type { Lang } from '../src/messages.ts';

const ru = {
  replBanner: 'РАПИРА/JS. Ctrl-D — выход.',
  debugHelp:
    'Отладка: ШАГ или Enter — следующая строка, ПУСК — продолжить, ВЫХОД — закончить,\n' +
    'ИМЕНА — показать имена. Можно выполнять предписания: ? Х;  5 -> Х;',
  debugPrompt: 'отладка> ',
  inRoutine: (calls: string) => ` в ${calls}`,
  moreCalls: (n: number) => `ещё ${n}`,
  globalName: '(общее)',
  moreErrors: (n: number) => `и ещё ошибок: ${n}`,
  notStopped: 'программа не остановилась вовремя, данные открытых файлов могли не сохраниться',
};

const en: typeof ru = {
  replBanner: 'РАПИРА/JS. Ctrl-D to quit.',
  debugHelp:
    'Debugger: ШАГ or Enter runs the next line, ПУСК continues, ВЫХОД ends the program,\n' +
    'ИМЕНА shows the names. Statements work too: ? Х;  5 -> Х;',
  debugPrompt: 'debug> ',
  inRoutine: (calls) => ` in ${calls}`,
  moreCalls: (n) => `${n} more`,
  globalName: '(global)',
  moreErrors: (n) => `and ${n} more error${n === 1 ? '' : 's'}`,
  notStopped: "the program didn't stop in time, data in its open files may not have been saved",
};

export const STRINGS: Record<Lang, typeof ru> = { ru, en };
