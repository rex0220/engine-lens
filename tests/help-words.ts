import { expect } from 'vitest';
import { LANGUAGES, type Language } from '../src/text';
import { HELP_TEXTS, helpParts } from '../src/text/help';
import { SKIPS } from '../src/ui/model/player';
import { SLIPS } from '../src/share/experiment';

// 使い方の案内の文を、決まりやエンジンから組み立てた言葉と比べる道具。help.test.ts と help-engines.test.ts で使う。

export const BOTH = Object.keys(LANGUAGES) as Language[];
/** 英語の、数の言葉 */
export const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen'];

/** 文字だけを、鍵の道と組にして並べる。まとめて進めるサイクルの数と、ベルトのずれは、画面に出るものを渡す */
export function stringsOf(value: unknown, path = ''): (readonly [path: string, text: string])[] {
  if (typeof value === 'string') return [[path, value]];
  if (path === '.settings.slip') return SLIPS.map((slip) => [`${path}.${slip}`, (value as (slip: number) => string)(slip)]);
  if (path === '.controls.skip') return SKIPS.map((cycles) => [`${path}.${cycles}`, (value as (cycles: number) => string)(cycles)]);
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, inner]) => stringsOf(inner, `${path}.${key}`));
}
export const namesIn = (text: string): readonly string[] => helpParts(text).filter(({ kind }) => kind === 'name').map((part) => part.text);

export type Pick = (texts: (typeof HELP_TEXTS)[Language]) => string;
/** 確かめた言葉。文と組にする */
const told: Record<Language, (readonly [text: string, word: string])[]> = { ja: [], en: [] };
/** 2 つの言語の文に、その言葉がある */
export function expectWords(pick: Pick, ja: readonly string[], en: readonly string[]): void {
  for (const [language, words] of [['ja', ja], ['en', en]] as const) {
    const text = pick(HELP_TEXTS[language]);
    for (const word of words) {
      expect(text).toContain(word);
      told[language].push([text, word]);
    }
  }
}

const NUMBER = {
  ja: /[0-9]|[一二]次/,
  en: /[0-9]|\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|first|second|third|fourth|fifth|tenth|half|once|twice)\b/i,
};
/** 確かめた言葉を、1 回につき 1 か所だけ消す。同じ言葉を別の主張でくり返すと、残る（4A-06） */
export const withoutTold = (text: string, words: readonly string[]): string => words.reduce((rest, word) => rest.replace(word, ''), text);
/** 案内の文のうち、`isHere` の道にあって、`expectWords` でまだ確かめていない数か、数の言葉が残るもの。`usual` は、計算と関わらない言い回し */
export const numbersLeft = (language: Language, isHere: (path: string) => boolean, usual: RegExp): readonly string[] =>
  stringsOf(HELP_TEXTS[language]).filter(([path]) => isHere(path)).flatMap(([path, text]) => {
    const rest = withoutTold(text.replace(usual, ''), told[language].filter(([whole]) => whole.includes(text)).map(([, word]) => word));
    return NUMBER[language].test(rest) ? [`${path}: ${rest}`] : [];
  });
/** help-engines.test.ts で確かめる文。見どころと概要と断りは、ほかの文と同じ数を使うので、help.test.ts で確かめる */
export const isEnginesOnly = (path: string): boolean => path.startsWith('.engines.') && !/^\.engines\.(?:note|experiments\.[^.]+\.(?:text|look))$/.test(path);
