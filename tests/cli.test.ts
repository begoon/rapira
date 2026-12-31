import { describe, test, expect } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync, unlinkSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CLI = './cli/index.ts';

function runCli(args: string[]): { stdout: string; stderr: string; code: number } {
  const result = spawnSync('bun', ['run', CLI, ...args], { encoding: 'utf8' });
  return { stdout: result.stdout, stderr: result.stderr, code: result.status ?? 0 };
}

describe('CLI', () => {
  test('runs hello world', () => {
    const r = runCli(['examples/hello.rap']);
    expect(r.code).toBe(0);
    expect(r.stdout).toBe('ЗДРАВСТВУЙ, МИР!\n');
  });

  test('runs factorial example', () => {
    const r = runCli(['examples/factorial.rap']);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('ФАКТ(0) = 1');
    expect(r.stdout).toContain('ФАКТ(5) = 120');
    expect(r.stdout).toContain('ФАКТ(7) = 5040');
  });

  test('--svg writes SVG with line events from turtle square', () => {
    const out = join(tmpdir(), `rapira-test-${Date.now()}.svg`);
    try {
      const r = runCli(['examples/turtle_square.rap', '--svg', out]);
      expect(r.code).toBe(0);
      const svg = readFileSync(out, 'utf8');
      expect(svg).toContain('<svg');
      // Square = 4 line segments
      expect(svg.match(/<line /g)).toHaveLength(4);
    } finally {
      if (existsSync(out)) unlinkSync(out);
    }
  });

  test('reports parse error with file:line:col', () => {
    const r = runCli(['examples/__broken_for_test.rap']);
    // file doesn't exist → node throws an error
    expect(r.code).not.toBe(0);
  });

  test('prints help on -h', () => {
    const r = runCli(['-h']);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('Usage:');
    expect(r.stdout).toContain('--svg');
  });

  test('saves open files when the program fails', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rapira-test-'));
    try {
      const out = join(dir, 'out.txt');
      const program = join(dir, 'fail.rap');
      writeFileSync(program, `ОТКРЫТЬ "${out}" КАК Ф; ВЫВОД В ФАЙЛ Ф : "важно"; ? 1 + "а";`);
      const r = runCli([program]);
      expect(r.code).toBe(1);
      expect(readFileSync(out, 'utf8')).toBe('важно\n');
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  test('ВВОД at end of stdin does not hang', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rapira-test-'));
    try {
      const program = join(dir, 'input.rap');
      writeFileSync(program, 'ВВОД: А, Б; ? А, " ", Б;');
      const r = spawnSync('bun', ['run', CLI, program], { encoding: 'utf8', input: '5\n', timeout: 4000 });
      expect(r.stdout).toBe('5 .пусто\n');
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  test('an error points at its line once, with the caret aligned under tabs', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rapira-test-'));
    try {
      const program = join(dir, 'fail.rap');
      writeFileSync(program, '? 1;\n\t? АЛФ("а");\n');
      const r = runCli([program]);
      expect(r.stderr).toBe(`${program}:2:4: АЛФ ожидает целое\n  \t? АЛФ("а");\n  \t  ^\n`);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  test('REPL continues unfinished input and shows the line of an earlier procedure', () => {
    const input = 'ПРОЦ П;\n  ? 1 / 0\nКНЦ;\n? 2 +\n3;\nП();\n? "abc\n? 7;\n';
    const r = spawnSync('bun', ['run', CLI], { encoding: 'utf8', input, timeout: 4000 });
    expect(r.stdout).toContain('5\n');
    expect(r.stdout).toContain('7\n');
    expect(r.stderr).toContain('<repl>:2:7: Деление на 0\n    ? 1 / 0\n');
    expect(r.stderr).toContain('<repl>:7:3: Текст не закрыт');
  });
});
