import { FUELS, STARTS, SUPPLIES } from '../../engine';
import { type Difference, type Field, formOf, type Place } from '../../share/fields';
import { LAYOUT_IDS } from '../../share/layout';
import { BUILD_TEXTS, type BuildText, type Language, nameField, nameFully, shortValue, type Text, TEXTS } from '../../text';
import type { Deed } from '../model/draft';
import type { Readable } from '../model/edit';
import { type JsonTrouble, MAX_BYTES, MAX_DEPTH } from '../model/json-text';

// 「作る」の画面で使う、名前と文（docs/architecture.md 11.3〜11.5）。文は src/text/ にあり、ここでは、画面のモデルの値を当てはめる。

export interface Words {
  /** 「作る」の文 */
  readonly t: BuildText;
  /** 「動かす」と同じ文 */
  readonly text: Text;
}
export const wordsFor = (language: Language): Words => ({ t: BUILD_TEXTS[language], text: TEXTS[language] });

/** 大きさ。上限を超えたものが「16 KB」にならないように、切り上げる */
export const kilobytes = (bytes: number): string => `${Math.ceil((bytes / 1024) * 10) / 10} KB`;
export const LIMIT = kilobytes(MAX_BYTES);

/** 欄の HTML の ID。検査の結果から移るときに使う */
export const fieldId = (place: Place, cylinder: number | null = null): string => `build-${place}${cylinder === null || cylinder === 0 ? '' : `-${cylinder + 1}`}`;
/** 「計算する」の入り切りの ID */
export const switchId = (name: string): string => `build-${name}-on`;
/** 部品の欄のまとまりと、動かせるかどうかの文の ID */
export const [PART_ID, VERDICT_ID] = ['build-part', 'build-verdict'] as const;

/** 選ぶ欄の、値と名前。値は、JSON に書いてある値を `String()` にしたもの */
export function choicesOf({ t, text: { settings: s } }: Words, { place }: Field, json: Readable['json']): readonly (readonly [value: string, name: string])[] {
  const name = <K extends string>(values: readonly K[], names: Readonly<Record<K, string>>) => values.map((value) => [value, names[value]] as const);
  switch (place) {
    case 'layout':
      return name(LAYOUT_IDS, s.layouts);
    case 'fuel':
      return name(FUELS, t.fuels);
    case 'supply':
      return name(SUPPLIES, s.supplies);
    case 'start.from': {
      // 始める所は、ロータリーと、ベルトのずれの計算で違う（9.3・10.6）
      const running = formOf(json).isRotary ? s.fromIntake : json.belt === undefined ? s.fromChoices.running : s.fromExhaust;
      return name(STARTS, { ...s.fromChoices, running });
    }
    case 'start.spark':
    case 'start.injection':
      return [['true', s.spark.on], ['false', s.spark.off]];
    default:
      return [];
  }
}
/** 欄の値を、文の中に書く */
export const valueText = (words: Words, field: Field, value: unknown, json: Readable['json']): string => shortValue(words.t, field, value, (each) => choicesOf(words, field, json).find(([key]) => key === each)?.[1]);

/** 並びや燃料を替えて、一緒に変わった欄の名前。気筒の ID は、1 つにまとめる */
export const changedNames = ({ t }: Words, differences: readonly Difference[], chosen: Field): readonly string[] => [
  ...new Set(differences.filter(({ field }) => field.place !== chosen.place).map(({ field, form }) => (field.kind === 'ids' ? t.fields[field.place] : nameFully(t, field, form)))),
];

/** 1 回の変更の名前。「元に戻す」で読み上げる */
export function deedName({ t }: Words, deed: Deed): string {
  const { deeds } = t.notices;
  if (deed.kind !== 'field' && deed.kind !== 'restore') return deeds[deed.kind];
  const name = nameFully(t, deed.field, deed.form, deed.cylinder);
  return deed.kind === 'field' ? name : deeds.restore(name);
}
/** 欄の名前。部品の欄の中で使う */
export const labelOf = ({ t }: Words, field: Field, json: Readable['json'], cylinder: number | null): string => nameField(t, field, formOf(json), cylinder);

/** JSON として読めないわけ */
export function troubleText({ t: { check: t } }: Words, trouble: JsonTrouble): string {
  switch (trouble.why) {
    case 'large':
      return t.large(kilobytes(trouble.bytes), LIMIT);
    case 'deep':
      return t.deep(MAX_DEPTH);
    case 'duplicate':
      return t.duplicate(trouble.name);
    default:
      return t[trouble.why];
  }
}
