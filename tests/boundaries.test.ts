import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ENGINE = fileURLToPath(new URL('../src/engine', import.meta.url));

/**
 * エンジンで使わない書き方（ENG-01: ブラウザーの API、ENG-02: 実行のたびに変わる値）。
 * `random` は、取り出し方がいろいろあるので、どこにあっても違反にする。その場で読み込む `import()` と `import.meta` も使わない。
 */
const FORBIDDEN =
  /\b(?:window|document|navigator|localStorage|sessionStorage|fetch|XMLHttpRequest|WebSocket|Worker|requestAnimationFrame|setTimeout|setInterval|queueMicrotask|performance|Date|Intl|random|crypto|globalThis|self|process|require|console)\b|\bMath\s*\[|\bimport\s*[(.]/g;

/** コメントを除く。`//` の前が `:` のもの（URL）は残す。 */
const stripComments = (source: string): string => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

/** ソース 1 つの違反。file は絶対パス。読み込んでよいのは、エンジンの中のファイルだけ。 */
function violations(file: string, source: string): string[] {
  const code = stripComments(source);
  const imported = [...code.matchAll(/(?<!['"])\b(?:from|import)\s*(['"])([^'"]+)\1/g)].map((match) => match[2] ?? '');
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
    expect(violations(file, `import{a}from'react';import"node:fs";export * from "vue";`)).toEqual(['import react', 'import node:fs', 'import vue']);
    expect(violations(file, `const m = import('node:fs');`)).toEqual(['import(']);
    expect(violations(file, 'const m = import (`node:fs`);')).toEqual(['import (']);
    expect(violations(file, `const t = Date.now() + Math.random() + Math['random']();`)).toEqual(['Date', 'random', 'Math[', 'random']);
    expect(violations(file, `const { random } = Math; const a = Math .random(); const b = random();`)).toEqual(['random', 'random', 'random']);
    expect(violations(file, `const page = await fetch(url);`)).toEqual(['fetch']);
    expect(violations(file, `import { a } from '../units'; // window は使わない`)).toEqual([]);
  });
});
