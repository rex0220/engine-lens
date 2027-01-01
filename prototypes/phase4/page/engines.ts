import type { Model, SampleId } from "../../../src/samples";
export type FuelName = "gasoline" | "diesel" | "hydrogen";
import { enginesEn } from './engines-en';
import { enginesJa } from './engines-ja';

// 「エンジンと実験」のタブの文の形（設計書 12.2・12.4）。実装では src/text/help-engines.ts へ移す。
// 種類と実験の名前は、画面の辞書（`models`・`samples`）から取る。ここには書かない。

/** 種類の特長（HLP-09）。`real` は、本物のこと。出典を読めたものだけ */
export interface Feature { readonly what: string; readonly good: string; readonly weak: string; readonly real?: string }
/** 実験の 3 つの文（HLP-10） */
export interface Told { readonly text: string; readonly look: string; readonly why: string }
export interface EnginesText {
  readonly tab: string;
  readonly intro: string;
  /** 目次の名前と、目次へ戻るボタン */
  readonly contents: string;
  readonly back: string;
  readonly labels: Readonly<Record<'good' | 'weak' | 'real' | 'look' | 'why', string>>;
  readonly fuels: {
    readonly heading: string;
    readonly item: string;
    readonly names: Readonly<Record<FuelName, string>>;
    readonly rows: readonly (readonly [name: string, values: Readonly<Record<FuelName, string>>])[];
    readonly notes: readonly string[];
  };
  readonly features: Readonly<Record<Model, Feature>>;
  readonly experiments: Readonly<Record<SampleId, Told>>;
  readonly note: string;
}
export const ENGINES: Readonly<Record<'ja' | 'en', EnginesText>> = { ja: enginesJa, en: enginesEn };
