// 「エンジンと実験」の文を調べる（設計書 12.4、付録 J.2）。使い方: node --import ../phase3b/hooks.mjs check-text.mjs
import { ENGINES } from './page/engines.ts';
import { BUILD_TEXTS, ROTARY_TEXTS, TEXTS } from '../../src/text/index.ts';
import { helpParts } from '../../src/text/help.ts';

const strings = (value, path = '') => (typeof value === 'string' ? [[path, value]] : typeof value === 'object' && value !== null ? Object.entries(value).flatMap(([key, each]) => strings(each, `${path}.${key}`)) : []);
const marks = (text) => helpParts(text).filter(({ kind }) => kind === 'name').map(({ text: name }) => name);
const [all, paths] = [{}, {}];
for (const language of ['ja', 'en']) {
  all[language] = strings(ENGINES[language]); paths[language] = new Map();
  for (const words of [BUILD_TEXTS, ROTARY_TEXTS, TEXTS]) for (const [path, text] of strings(words[language])) { const name = text.replace(/\u200b/g, '').replace(/^[▶◀] | [▶◀]$/g, ''); paths[language].set(name, [...(paths[language].get(name) ?? []), path]); }
  const missing = all[language].flatMap(([path, text]) => marks(text).filter((name) => !paths[language].has(name)).map((name) => `${path}: ${name}`));
  const banned = all[language].filter(([, text]) => /モデル|見本|\bmodels?\b|\bsamples?\b/i.test(text)); const sentences = (text) => text.split(language === 'ja' ? '。' : /[.](?= |$)/).filter((each) => each.trim() !== '').length;
  const why = Object.values(ENGINES[language].experiments).map((each) => sentences(each.why)); const feature = Object.values(ENGINES[language].features).flatMap((each) => [each.good, each.weak, each.real].filter(Boolean).map(sentences));
  console.log(language, `文 ${all[language].length}、文字 ${all[language].reduce((sum, [, text]) => sum + text.length, 0)}、画面に無い名前 ${missing.length} ${missing.join(' / ')}、使わない言葉 ${banned.length}、「なぜ」の文の数 ${Math.min(...why)}〜${Math.max(...why)}、特長の 1 つの欄 ${Math.min(...feature)}〜${Math.max(...feature)}`);
}
const unlike = all.ja.flatMap(([path, text], i) => { const other = all.en[i]; if (other[0] !== path) return [`鍵 ${path}`]; const keys = (language, each) => marks(each).map((name) => paths[language].get(name) ?? []); const [a, b] = [keys('ja', text), keys('en', other[1])]; return a.every((one) => b.some((two) => one.some((key) => two.includes(key)))) && b.every((one) => a.some((two) => one.some((key) => two.includes(key)))) ? [] : [path]; });
const numbers = (text) => (text.replace(/(\d),(?=\d{3})/g, '$1').match(/\d+(?:\.\d+)?/g) ?? []).sort().join(); const other = all.ja.filter(([, text], i) => numbers(text) !== numbers(all.en[i][1])).map(([path, text], i) => `${path}（${numbers(text)}｜${numbers(all.en.find(([each]) => each === path)[1])}）`);
console.log(`日英で指す項目が違う文 ${unlike.length} ${unlike.join(' ')}`); console.log(`日英で数字が違う文 ${other.length}:\n  ${other.join('\n  ')}`);
