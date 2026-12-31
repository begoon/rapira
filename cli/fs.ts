/**
 * Node-backed FileSystem for the CLI. Files are read fully into memory on
 * `open`, mutated there, and written back on `close` (or on process exit
 * via `closeAll`); see BufferedFileSystem.
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';

import { FileError } from '../src/errors.ts';
import { BufferedFileSystem } from '../src/fs.ts';
import { msg, type Message } from '../src/messages.ts';

const REASONS: Record<string, Message> = {
  ENOENT: msg.noSuchFile,
  ENOTDIR: msg.notDirectory,
  EISDIR: msg.isDirectory,
  EACCES: msg.noPermission,
  EPERM: msg.noPermission,
  EROFS: msg.readOnlyDisk,
  ENOSPC: msg.diskFull,
};

/** Run a node:fs operation, restating its failure in our own words. */
function translated<T>(path: string, operation: () => T): T {
  try {
    return operation();
  } catch (e) {
    const { code } = e as NodeJS.ErrnoException;
    throw new FileError(msg.aboutPath(path, REASONS[code ?? ''] ?? msg.ioError(code)));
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
