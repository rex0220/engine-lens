import { type Fields, FUELS, STARTS, SUPPLIES } from '../../engine';
import { differing, type Origin, settingsOf } from '../../share/experiment';
import { type Difference, type Field, formOf, type Place } from '../../share/fields';
import { LAYOUT_IDS } from '../../share/layout';
import { BUILD_TEXTS, type BuildText, type Language, nameField, nameFully, shortValue, type Text, TEXTS, unitAt } from '../../text';
import { fixed, UNITS } from '../../text/format';
import type { Deed } from '../model/draft';
import type { Readable } from '../model/edit';
import { type JsonTrouble, MAX_BYTES, MAX_DEPTH } from '../model/json-text';

// 「作る」の画面と、自分のエンジンの欄で使う、名前と文（docs/architecture.md 11.3〜11.5）。文は src/text/ にあり、ここでは、画面のモデルの値を当てはめる。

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
/** 容積。「動かす」の排気量より、1 桁多く書く。小さい燃焼室の違いも見えるように */
export const cc = (cubicMeters: number): string => `${fixed(UNITS.volume.convert(cubicMeters), 1)} cc`;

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
export const valueText = (words: Words, field: Field, value: unknown, json: Fields): string => shortValue(words.t, field, value, (each) => choicesOf(words, field, json).find(([key]) => key === each)?.[1]);
/** 欄の値を、単位を付けて書く。`json` は、その値の入っている定義 */
export function fullText(words: Words, field: Field, value: unknown, json: Fields): string {
  if (typeof value === 'number' && field.place === 'belt.slip') return words.text.settings.slip(value);
  const written = valueText(words, field, value, json);
  const unit = typeof value === 'number' ? unitAt(words.t, field.place) : '';
  return written.endsWith(unit) ? written : `${written} ${unit}`;
}
/** 写した元の名前 */
export function originName({ t, text }: Words, { sample, settings }: Origin): string {
  const name = text.samples[sample];
  return differing(settingsOf(sample), settings).length === 0 ? name : t.rebuilt(name);
}
/** 写した元と違う値の名前。形が違えば、同じ名前の別のもの（おもり、絞りの面積）に、どちらの形のものかを付ける */
export function differenceName({ t }: Words, { field, form, cylinder }: Pick<Difference, 'field' | 'form' | 'cylinder'>, isOtherShape: boolean): string {
  const name = nameFully(t, field, form, cylinder);
  const isAmbiguous = isOtherShape && field.differsBy === 'shape' && field.shape === undefined && name === nameFully(t, field, { ...form, isRotary: !form.isRotary }, cylinder);
  return isAmbiguous ? t.ofShape(name, form.isRotary) : name;
}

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
