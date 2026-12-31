/**
 * Shareable links: the program and its input, compressed into the URL fragment
 * (`#p=…`). Browsers don't send the fragment to the server.
 */

export interface Shared { program: string; input: string }

const PREFIX = '#p=';

/** A small link can decompress to gigabytes; no real program is this big. */
const MAX_BYTES = 1_000_000;

export async function encodeShare(shared: Shared): Promise<string> {
  const json = new Blob([JSON.stringify([shared.program, shared.input])]);
  const bytes = await collect(json.stream().pipeThrough(new CompressionStream('deflate-raw')), Infinity);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return PREFIX + btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/** Returns null when the fragment isn't a shared program; throws when it is a damaged one. */
export async function decodeShare(hash: string): Promise<Shared | null> {
  if (!hash.startsWith(PREFIX)) return null;
  const binary = atob(hash.slice(PREFIX.length).replaceAll('-', '+').replaceAll('_', '/'));
  const compressed = new Blob([Uint8Array.from(binary, (c) => c.charCodeAt(0))]);
  const bytes = await collect(compressed.stream().pipeThrough(new DecompressionStream('deflate-raw')), MAX_BYTES);
  const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
  if (!Array.isArray(value) || typeof value[0] !== 'string' || typeof value[1] !== 'string') {
    throw new Error('unexpected link contents');
  }
  return { program: value[0], input: value[1] };
}

async function collect(stream: ReadableStream<Uint8Array>, maxBytes: number): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > maxBytes) {
      await reader.cancel();
      throw new Error('link contents too large');
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) { all.set(chunk, at); at += chunk.length; }
  return all;
}
