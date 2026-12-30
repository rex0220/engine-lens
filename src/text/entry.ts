import type { Fields, Limit } from '../engine';
import { type Field, type FieldKind, isFixed, type Place } from '../share/fields';
import type { BuildText } from './build';
import { comma, decimal, narrow } from './settings';

// 「作る」の欄の、数の書き方と読み方、範囲と単位（BLD-02、docs/architecture.md 11.3）。割合は % で書き、ほかは定義の JSON と同じ単位で書く。

/** 単位。コマは言葉なので、言語ごとの文にある */
const UNITS: Readonly<Partial<Record<Place, string>>> = {
  'crankshaft.inertia': 'kg·m²',
  'crankshaft.friction': 'N·m',
  'crankshaft.frictionPerSpeed': 'N·m/(rad/s)',
  'balancer.counterweight': '%',
  'balancer.shaft': '%',
  'cylinders.bore': 'mm',
  'cylinders.stroke': 'mm',
  'cylinders.rod': 'mm',
  'cylinders.reciprocatingMass': 'kg',
  'rotor.eccentricity': 'mm',
  'rotor.radius': 'mm',
  'rotor.width': 'mm',
  'rotor.mass': 'kg',
  'intake.open': '°',
  'intake.close': '°',
  'intake.area': 'mm²',
  'intake.throttleArea': 'mm²',
  'exhaust.open': '°',
  'exhaust.close': '°',
  'exhaust.area': 'mm²',
  'belt.lift': 'mm',
  wallTemperature: '℃',
  hotSpot: '℃',
  'start.rpm': 'rpm',
  'start.throttle': '%',
  'start.amount': '%',
  'start.load': 'N·m',
  'start.advance': '°',
};
/** 欄の横に書く単位。無ければ空 */
export const unitAt = ({ teeth }: BuildText, place: Place): string => (place === 'belt.slip' ? teeth : (UNITS[place] ?? ''));

const shiftOf = (kind: FieldKind): 0 | 2 => (kind === 'share' ? 2 : 0);
/** 欄に見せる文字。`written` は、JSON に書いてある文字で、`value` は、その値。書けない値は、書いてあるまま */
export function entryText(kind: FieldKind, value: unknown, written: string): string {
  if (kind === 'text' || kind === 'ids') return typeof value === 'string' ? value : written;
  return kind === 'share' && typeof value === 'number' && Number.isFinite(value) ? decimal(value, 2) : written;
}
/** 3 桁ごとの区切りは、正しいところにあるときだけ読む（1C-05）。`0.` は、まだ書きかけ */
const NUMBER = /^([+-]?)((?:\d+|[1-9]\d{0,2}(?:,\d{3})+)(?:\.\d+)?|\.\d+)(?:e([+-]?\d{1,4}))?$/i;
/** 欄に書いた文字を、JSON に書く文字にする。まだ数になっていないものは null */
export function readEntry(kind: FieldKind, typed: string): string | null {
  if (kind === 'text' || kind === 'ids') return JSON.stringify(typed);
  const [, sign, digits = '', exponent = '0'] = NUMBER.exec(narrow(typed).replace(/[−－]/g, '-').trim()) ?? [];
  if (sign === undefined) return null;
  const value = Number(`${sign}${digits.replaceAll(',', '')}e${Number(exponent) - shiftOf(kind)}`);
  return Number.isFinite(value) ? String(value) : null;
}

/** 写した元の値などを、文の中に書く。長い数は 7 桁で見せる（11.3） */
export function shortValue(text: BuildText, { kind, place }: Field, value: unknown, namesOf: (value: string) => string | undefined): string {
  if (value === undefined) return text.nothing;
  if (typeof value === 'number') {
    const unit = unitAt(text, place);
    const written = comma(decimal(Number(value.toPrecision(7)), shiftOf(kind)));
    return unit === '%' || unit === '°' ? `${written}${unit}` : written;
  }
  return namesOf(String(value)) ?? String(value);
}

/** 欄の横に書く、入れられる範囲。書けないものは空 */
export function rangeText({ ranges: t }: BuildText, json: Fields, field: Field, limit: Limit | undefined, letters: number): string {
  const { kind } = field;
  if (kind === 'text' || kind === 'ids') return t.letters(letters);
  if (isFixed(json, field)) return t.fixed;
  if (limit === undefined) return '';
  if (limit.kind === 'uneven') return t.uneven[limit.base];
  const write = (value: number): string => comma(decimal(value, shiftOf(kind)));
  if (limit.kind === 'relative') {
    const { base, min, max } = limit;
    return base === 'piston' || base === 'face' ? t.relative[base](`${decimal(min, 2)}`, `${decimal(max, 2)}`) : t.relative[base](decimal(min, 0), decimal(max, 0));
  }
  const { least, most, isWhole } = limit;
  if (most === Infinity) return t.least(write(least));
  return isWhole ? t.whole(write(least), write(most)) : t.between(write(least), write(most));
}
