import { isDieselSettings, type NumberKey, rangeFor, type SettingKey, type Settings } from '../share/experiment';
import { ROTARY } from '../share/layout';
import type { Text } from './index';

// 画面で変えられる値の書き方と読み方（docs/architecture.md 5.11）。割合は % で書き、ほかは定義の JSON と同じ単位で書く。
// 書いた文字を読み戻すと、いつも同じ値になる。違う値が、同じ文字になることも無い（1C-04）。

type NumericKey = NumberKey | 'throttle' | 'amount' | 'load' | 'advance';
/** 数のすぐ後に付ける単位と、定義の値の小数点を右へ動かす桁の数 */
const UNITS: Readonly<Record<NumericKey, { readonly unit: string; readonly shift: 0 | 2 }>> = {
  inertia: { unit: ' kg·m²', shift: 0 },
  ratio: { unit: '', shift: 0 },
  octane: { unit: '', shift: 0 },
  wall: { unit: ' ℃', shift: 0 },
  spot: { unit: ' ℃', shift: 0 },
  mass: { unit: ' kg', shift: 0 },
  weight: { unit: '%', shift: 2 },
  shaft: { unit: '%', shift: 2 },
  rpm: { unit: ' rpm', shift: 0 },
  throttle: { unit: '%', shift: 2 },
  amount: { unit: '%', shift: 2 },
  load: { unit: ' N·m', shift: 0 },
  advance: { unit: '°', shift: 0 },
};

/**
 * 数を、丸めず、指数の形にもせずに書く。小数点は、文字のまま、右へ `shift` 桁動かす。2 進の数を 100 倍すると、端の桁が変わるため。
 * 桁は、読み戻すと同じ値になる、いちばん短いもの。
 */
export function decimal(value: number, shift: 0 | 2): string {
  if (value === 0) return '0';
  const [mantissa = '', exponent] = Math.abs(value).toExponential().split('e');
  const digits = mantissa.replace('.', '');
  const point = Number(exponent) + 1 + shift; // 小数点の左の桁の数
  const whole = point > 0 ? digits.slice(0, point).padEnd(point, '0') : '0';
  const rest = point > 0 ? digits.slice(point) : digits.padStart(digits.length - point, '0');
  return `${value < 0 ? '-' : ''}${whole}${rest === '' ? '' : `.${rest}`}`;
}
const plain = (key: NumericKey, value: number): string => decimal(value, UNITS[key].shift);
/** 整数の部分に、3 桁ごとの区切りを付ける */
export const comma = (written: string): string => written.replace(/^-?\d+/, (whole) => whole.replace(/\B(?=(?:\d{3})+$)/g, ','));

export const unitOf = (key: NumberKey): string => UNITS[key].unit.trim();
/** 書き込む欄の、初めの文字 */
export const writeNumber = (key: NumberKey, value: number): string => plain(key, value);
/** 書ける範囲。単位は付けない。範囲は、並びで違うことがある（10.4） */
export const rangeOf = (key: NumberKey, layout: Settings['layout'] = '1'): readonly [min: string, max: string] => {
  const { min, max } = rangeFor(key, layout);
  return [comma(plain(key, min)), comma(plain(key, max))];
};
/** 欄に書いてよい文字の数。いまの値 `now` を書いた文字のほうが長ければ、それも書き直せるようにする（1S-03） */
export const longestOf = (key: NumberKey, now: number): number => Math.max(12, writeNumber(key, now).length);
/** 3 桁ごとの区切りは、正しいところにあるときだけ読む。`0,5` の `,` は、小数点のつもりかもしれない（1C-05） */
const NUMBER = /^(?:(?:\d+|[1-9]\d{0,2}(?:,\d{3})+)(?:\.\d*)?|\.\d+)$/;
/** 全角の数字・小数点・区切りを、半角にする。`²` や `①` も数にする NFKC は使わない（1S-04） */
export const narrow = (written: string): string => written.replace(/[０-９．，]/g, (wide) => String.fromCharCode(wide.charCodeAt(0) - 0xfee0));
/** 欄に書いた数を、定義の値にする。数でないか、範囲の外なら null */
export function readNumber(key: NumberKey, written: string, layout: Settings['layout'] = '1'): number | null {
  const text = narrow(written).trim();
  if (!NUMBER.test(text)) return null;
  const value = Number(`${text.replaceAll(',', '')}e-${UNITS[key].shift}`);
  return rangeFor(key, layout).accepts(value) ? value : null;
}

/** 値の名前。2 気筒以上では、往復する部品の質量を合計と書く（6.4）。ロータリーでは、ローターの質量になる（10.4）。軽油では、進角を、噴射の時期と書く（7.4） */
export function nameSetting({ settings: { names, total, rotorMass, timing } }: Text, key: SettingKey, settings: Settings): string {
  if (key === 'mass' && settings.layout !== '1') return settings.layout === ROTARY ? rotorMass : total(names[key]);
  return key === 'advance' && isDieselSettings(settings) ? timing : names[key];
}

const isNumeric = (key: SettingKey): key is NumericKey => Object.hasOwn(UNITS, key);

/** 値 1 つを書く。`isShort` なら、空けて書く単位（rpm など）を省く。同じ値を 2 つ並べるときに使う */
export function writeSetting({ settings: t }: Text, key: SettingKey, value: Settings[SettingKey], isShort = false): string {
  if (isNumeric(key)) {
    const { unit } = UNITS[key];
    return `${comma(plain(key, Number(value)))}${isShort && unit.startsWith(' ') ? '' : unit}`;
  }
  if (key === 'layout') return t.layouts[value as Settings['layout']];
  if (key === 'from') return t.from[value as Settings['from']];
  if (key === 'slip') return t.slip(Number(value));
  if (key === 'supply') return t.supplies[value as NonNullable<Settings['supply']>];
  return value === true ? t.spark.on : t.spark.off;
}
