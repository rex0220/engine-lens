// @ts-check
// 公開するもの（dist/）の確かめ（docs/architecture.md 5.15、REL-01・REL-02）。ワークフローが、ビルドの後に走らせる。
//
// 使い方: node scripts/check-dist.mjs [フォルダー。省くと dist] [--base /engine-lens/]
// 問題が無ければ 0、あれば書き出して 1 で終わる。
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parseArgs } from 'node:util';

/** 置いてよいもの。試作・ソースマップ・見本の元のファイルなどが混ざったら気づく */
const ALLOWED = [/^index\.html$/, /^favicon\.svg$/, /^license\.txt$/, /^third-party-licenses\.md$/, /^tailwindcss-license\.txt$/, /^assets\/[\w-]+\.(?:js|css)$/];
/** ライセンスの原文と、その表示を置くところ（5.13） */
const LICENSES = [
  ['Engine Lens', 'LICENSE', 'license.txt'],
  ['react', 'node_modules/react/LICENSE', 'third-party-licenses.md'],
  ['react-dom', 'node_modules/react-dom/LICENSE', 'third-party-licenses.md'],
  ['scheduler', 'node_modules/scheduler/LICENSE', 'third-party-licenses.md'],
  ['tailwindcss', 'node_modules/tailwindcss/LICENSE', 'tailwindcss-license.txt'],
];
const SITE = 'https://site.invalid';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { base: { type: 'string', default: '/' } } });
const dir = positionals[0] ?? 'dist';
const { base } = values;
/** @type {string[]} */
const problems = [];

/** 普通のファイルで、空でない。 @param {string} path */
const isFilled = (path) => existsSync(join(dir, path)) && statSync(join(dir, path)).isFile() && statSync(join(dir, path)).size > 0;
/** @param {string} path */
const read = (path) => (isFilled(path) ? readFileSync(join(dir, path), 'utf8') : '');

if (!isFilled('index.html')) {
  problems.push(`${dir}/index.html が無い`);
} else {
  const files = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).replaceAll('\\', '/'));
  for (const file of files) {
    if (!ALLOWED.some((form) => form.test(file))) problems.push(`公開しないはずのファイルがある: ${file}`);
    // このサイトの CSS は、ほかのファイルを読まない
    if (file.endsWith('.css') && /@import|url\(\s*["']?(?!data:|#)/i.test(read(file))) problems.push(`${file} が、ほかのファイルを読んでいる`);
  }

  // Vite の書き出す形だけを読む。ほかの書き方（単引用符など）は、読めないものとして断る
  const html = read('index.html').replace(/<!--[\s\S]*?-->/g, '');
  /** ファイルを読むタグ。 @type {string[]} */
  const loaded = [];
  for (const [tag, name] of html.matchAll(/<([a-z][\w-]*)\b[^>]*>/gi)) {
    if (/\s(?:srcset|data|poster|style)\s*=/i.test(tag) || /^(?:base|iframe|style)$/i.test(name ?? '')) problems.push(`index.html に、確かめていないタグがある: ${tag}`);
    const written = /\s(?:src|href)="([^"]*)"/.exec(tag)?.[1];
    if (written === undefined) {
      if (/^(?:script|link)$/i.test(name ?? '') || /\s(?:src|href)\s*=/i.test(tag)) problems.push(`index.html に、読むファイルの分からないタグがある: ${tag}`);
      continue;
    }
    // `..` やほかのサイトも、ブラウザーと同じに直してから比べる
    const url = URL.canParse(written, SITE + base) ? new URL(written, SITE + base) : null;
    if (url === null || url.origin !== SITE || !url.pathname.startsWith(base)) {
      problems.push(`index.html の ${written} が、${base} の下でない`);
      continue;
    }
    const path = url.pathname.slice(base.length);
    loaded.push(tag);
    if (!isFilled(path)) problems.push(`index.html の読む ${written} が無い`);
  }
  if (!loaded.some((tag) => /^<script\b.*\stype="module"/.test(tag))) problems.push('index.html がスクリプトを読んでいない');
  if (!loaded.some((tag) => /^<link\b.*\srel="stylesheet"/.test(tag))) problems.push('index.html がスタイルを読んでいない');

  // 表示は、もとの文と照らし合わせる
  for (const [name = '', from = '', place = ''] of LICENSES) {
    const original = readFileSync(new URL(`../${from}`, import.meta.url), 'utf8');
    const text = read(place);
    // third-party-licenses.md は、部品ごとに「## 名前 - 版 (種類)」の見出しがある
    const section = place.endsWith('.md') ? (text.split(/^## /m).find((each) => each.startsWith(`${name} - `)) ?? '') : text;
    if (!section.includes(original)) problems.push(`${place} に、${name} の表示が無い`);
  }
}

for (const problem of problems) console.error(problem);
if (problems.length > 0) process.exitCode = 1;
else console.log(`${dir} は公開できます（${base}）`);
