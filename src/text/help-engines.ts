import type { FUELS } from '../engine';
import type { Model, SampleId } from '../samples';

// 案内の「エンジンと実験」の、文の形（HLP-07〜10、docs/architecture.md 12.2）。文は help-engines-ja.ts・help-engines-en.ts。
// 種類と実験は ID で引く。名前は画面の辞書（`models`・`samples`）から取るので、ここには持たない（AD-67）。

export type Fuel = (typeof FUELS)[number];

/** 種類の特長（HLP-09）。`what` は、何のエンジンか。`real` は、本物のこと。出典を読めたときだけ */
export interface HelpFeature {
  readonly what: string;
  readonly good: string;
  readonly weak: string;
  readonly real?: string;
}
/** 実験の、概要・見どころ・なぜ（HLP-10） */
export interface HelpExperiment {
  readonly text: string;
  readonly look: string;
  readonly why: string;
}
export interface HelpEngines {
  readonly intro: string;
  /** 目次の、読み上げの名前 */
  readonly contents: string;
  /** 目次へ戻るボタン */
  readonly back: string;
  /** 文の前に付ける名札 */
  readonly labels: Readonly<Record<'good' | 'weak' | 'real' | 'look' | 'why', string>>;
  /** 燃料の比べ（HLP-08） */
  readonly fuels: {
    readonly heading: string;
    /** 項目の列の見出し */
    readonly item: string;
    readonly names: Readonly<Record<Fuel, string>>;
    readonly rows: readonly (readonly [name: string, values: Readonly<Record<Fuel, string>>])[];
    readonly notes: readonly string[];
  };
  readonly features: Readonly<Record<Model, HelpFeature>>;
  readonly experiments: Readonly<Record<SampleId, HelpExperiment>>;
  /** 仮の値の断り */
  readonly note: string;
}
