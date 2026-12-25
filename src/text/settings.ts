import { BUILD_RANGES, type NumberKey, type SettingKey, type Settings } from '../share/experiment';
import type { Text } from './index';

// 画面で変えられる値の書き方と読み方（docs/architecture.md 5.11）。割合は % で書き、ほかは定義の JSON と同じ単位で書く。

type NumericKey = NumberKey | 'throttle' | 'load' | 'advance';
/** 数のすぐ後に付ける単位と、定義の値の何倍で書くか */
const UNITS: Readonly<Record<NumericKey, { readonly unit: string; readonly times: number }>> = {
  inertia: { unit: ' kg·m²', times: 1 },
  ratio: { unit: '', times: 1 },
  mass: { unit: ' kg', times: 1 },
  weight: { unit: '%', times: 100 },
  shaft: { unit: '%', times: 100 },
  rpm: { unit: ' rpm', times: 1 },
  throttle: { unit: '%', times: 100 },
  load: { unit: ' N·m', times: 1 },
  advance: { unit: '°', times: 1 },
};
/** 100 倍や 100 分の 1 にしたときの、2 進の丸めを消す */
const rounded = (value: number): number => Number(value.toPrecision(12));

export const unitOf = (key: NumberKey): string => UNITS[key].unit.trim();
/** 書き込む欄の、初めの文字 */
export const writeNumber = (key: NumberKey, value: number): string => String(rounded(value * UNITS[key].times));
/** 書ける範囲。単位は付けない */
export const rangeOf = (key: NumberKey): readonly [min: string, max: string] => {
  const { min, max } = BUILD_RANGES[key];
  return [comma(min * UNITS[key].times), comma(max * UNITS[key].times)];
};
/** 欄に書いた数を、定義の値にする。数でないか、範囲の外なら null。全角の数字と、3 桁ごとの区切りも読む */
export function readNumber(key: NumberKey, written: string): number | null {
  const text = written.normalize('NFKC').replaceAll(',', '').trim();
  if (!/^(?:\d+\.?\d*|\.\d+)$/.test(text)) return null;
  const value = rounded(Number(text) / UNITS[key].times);
  return BUILD_RANGES[key].accepts(value) ? value : null;
}

const comma = (value: number): string => rounded(value).toLocaleString('en-US', { maximumFractionDigits: 6 });
const isNumeric = (key: SettingKey): key is NumericKey => Object.hasOwn(UNITS, key);

/** 値 1 つを書く。`isShort` なら、空けて書く単位（rpm など）を省く。同じ値を 2 つ並べるときに使う */
export function writeSetting({ settings: t }: Text, key: SettingKey, value: Settings[SettingKey], isShort = false): string {
  if (isNumeric(key)) {
    const { unit, times } = UNITS[key];
    return `${comma(Number(value) * times)}${isShort && unit.startsWith(' ') ? '' : unit}`;
  }
  if (key === 'from') return t.from[value as Settings['from']];
  return value === true ? t.spark.on : t.spark.off;
}
