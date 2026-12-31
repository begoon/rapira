/**
 * Node-backed FileSystem for the CLI. Files are read fully into memory on
 * `open`, mutated there, and written back on `close` (or on process exit
 * via `closeAll`); see BufferedFileSystem.
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';

import { BufferedFileSystem } from '../src/fs.ts';

export class NodeFileSystem extends BufferedFileSystem {
  protected load(path: string): string {
    return existsSync(path) ? readFileSync(path, 'utf8') : '';
  }

  protected save(path: string, contents: string): void {
    writeFileSync(path, contents, 'utf8');
  }
}
