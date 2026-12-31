import { describe, test, expect } from 'bun:test';
import { BufferedHost, runWith, Interpreter } from '../src/interpreter.ts';
import { debugCommand, describeCalls, literal, type DebugAction, type DebugSession } from '../src/debug.ts';
import { tokenize } from '../src/lexer.ts';
import { parse } from '../src/parser.ts';

/** Answers each pause with the next command and records where it paused. */
class ScriptedHost extends BufferedHost {
  stops: string[] = [];
  constructor(private commands: string[]) { super(); }
  debug(session: DebugSession): DebugAction {
    this.stops.push([session.pos.line, ...session.calls].join(' '));
    for (;;) {
      const action = debugCommand(session, this.commands.shift() ?? 'ПУСК', 1);
      if (action) return action;
    }
  }
}

function debug(src: string, commands: string[], pauseAtStart = false): { out: string; pauses: string[] } {
  const host = new ScriptedHost([...commands]);
  const interp = new Interpreter(host);
  if (pauseAtStart) interp.pauseAtStart();
  interp.run(parse(tokenize(src)));
  return { out: host.out, pauses: host.stops };
}

const steps = (n: number): string[] => Array(n).fill('ШАГ');

const PROGRAM = `ПРОЦ П(А);
  ? "в П ", А;
  СТОП;
  А + 1 -> Х
КНЦ;
1 -> Х;
ДЛЯ Ю ОТ 1 ДО 2 ::
  П(Ю)
ВСЕ;
? "конец";`;

describe('debugger', () => {
  test('СТОП pauses, ПУСК carries on to the next one', () => {
    const r = debug(PROGRAM, ['ПУСК', 'пуск;']);
    expect(r.pauses).toEqual(['3 П', '3 П']);
    expect(r.out).toBe('в П  1\nв П  2\nконец\n');
  });

  test('ШАГ goes line by line, into procedures and round loops', () => {
    expect(debug(PROGRAM, steps(99), true).pauses)
      .toEqual(['6', '7', '8', '2 П', '3 П', '4 П', '8', '2 П', '3 П', '4 П', '10']);
  });

  test('a loop whose body is one line pauses on every pass', () => {
    expect(debug('ДЛЯ Ю ОТ 1 ДО 3 ::\n  1 -> Х\nВСЕ;', steps(9), true).pauses).toEqual(['1', '2', '2', '2']);
  });

  test('statements on one line are one step', () => {
    expect(debug('1 -> Х; 2 -> У;\nПОКА Х < 5 :: Х + 1 -> Х ВСЕ;\n? Х;', steps(9), true).pauses).toEqual(['1', '2', '3']);
  });

  test('ВЫХОД abandons the whole program, not just the procedure', () => {
    expect(debug(PROGRAM, ['ВЫХОД']).out).toBe('в П  1\n');
  });

  test('names can be read and changed in the paused scope', () => {
    const src = '1 -> Х;\nПРОЦ П(А);\n  СТОП;\n  ? А, " ", Х\nКНЦ;\nП(5);';
    expect(debug(src, ['? А;', '7 -> А', '8 -> Х; ? "ok"', 'ПУСК']).out).toBe(' 5\nok\n 7  8\n');
  });

  test('a routine called at a pause runs without pausing', () => {
    const src = 'ПРОЦ П; ? "П"; СТОП; ? "дальше" КНЦ;\nСТОП;\n? "конец";';
    const r = debug(src, ['П()', 'ШАГ', 'ПУСК']);
    expect(r.out).toBe('П\nдальше\nконец\n');
    expect(r.pauses).toEqual(['2', '3']);
  });

  test('lists locals first and hides the globals they cover', () => {
    let seen: string[] = [];
    const host = new BufferedHost() as BufferedHost & { debug: (s: DebugSession) => DebugAction };
    host.debug = (s) => {
      seen = s.names().map((n) => `${n.name}=${literal(n.value)}${n.local ? '' : ' общее'}`);
      return 'run';
    };
    runWith('1 -> Х; "а""б" -> У; ПРОЦ П(Х); ИМЕНА: Т; <1, "1"> -> Т; СТОП КНЦ; П(2);', host);
    expect(seen).toEqual(['Х=2', 'Т=<1, "1">', 'У="а""б" общее']);
  });

  test('without a debugger СТОП prints itself and the program goes on', () => {
    const host = new BufferedHost();
    runWith('СТОП; ? 1;', host);
    expect(host.out).toBe('СТОП\n 1\n');
  });

  test('ПУСК and ШАГ have no effect in a program, and ШАГ still works in loops', () => {
    expect(debug('ШАГ; ПУСК; ДЛЯ Ю ОТ 1 ДО 3 ШАГ 2 :: ? Ю ВСЕ;', []).out).toBe(' 1\n 3\n');
  });

  test('long values and call chains are shortened', () => {
    expect(literal({ kind: 'text', value: 'а'.repeat(500) })).toHaveLength(201);
    expect(describeCalls(['В', 'А'])).toBe('В ← А');
    expect(describeCalls(Array(10).fill('Ф'))).toBe('Ф ← Ф ← Ф ← Ф ← … (ещё 6)');
  });
});
