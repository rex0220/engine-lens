import type { IgnitionMark } from '../../explain';
import type { Sample, Section } from './recent';

// 波形と PV 線図の、目盛りと線（docs/architecture.md 5.8）。

/** 1・2・5 刻みの目盛り。`low` と `high` も目盛りの上にある。 */
export interface Ticks {
  readonly low: number;
  readonly high: number;
  readonly step: number;
  /** 小さい順 */
  readonly values: readonly number[];
}

/**
 * `least` から `most` までを含む目盛り。`count` は、区切りの数の上限。
 * 範囲が `span` より狭ければ、上へ広げる。わずかな変化を、大きな山に見せないため。
 */
export function ticksOf(least: number, most: number, count: number, span: number): Ticks {
  const top = Math.max(most, least + span);
  const digit = 10 ** Math.floor(Math.log10((top - least) / count));
  // 端がちょうど目盛りの上にあるとき、割り算の丸めで 1 つ余らせない
  const first = (step: number): number => Math.floor(least / step + 1e-9);
  const last = (step: number): number => Math.ceil(top / step - 1e-9);
  const step = [1, 2, 5, 10, 20].map((times) => times * digit).find((each) => last(each) - first(each) <= count) ?? 50 * digit;
  const values = Array.from({ length: last(step) - first(step) + 1 }, (_, i) => Number(((first(step) + i) * step).toPrecision(12)));
  return { low: values[0] ?? least, high: values.at(-1) ?? top, step, values };
}

/** 続いた区間の点を、`key` が同じ間だけつなぐ。古い順。 */
export function strandsOf<K>(sections: readonly Section[], key: (section: Section) => K): readonly { readonly key: K; readonly samples: readonly Sample[] }[] {
  const strands: { key: K; samples: Sample[] }[] = [];
  for (const section of sections) {
    const own = key(section);
    const open = strands.at(-1);
    if (open !== undefined && open.key === own) open.samples.push(...section.samples);
    else strands.push({ key: own, samples: [...section.samples] });
  }
  return strands;
}

/**
 * 区間の、`elapsed` 秒まで。`now` はその瞬間の値。`elapsed` が null なら、区間の全部。
 * その後の操作で、時間が進まないままトルクが変わっていれば、変わった後の値までつなぐ（1D-01）。
 */
export function partOf(section: Section, elapsed: number | null, now: Sample): Section {
  if (elapsed === null && section.samples.at(-1)?.torque === now.torque) return section;
  const past = elapsed === null ? section.samples : section.samples.filter((sample) => sample.elapsed < elapsed);
  return { ...section, samples: [...past, now] };
}

/** 値から、画面の上の場所（ピクセル） */
type Place = (sample: Sample) => number;
const spot = (x: number, y: number): string => `${x.toFixed(1)} ${y.toFixed(1)}`;

/** 折れ線の `d`。 */
export const lineOf = (samples: readonly Sample[], x: Place, y: Place): string => samples.map((sample, i) => `${i === 0 ? 'M' : 'L'}${spot(x(sample), y(sample))}`).join('');

/** 線と `base` の高さの間を塗る `d`。 */
export function areaOf(samples: readonly Sample[], x: Place, y: Place, base: number): string {
  const [first, last] = [samples[0], samples.at(-1)];
  if (first === undefined || last === undefined) return '';
  return `M${spot(x(first), base)}${samples.map((sample) => `L${spot(x(sample), y(sample))}`).join('')}L${spot(x(last), base)}z`;
}

/** 印 1 つの、横の場所（ピクセル）と種類 */
export interface MarkAt extends Pick<IgnitionMark, 'kind'> {
  readonly x: number;
}
/** 印の真ん中から、名前の端までのすき間 */
const BESIDE = 9;
/** 印の、広がりの半分 */
const HALF = 7;
/**
 * 離れて並ぶ印の、いちばん新しいもの（`marks` の終わり）の名前を書く場所（8.5）。
 * 同じ種類の印の右か左で、ほかの印に重ならず、`right` と `left` の間に入るところのうち、いちばん新しい印に近いほう。無ければ null。
 */
export function besideOf(marks: readonly MarkAt[], width: number, left: number, right: number): { readonly x: number; readonly isAfter: boolean } | null {
  const latest = marks.at(-1);
  if (latest === undefined) return null;
  const places = marks
    .filter(({ kind }) => kind === latest.kind)
    .flatMap(({ x }) => [{ x: x + BESIDE, isAfter: true, from: x + BESIDE, to: x + BESIDE + width }, { x: x - BESIDE, isAfter: false, from: x - BESIDE - width, to: x - BESIDE }])
    .filter(({ from, to }) => from >= left && to <= right && marks.every(({ x }) => x + HALF <= from || x - HALF >= to));
  const farFrom = ({ from, to }: { readonly from: number; readonly to: number }): number => Math.max(from - latest.x, latest.x - to);
  const [nearest] = places.sort((a, b) => farFrom(a) - farFrom(b));
  return nearest === undefined ? null : { x: nearest.x, isAfter: nearest.isAfter };
}
