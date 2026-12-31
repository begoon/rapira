/**
 * File-system capability injected via the Host. Hosts that omit it get a
 * clean runtime error if a Rapira program tries to do file I/O (this is
 * how the web playground refuses files — no fs, no leaking secrets).
 *
 * Handles are addressed by their Rapira-side identifier (the name after
 * `КАК` in ОТКРЫТЬ, e.g. `ИФ`). The handle string is what `ВЫВОД В ФАЙЛ
 * ИФ` and `ВВОД ИЗ ФАЙЛА ИФ` use to refer to the open file.
 *
 * Reads are line-oriented; writes go to an in-memory buffer; the
 * implementation decides when/whether to flush to durable storage.
 */

import { FileError } from './errors.ts';
import { msg } from './messages.ts';

export interface FileSystem {
  /** Open `path` and label it as `handle`. If the file doesn't exist it
   *  starts empty. Replaces any previously-open file under `handle`. */
  open(path: string, handle: string): void;
  /** Flush and release a handle. No-op if not open. */
  close(handle: string): void;
  /** Flush and release every open handle. */
  closeAll(): void;
  /** Delete the file `path`. Fails if it doesn't exist or is open. */
  erase(path: string): void;
  /** Save what was written so far, keeping every handle open. */
  saveAll(): void;
  /** Write text to the open file under `handle`: at the end, or over the
   *  existing text at the cursor once `seek` has been called. */
  writeText(handle: string, s: string): void;
  /** Read the next line (without the trailing newline) from `handle`.
   *  Returns the empty string at end-of-file. */
  readLine(handle: string): string;
  /** Read the next whitespace-delimited token, skipping leading
   *  whitespace and newlines. Returns '' at EOF. */
  readToken(handle: string): string;
  /** Set the 1-based character position of reads and writes. Position 1 is
   *  the first character; values > length put the cursor at EOF. */
  seek(handle: string, position: number): void;
  /** Current 1-based character position (1 .. #file + 1). */
  tell(handle: string): number;
  /** True if the read cursor is at end-of-file. */
  atEof(handle: string): boolean;
  /** Read up to `n` consecutive characters as text, advancing the cursor.
   *  Returns fewer than `n` characters at EOF; returns '' if already at EOF. */
  readChars(handle: string, n: number): string;
}

interface FileEntry {
  path: string;
  contents: string;
  readPos: number;
  /** Set once ПОЗИЦИЯ is used: writes then overwrite at the cursor and
   *  advance it. Until then they append and leave the cursor alone. */
  positioned: boolean;
  dirty: boolean;
}

/**
 * Handle bookkeeping shared by every implementation: a file is loaded whole
 * on `open`, edited in memory, and saved on `close` if it changed.
 */
export abstract class BufferedFileSystem implements FileSystem {
  private handles = new Map<string, FileEntry>();

  /** Contents of `path`, or '' if it doesn't exist. */
  protected abstract load(path: string): string;
  protected abstract save(path: string, contents: string): void;
  /** Delete the file `path`, or fail if there is none. */
  protected abstract remove(path: string): void;
  /** The same for every spelling of a path to one file. */
  protected identity(path: string): string { return path; }

  open(path: string, handle: string): void {
    this.handles.set(handle, {
      path, contents: this.load(path), readPos: 0, positioned: false, dirty: false,
    });
  }

  close(handle: string): void {
    const h = this.handles.get(handle);
    if (!h) return;
    if (h.dirty) this.save(h.path, h.contents);
    this.handles.delete(handle);
  }

  saveAll(): void {
    for (const h of this.handles.values()) {
      if (!h.dirty) continue;
      this.save(h.path, h.contents);
      h.dirty = false;
    }
  }

  erase(path: string): void {
    // Closing an open file could save it, bringing it back.
    const id = this.identity(path);
    for (const h of this.handles.values()) {
      if (this.identity(h.path) === id) throw new FileError(msg.aboutPath(path, msg.fileStillOpen));
    }
    this.remove(path);
  }

  writeText(handle: string, s: string): void {
    const h = this.handles.get(handle);
    if (!h) throw new FileError(msg.fileNotOpen(handle));
    h.dirty = true;
    if (!h.positioned) { h.contents += s; return; }
    const end = h.readPos + s.length;
    h.contents = h.contents.slice(0, h.readPos) + s + h.contents.slice(end);
    h.readPos = end;
  }

  readLine(handle: string): string {
    const h = this.handles.get(handle);
    if (!h) throw new FileError(msg.fileNotOpen(handle));
    if (h.readPos >= h.contents.length) return '';
    const nl = h.contents.indexOf('\n', h.readPos);
    const line = nl === -1
      ? h.contents.slice(h.readPos)
      : h.contents.slice(h.readPos, nl);
    h.readPos = nl === -1 ? h.contents.length : nl + 1;
    return line.replace(/\r$/, '');
  }

  readToken(handle: string): string {
    const h = this.handles.get(handle);
    if (!h) throw new FileError(msg.fileNotOpen(handle));
    while (h.readPos < h.contents.length && /\s/.test(h.contents[h.readPos]!)) h.readPos++;
    const start = h.readPos;
    while (h.readPos < h.contents.length && !/\s/.test(h.contents[h.readPos]!)) h.readPos++;
    return h.contents.slice(start, h.readPos);
  }

  seek(handle: string, position: number): void {
    const h = this.handles.get(handle);
    if (!h) throw new FileError(msg.fileNotOpen(handle));
    if (position < 1) throw new FileError(msg.badPosition(position));
    // Clamp to one past EOF (an explicit EOF marker is fine).
    h.readPos = Math.min(position - 1, h.contents.length);
    h.positioned = true;
  }

  tell(handle: string): number {
    const h = this.handles.get(handle);
    if (!h) throw new FileError(msg.fileNotOpen(handle));
    return h.readPos + 1;
  }

  atEof(handle: string): boolean {
    const h = this.handles.get(handle);
    if (!h) throw new FileError(msg.fileNotOpen(handle));
    return h.readPos >= h.contents.length;
  }

  readChars(handle: string, n: number): string {
    const h = this.handles.get(handle);
    if (!h) throw new FileError(msg.fileNotOpen(handle));
    if (n < 0) throw new FileError(msg.badCount(n));
    const end = Math.min(h.readPos + n, h.contents.length);
    const s = h.contents.slice(h.readPos, end);
    h.readPos = end;
    return s;
  }

  closeAll(): void {
    for (const handle of this.handles.keys()) this.close(handle);
  }
}

/**
 * Pure in-memory file system, used by BufferedHost for tests. (The web
 * playground has *no* fs, see web/worker.ts.)
 */
export class InMemoryFileSystem extends BufferedFileSystem {
  /** Path → contents, persisted across open/close within a single instance. */
  private store: Map<string, string>;

  constructor(initial: Record<string, string> = {}) {
    super();
    this.store = new Map(Object.entries(initial));
  }

  protected load(path: string): string { return this.store.get(path) ?? ''; }
  protected save(path: string, contents: string): void { this.store.set(path, contents); }
  protected remove(path: string): void {
    if (!this.store.delete(path)) throw new FileError(msg.aboutPath(path, msg.noSuchFile));
  }

  /** Read out the persisted store (test helper). */
  snapshot(): Map<string, string> {
    return new Map(this.store);
  }
}
