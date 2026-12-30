import type { Engine } from '../engine';
import type { BuildText } from './build';
import { buildEn } from './build-en';
import { buildJa } from './build-ja';
import { en } from './en';
import { ja } from './ja';
import { ownEn } from './own-en';
import { ownJa } from './own-ja';
import { rotaryEn } from './rotary-en';
import { rotaryJa } from './rotary-ja';

// 言語ごとの辞書（docs/architecture.md 5.9）。ロータリーと、自分のエンジンでは、言葉を置き換えた組を使う（10.6・11.6）。

export type Text = typeof ja;

export const LANGUAGES = { ja: '日本語', en: 'English' } as const;
export type Language = keyof typeof LANGUAGES;
export const isLanguage = (value: unknown): value is Language => typeof value === 'string' && Object.hasOwn(LANGUAGES, value);
/** ブラウザーの言語から、初めの言語を決める。日本語なら日本語、ほかは英語。 */
export const languageFor = (preferred: string): Language => (/^ja\b/i.test(preferred) ? 'ja' : 'en');
export const TEXTS: Readonly<Record<Language, Text>> = { ja, en };
export const ROTARY_TEXTS: Readonly<Record<Language, Text>> = { ja: rotaryJa, en: rotaryEn };
/** 自分のエンジンと、共有されたエンジンのもの（11.6） */
const OWN_TEXTS: Readonly<Record<Language, Text>> = { ja: ownJa(ja), en: ownEn(en) };
const OWN_ROTARY_TEXTS: Readonly<Record<Language, Text>> = { ja: ownJa(rotaryJa), en: ownEn(rotaryEn) };
/** 「作る」の文（11.4） */
export const BUILD_TEXTS: Readonly<Record<Language, BuildText>> = { ja: buildJa, en: buildEn };
/** そのエンジンの形に合う文の組。`isOwn` は、公開済みの実験でないか */
export const textFor = (language: Language, { rotor }: Pick<Engine, 'rotor'>, isOwn = false): Text => {
  if (isOwn) return (rotor === null ? OWN_TEXTS : OWN_ROTARY_TEXTS)[language];
  return (rotor === null ? TEXTS : ROTARY_TEXTS)[language];
};
export { type BuildText, nameField, nameFully, namePart, namePlace } from './build';
export { entryText, rangeText, readEntry, shortValue, unitAt } from './entry';
export { longestOf, nameSetting, readNumber, rangeOf, unitOf, writeNumber, writeSetting } from './settings';
export { clearanceText, cycleName, delayWords, returnedText, tellStory, type ToldStory } from './story';
