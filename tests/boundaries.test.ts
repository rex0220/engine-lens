import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ENGINE = fileURLToPath(new URL('../src/engine', import.meta.url));

/** エンジンで使わない名前（ENG-01: ブラウザーの API、ENG-02: 実行のたびに変わる値）。 */
const FORBIDDEN =
  /\b(?:window|document|navigator|localStorage|requestAnimationFrame|setTimeout|setInterval|performance|Date|Math\.random|crypto|globalThis)\b|\bMath\s*\[/g;

/** コメントを除く。`//` の前が `:` のもの（URL）は残す。 */
const stripComments = (source: string): string => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

/** ソース 1 つの違反。file は絶対パス。読み込んでよいのは、エンジンの中のファイルだけ。 */
function violations(file: string, source: string): string[] {
  const code = stripComments(source);
  const imported = [...code.matchAll(/(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)(['"])([^'"]+)\1/g)].map((match) => match[2] ?? '');
  const outside = imported.filter((name) => !name.startsWith('.') || relative(ENGINE, resolve(dirname(file), name)).split(sep)[0] === '..');
  return [...outside.map((name) => `import ${name}`), ...(code.match(FORBIDDEN) ?? [])];
}

describe('エンジンの境界（ENG-01・ENG-02）', () => {
  const files = readdirSync(ENGINE, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.ts'))
    .map((name) => join(ENGINE, name));

  it('エンジンのファイルを見つけている', () => {
    expect(files).toContain(join(ENGINE, 'definition', 'parse.ts'));
  });

  it.each(files)('%s は、外の部品とブラウザーの API を使わない', (file) => {
    expect(violations(file, readFileSync(file, 'utf8'))).toEqual([]);
  });

  it('違反を見つけられる', () => {
    const file = join(ENGINE, 'definition', 'x.ts');
    expect(violations(file, `import { useState } from 'react';`)).toEqual(['import react']);
    expect(violations(file, `import data from '../../samples/idle.json';`)).toEqual(['import ../../samples/idle.json']);
    expect(violations(file, `const m = import('node:fs');`)).toEqual(['import node:fs']);
    expect(violations(file, `const t = Date.now() + Math.random() + Math['random']();`)).toEqual(['Date', 'Math.random', 'Math[']);
    expect(violations(file, `import { a } from '../units'; // window は使わない`)).toEqual([]);
  });
});
