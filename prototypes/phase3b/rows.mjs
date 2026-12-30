// 公開した URL の一覧（tests/urls/）の行と、その定義。同じ実験・同じ組み替えの行では、読んだ定義を使い回す（付録 I.5）。
import { readdirSync, readFileSync } from 'node:fs';
import { decodeShare } from '../../src/share/index.ts';

const folder = new URL('../../tests/urls/', import.meta.url);
const lines = new Set(readdirSync(folder).flatMap((file) => readFileSync(new URL(file, folder), 'utf8').split('\n').filter((line) => line.startsWith('v=1&')).map((line) => line.split('\t')[0])));
const known = new Map();
export const rows = [...lines].map((row) => {
  const plain = row.split('&').filter((part) => /^(v|e|set)=/.test(part)).join('&');
  if (!known.has(plain)) {
    const result = decodeShare(plain);
    if (!result.ok) throw new Error(`${result.problem} ${plain}`);
    known.set(plain, result.shared.engine.definition);
  }
  return { row, bare: row.split('&').filter((part) => !part.startsWith('last=')).join('&'), definition: known.get(plain) };
});
