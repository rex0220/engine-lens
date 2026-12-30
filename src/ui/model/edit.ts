import { type Fields, isFields, type Path } from '../../engine';
import { checkBuild, type Origin } from '../../share/experiment';
import { type Difference, type Field, pathOf } from '../../share/fields';
import { SAMPLES } from '../../samples';
import { type JsonNode, laidOut, nodeAt, rewritten } from './json-text';

// 「作る」の欄で変えたことを、作りかけの JSON の文字に書く（BLD-02・BLD-03、docs/architecture.md 11.3）。

/** 読めた作りかけ。`root` は、`text` の中の位置 */
export interface Readable {
  readonly text: string;
  readonly json: Fields;
  readonly root: JsonNode;
}

/** 欄の値を書く場所。気筒の値は、全気筒に同時に書く。気筒の ID だけは、`cylinder` のもの。並びには無い */
export function pathsOf(json: Fields, { place, kind }: Field, cylinder: number | null = null): readonly Path[] {
  if (place === 'layout') return [];
  if (!place.startsWith('cylinders.')) return [pathOf(place)];
  if (kind === 'ids') return [pathOf(place, cylinder ?? 0)];
  return Array.isArray(json.cylinders) ? json.cylinders.map((_, i) => pathOf(place, i)) : [];
}
/** 欄に書いてある、JSON の文字。気筒の値は、`cylinder` のもの。無ければ null */
export function writtenAt({ text, root }: Readable, { place }: Field, cylinder = 0): string | null {
  const node = place === 'layout' ? null : nodeAt(root, pathOf(place, cylinder));
  return node === null ? null : text.slice(node.from, node.to);
}
/** 欄の値を書いた文字。`written` は、JSON に書く文字。書く所が無ければ null */
export const withValue = ({ text, json, root }: Readable, field: Field, cylinder: number | null, written: string): string | null =>
  rewritten(text, root, pathsOf(json, field, cylinder).map((path) => ({ path, written })));

/** 気筒で、値が違うか */
export function isUneven({ json }: Readable, { place, kind }: Field): boolean {
  if (kind === 'ids' || !place.startsWith('cylinders.') || !Array.isArray(json.cylinders)) return false;
  const key = place.slice('cylinders.'.length);
  const values = json.cylinders.map((each: unknown) => JSON.stringify(isFields(each) && Object.hasOwn(each, key) ? each[key] : null));
  return values.some((value) => value !== values[0]);
}

const without = (json: Fields, name: string): Fields => Object.fromEntries(Object.entries(json).filter(([key]) => key !== name));
/** 書かなくてもよい項目を、足すときの値。オクタン価は、いちばんノッキングしにくいもの（AD-36）。ベルトは、ずれなし（AD-51）で、弁の揚程は、ベルトのずれの実験と同じ */
const ADDED = { octane: 100, belt: { ...SAMPLES['belt-1'].definition.belt, slip: 0 } } as const;
export type OptionalKey = keyof typeof ADDED;
/** 「計算する」を入れる・切る。項目を足す・消すので、全体を書き直す */
export const withOptional = ({ json }: Readable, name: OptionalKey, isOn: boolean, value: unknown = ADDED[name]): string => laidOut(isOn ? { ...without(json, name), [name]: value } : without(json, name));

/** 欄の「戻す」（UI-08）。書くのは、写した元の数そのもの。写した元に無い項目は、まるごと消す。戻せなければ null */
export function restored(readable: Readable, { field, cylinder, before, canRestore }: Difference, origin: Fields): string | null {
  if (!canRestore) return null;
  const { optional } = field;
  if (optional !== undefined && (before === undefined || readable.json[optional] === undefined)) return withOptional(readable, optional, before !== undefined, origin[optional]);
  return withValue(readable, field, cylinder, JSON.stringify(before));
}

const definitions = new WeakMap<Origin, Fields>();
/** 写した元の定義 */
export function definitionOf(origin: Origin): Fields {
  const known = definitions.get(origin);
  if (known !== undefined) return known;
  const checked = checkBuild(origin.sample, origin.settings);
  if (!checked.ok) throw new Error(`写した元の値が検査を通りません: ${JSON.stringify(checked.diagnostics)}`);
  const definition = checked.definition as unknown as Fields; // 動かせるかどうかは、写したときに調べてある
  definitions.set(origin, definition);
  return definition;
}
