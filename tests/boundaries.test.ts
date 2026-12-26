import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const folder = (name: string): string => fileURLToPath(new URL(`../src/${name}`, import.meta.url));
const ENGINE = folder('engine');
const SAMPLES = folder('samples');
const SHARE = folder('share');
const EXPLAIN = folder('explain');
const TEXT = folder('text');
const MODEL = folder('ui/model');

/**
 * エンジンで使わない書き方（ENG-01: ブラウザーの API、ENG-02: 実行のたびに変わる値）。
 * `random` は、取り出し方がいろいろあるので、どこにあっても違反にする。その場で読み込む `import()` と `import.meta` も使わない。
 */
const FORBIDDEN =
  /\b(?:window|document|navigator|localStorage|sessionStorage|fetch|XMLHttpRequest|WebSocket|Worker|requestAnimationFrame|setTimeout|setInterval|queueMicrotask|performance|Date|Intl|random|crypto|globalThis|self|process|require|console)\b|\bMath\s*\[|\bimport\s*[(.]/g;

/** コメントを除く。文字列は残す。中の `//` をコメントとみなすと、その後ろの違反を見逃す（1S-05）。 */
const stripComments = (source: string): string =>
  source.replace(/(['"`])(?:\\[\s\S]|(?!\1)[^\\])*\1|\/\*[\s\S]*?\*\/|\/\/.*$/gm, (part, quote: string | undefined) => (quote === undefined ? '' : part));

/** ソース 1 つの違反。file は絶対パス。読み込んでよいのは、`allowed` の中のファイルだけ。 */
function violations(file: string, source: string, allowed: readonly string[] = [ENGINE]): string[] {
  const code = stripComments(source);
  // 前に `.` があれば、文字列の中の場所の名前（'start.from'）
  const imported = [...code.matchAll(/(?<!['".])\b(?:from|import)\s*(['"])([^'"]+)\1/g)].map((match) => match[2] ?? '');
  const isInside = (name: string): boolean => allowed.some((root) => relative(root, resolve(dirname(file), name)).split(sep)[0] !== '..');
  const outside = imported.filter((name) => !name.startsWith('.') || !isInside(name));
  return [...outside.map((name) => `import ${name}`), ...(code.match(FORBIDDEN) ?? [])];
}

const filesIn = (root: string): string[] =>
  readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.tsx?$/.test(name))
    .map((name) => join(root, name));

describe('エンジンの境界（ENG-01・ENG-02）', () => {
  const files = filesIn(ENGINE);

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
    expect(violations(file, `report('start.from', '…'); import{b}from'react';`)).toEqual(['import react']);
    expect(violations(file, `const m = import('node:fs');`)).toEqual(['import(']);
    expect(violations(file, 'const m = import (`node:fs`);')).toEqual(['import (']);
    expect(violations(file, `const t = Date.now() + Math.random() + Math['random']();`)).toEqual(['Date', 'random', 'Math[', 'random']);
    expect(violations(file, `const { random } = Math; const a = Math .random(); const b = random();`)).toEqual(['random', 'random', 'random']);
    expect(violations(file, `const page = await fetch(url);`)).toEqual(['fetch']);
    expect(violations(file, `import { a } from '../units'; // window は使わない`)).toEqual([]);
    expect(violations(file, `/* window */ const a = 1; /* it's\n document */ const b = 2;`)).toEqual([]);
  });

  it('文字列の中の `//` と `/*` を、コメントとみなさない（1S-05）', () => {
    const file = join(ENGINE, 'definition', 'x.ts');
    for (const text of [`"//"`, `'//'`, '`//`', `"/*"`, `'\\'//'`, `"https://example.com"`]) {
      expect(violations(file, `const url = ${text}; const get = () => Reflect.get(globalThis, 'location'); // window`), text).toEqual(['globalThis']);
    }
  });
});

describe('見本・組み替え・解説・文・画面のモデルの境界（5.2）', () => {
  /** 読み込んでよいフォルダー。どれも、React と DOM と時計を使わない */
  const ALLOWED = [
    [SAMPLES, [ENGINE, SAMPLES]],
    [SHARE, [ENGINE, SAMPLES, SHARE]],
    [EXPLAIN, [ENGINE, EXPLAIN]],
    [TEXT, [ENGINE, SAMPLES, SHARE, EXPLAIN, TEXT]],
    [MODEL, [ENGINE, SAMPLES, SHARE, EXPLAIN, MODEL]],
  ] as const;

  it.each(ALLOWED.flatMap(([root, allowed]) => filesIn(root).map((file) => [relative(folder(''), file), file, allowed] as const)))('%s', (_, file, allowed) => {
    expect(violations(file, readFileSync(file, 'utf8'), allowed)).toEqual([]);
  });

  it('どのフォルダーも、DOM の型を外して型を検査する。`location` などを、名前の一覧に頼らずに見つける（1D-05）', () => {
    const { compilerOptions, include } = JSON.parse(readFileSync(folder('../tsconfig.json'), 'utf8')) as { compilerOptions: { lib: string[]; types: string[] }; include: string[] };
    expect([compilerOptions.lib, compilerOptions.types]).toEqual([['ES2022'], []]);
    expect(include.map((name) => folder(`../${name}`)).sort()).toEqual([ENGINE, ...ALLOWED.map(([root]) => root)].sort());
    // 型を足し直す書き方も使わない
    for (const root of [ENGINE, ...ALLOWED.map(([root]) => root)]) for (const file of filesIn(root)) expect(readFileSync(file, 'utf8')).not.toMatch(/\/\/\/\s*<reference|\bdeclare\b/);
  });

  it('ファイルを見つけていて、違反を見つけられる', () => {
    for (const [root] of ALLOWED) expect(filesIn(root).length).toBeGreaterThan(0);
    const file = join(MODEL, 'x.ts');
    expect(violations(file, `import { useState } from 'react'; import '../panels/Panel'; import { a } from './reel';`, [ENGINE, MODEL])).toEqual(['import react', 'import ../panels/Panel']);
    expect(violations(file, `const now = performance.now();`, [ENGINE, MODEL])).toEqual(['performance']);
  });
});
