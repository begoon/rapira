/**
 * Node-backed FileSystem for the CLI. Files are read fully into memory on
 * `open`, mutated there, and written back on `close` (or on process exit
 * via `closeAll`); see BufferedFileSystem.
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';

import { BufferedFileSystem } from '../src/fs.ts';

const REASONS: Record<string, string> = {
  ENOENT: 'нет такого файла или каталога',
  ENOTDIR: 'часть пути не является каталогом',
  EISDIR: 'это каталог, а не файл',
  EACCES: 'нет прав доступа',
  EPERM: 'нет прав доступа',
  EROFS: 'диск доступен только для чтения',
  ENOSPC: 'на диске нет места',
};

/** Run a node:fs operation, restating its failure in Russian. */
function translated<T>(path: string, operation: () => T): T {
  try {
    return operation();
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code ?? 'неизвестная ошибка';
    throw new Error(`«${path}»: ${REASONS[code] ?? `ошибка ввода-вывода (${code})`}`);
  }
}

export class NodeFileSystem extends BufferedFileSystem {
  protected load(path: string): string {
    return translated(path, () => existsSync(path) ? readFileSync(path, 'utf8') : '');
  }

  protected save(path: string, contents: string): void {
    translated(path, () => writeFileSync(path, contents, 'utf8'));
  }
}
