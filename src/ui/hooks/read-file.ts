import { MAX_BYTES } from '../model/json-text';

// 選んだファイルを、文字として読む（BLD-08・BLD-09、docs/architecture.md 11.4）。サーバーには送らない（GEN-03）。

/** 読んだ文字。large: 上限を超える、not-text: UTF-8 でない、unreadable: 読めなかった */
export type FileRead = { readonly ok: true; readonly text: string } | { readonly ok: false; readonly why: 'not-text' | 'unreadable' } | { readonly ok: false; readonly why: 'large'; readonly bytes: number };

export async function readFile(file: Pick<Blob, 'size' | 'arrayBuffer'>): Promise<FileRead> {
  if (file.size > MAX_BYTES) return { ok: false, why: 'large', bytes: file.size };
  let bytes: ArrayBuffer;
  try {
    bytes = await file.arrayBuffer();
  } catch {
    return { ok: false, why: 'unreadable' };
  }
  try {
    // 初めの BOM も、書いてあるまま残す。読むときに、貼り付けたものと同じく、readJson() が外す
    return { ok: true, text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) };
  } catch {
    return { ok: false, why: 'not-text' };
  }
}
