import { type EngineDefinition, type Fields, FORMAT, isFields, VERSION } from '../engine';
import { type Field, fieldsIn, pathOf, valueOf } from './fields';
import { isLayoutId, layoutOf, LAYOUTS, ROTARY } from './layout';

// 自分のエンジンの定義を、共有 URL の `own` に書く・読む（SHR-07、AD-60、docs/architecture.md 11.7）。
// `名前:値` を `,` でつなぐ。名前と順は、欄の表（fields.ts）で決まる。公開した後は変えない（SHR-01）。

/** `src/share/` ではブラウザーの API を使わないので、UTF-8 と base64url の変換を自分で書く */
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** 文字を、UTF-8 の base64url にする。`=` で埋めない。片方だけのサロゲートは、検査で断ってあるものとする */
export function pack(text: string): string {
  const bytes = [...text].flatMap((letter) => {
    const code = letter.codePointAt(0) as number;
    const rest = (shift: number): number => 0x80 | ((code >> shift) & 63);
    if (code < 0x80) return [code];
    if (code < 0x800) return [0xc0 | (code >> 6), rest(0)];
    if (code < 0x10000) return [0xe0 | (code >> 12), rest(6), rest(0)];
    return [0xf0 | (code >> 18), rest(12), rest(6), rest(0)];
  });
  let packed = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const [a = 0, b, c] = bytes.slice(i, i + 3);
    const bits = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    const count = b === undefined ? 2 : c === undefined ? 3 : 4;
    for (let k = 0; k < count; k += 1) packed += LETTERS.charAt((bits >> (18 - 6 * k)) & 63);
  }
  return packed;
}
/** `pack()` の逆。読めなければ null。余ったビットや、長すぎる UTF-8 は、書き戻すと違う文字になるので、読む側が断る */
export function unpack(packed: string): string | null {
  const values = [...packed].map((letter) => LETTERS.indexOf(letter));
  if (values.includes(-1) || values.length % 4 === 1) return null;
  const bytes: number[] = [];
  for (let i = 0; i < values.length; i += 4) {
    const [a = 0, b = 0, c, d] = values.slice(i, i + 4);
    const bits = (a << 18) | (b << 12) | ((c ?? 0) << 6) | (d ?? 0);
    bytes.push(bits >> 16, ...(c === undefined ? [] : [(bits >> 8) & 255]), ...(d === undefined ? [] : [bits & 255]));
  }
  let text = '';
  for (let i = 0; i < bytes.length; ) {
    const lead = bytes[i] as number;
    const size = lead < 0x80 ? 1 : lead < 0xc0 ? 0 : lead < 0xe0 ? 2 : lead < 0xf0 ? 3 : lead < 0xf8 ? 4 : 0;
    const rest = bytes.slice(i + 1, i + size);
    if (size === 0 || rest.length !== size - 1 || rest.some((byte) => byte >> 6 !== 2)) return null;
    const code = rest.reduce((sum, byte) => (sum << 6) | (byte & 63), size === 1 ? lead : lead & (0x7f >> size));
    if (code > 0x10ffff || (code >= 0xd800 && code < 0xe000)) return null;
    text += String.fromCodePoint(code);
    i += size;
  }
  return text;
}

/** 気筒の ID。1 番から順の数なら、書かない */
const idsOf = ({ cylinders }: Fields): readonly string[] => (Array.isArray(cylinders) ? cylinders.map((each: Fields) => String(each.id)) : []);
const isUsual = (ids: readonly string[]): boolean => ids.every((id, i) => id === String(i + 1));
/** その定義で書く項目。表の順 */
const itemsOf = (json: Fields): readonly Field[] => fieldsIn(json).filter(({ kind }) => kind !== 'ids' || !isUsual(idsOf(json)));

function writeItem(json: Fields, field: Field): string {
  if (field.kind === 'ids') return idsOf(json).map(pack).join('.');
  const value = valueOf(json, field);
  if (field.kind === 'text') return pack(String(value));
  return String(field.kind === 'switch' ? Number(value) : value);
}
const writeItems = (json: Fields): string => itemsOf(json).map((field) => `${field.own}:${writeItem(json, field)}`).join();
/** 検査を通った定義を書く。順は表のとおりで、定義の中の順によらない。同じ定義からは、いつも同じ文字ができる */
export const writeOwn = (definition: EngineDefinition): string => writeItems(definition as unknown as Fields);

/** 項目の値 1 つ。書き方が違えば `undefined`。範囲は調べない */
function readItem({ kind, choices }: Field, written: string): unknown {
  if (kind === 'text') return unpack(written) ?? undefined;
  if (kind === 'choice') return choices?.find((each) => each === written);
  if (kind === 'switch') return written === '1' ? true : written === '0' ? false : undefined;
  const value = Number(written);
  return Number.isFinite(value) ? value : undefined;
}
/**
 * `writeOwn()` の書いたものを、定義の JSON にする。値の範囲と、組み合わせは調べないので、`checkDefinition()` に通す。
 * 書き戻して一字ずつ同じになるものだけを読み、ほかは null。項目の順、足りない・余分・重なった項目、数や文字の別の書き方を、これで断る。
 */
export function readOwn(text: string): Fields | null {
  const values = new Map(text.split(',').map((item): readonly [string, string] => {
    const at = Math.max(item.indexOf(':'), 0);
    return [item.slice(0, at), item.slice(at + 1)];
  }));
  const layout = values.get('layout') ?? '';
  if (!isLayoutId(layout)) return null;
  const delays = layout === ROTARY ? [] : LAYOUTS[layout].delays;
  const ids = values.get('ids')?.split('.').map(unpack);
  if (ids !== undefined && (ids.length !== delays.length || ids.includes(null))) return null;

  const json: Record<string, unknown> = { format: FORMAT, version: VERSION };
  const cylinders = delays.map((delay, i): Record<string, unknown> => ({ id: ids?.[i] ?? String(i + 1), delay }));
  if (layout !== ROTARY) json.cylinders = cylinders;
  // 欄があるかどうかは、形と燃料で決まる。形と燃料と、書かなくてもよい項目を、先に置く
  const form: Fields = { ...json, ...(layout === ROTARY ? { rotor: {} } : {}), fuel: values.get('fuel'), ...(values.has('octane') ? { octane: 0 } : {}), ...(values.has('slip') ? { belt: {} } : {}) };
  for (const field of fieldsIn(form)) {
    const { place, own, kind } = field;
    if (place === 'layout' || kind === 'ids') continue;
    const written = values.get(own);
    const value = written === undefined ? undefined : readItem(field, written);
    if (value === undefined) return null;
    const [section, key, last] = pathOf(place) as [string, string | number | undefined, string | undefined];
    if (last !== undefined) for (const each of cylinders) each[last] = value;
    else if (key === undefined) json[section] = value;
    else json[section] = { ...(isFields(json[section]) ? json[section] : {}), [key]: value };
  }
  return layoutOf(json) === layout && writeItems(json) === text ? json : null;
}
