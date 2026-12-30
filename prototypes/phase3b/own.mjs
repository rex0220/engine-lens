// 自分のエンジンの定義を、共有 URL の `own` に書く・読む案（SHR-07、設計書 11.7、付録 I.5）。鍵・順・型・有無を、1 つの表で決める。
import { parseEngine } from '../../src/engine/index.ts';
import { LAYOUTS } from '../../src/share/layout.ts';

const isDiesel = ({ fuel }) => fuel === 'diesel';
const isHydrogen = ({ fuel }) => fuel === 'hydrogen';
const isRotary = (definition) => 'rotor' in definition;
const always = () => true;
/** 鍵、JSON の経路、型、いつ書くか。`cylinders` の下は、全部の気筒で同じ値。この順に書く */
export const ITEMS = [
  ['name', 'name', 'text', always],
  ['fuel', 'fuel', 'word', always],
  ['inertia', 'crankshaft.inertia', 'number', always],
  ['friction', 'crankshaft.friction', 'number', always],
  ['drag', 'crankshaft.frictionPerSpeed', 'number', always],
  ['weight', 'balancer.counterweight', 'number', always],
  ['shaft', 'balancer.shaft', 'number', always],
  ['layout', '', 'layout', always],
  ...[['bore', 'bore'], ['stroke', 'stroke'], ['rod', 'rod'], ['ratio', 'compressionRatio'], ['mass', 'reciprocatingMass']].map(([key, name]) => [key, `cylinders.${name}`, 'number', (d) => !isRotary(d)]),
  ['ids', 'cylinders.id', 'ids', (d) => !isRotary(d) && !hasUsualIds(d)],
  ...[['eccentricity', 'eccentricity'], ['radius', 'radius'], ['width', 'width'], ['ratio', 'compressionRatio'], ['mass', 'mass']].map(([key, name]) => [key, `rotor.${name}`, 'number', isRotary]),
  ['iopen', 'intake.open', 'number', always],
  ['iclose', 'intake.close', 'number', always],
  ['iarea', 'intake.area', 'number', always],
  ['ithrottle', 'intake.throttleArea', 'number', (d) => !isDiesel(d)],
  ['eopen', 'exhaust.open', 'number', always],
  ['eclose', 'exhaust.close', 'number', always],
  ['earea', 'exhaust.area', 'number', always],
  ['octane', 'octane', 'number', (d) => 'octane' in d],
  ['slip', 'belt.slip', 'number', (d) => 'belt' in d],
  ['lift', 'belt.lift', 'number', (d) => 'belt' in d],
  ['wall', 'wallTemperature', 'number', isDiesel],
  ['supply', 'supply', 'word', isHydrogen],
  ['spot', 'hotSpot', 'number', isHydrogen],
  ['from', 'start.from', 'word', always],
  ['rpm', 'start.rpm', 'number', always],
  ['throttle', 'start.throttle', 'number', (d) => !isDiesel(d)],
  ['amount', 'start.amount', 'number', isDiesel],
  ['load', 'start.load', 'number', always],
  ['advance', 'start.advance', 'number', always],
  ['spark', 'start.spark', 'flag', (d) => !isDiesel(d)],
  ['injection', 'start.injection', 'flag', isDiesel],
];
const hasUsualIds = ({ cylinders }) => cylinders.every(({ id }, at) => id === String(at + 1));
const layoutOf = (definition) =>
  isRotary(definition) ? 'rotary' : Object.keys(LAYOUTS).find((id) => LAYOUTS[id].delays.length === definition.cylinders.length && LAYOUTS[id].delays.every((delay, i) => delay === definition.cylinders[i].delay));

// `src/share/` ではブラウザーの API を使わないので、UTF-8 と base64url の変換を自分で書く
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
export function pack(text) {
  const bytes = [...text].flatMap((letter) => {
    const code = letter.codePointAt(0);
    if (code < 0x80) return [code];
    if (code < 0x800) return [0xc0 | (code >> 6), 0x80 | (code & 63)];
    if (code < 0x10000) return [0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63)];
    return [0xf0 | (code >> 18), 0x80 | ((code >> 12) & 63), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63)];
  });
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const [a, b, c] = [bytes[i], bytes[i + 1], bytes[i + 2]];
    out += LETTERS[a >> 2] + LETTERS[((a & 3) << 4) | ((b ?? 0) >> 4)];
    if (b !== undefined) out += LETTERS[((b & 15) << 2) | ((c ?? 0) >> 6)];
    if (c !== undefined) out += LETTERS[c & 63];
  }
  return out;
}
/** 読めなければ null。余ったビットや、UTF-8 として正しくないものは、書き戻すと違う文字になるので、`readOwn` が断る */
export function unpack(text) {
  const values = [...text].map((letter) => LETTERS.indexOf(letter));
  if (values.includes(-1) || values.length % 4 === 1) return null;
  const bytes = [];
  for (let i = 0; i < values.length; i += 4) {
    const [a, b, c, d] = values.slice(i, i + 4);
    bytes.push((a << 2) | (b >> 4));
    if (c !== undefined) bytes.push(((b & 15) << 4) | (c >> 2));
    if (d !== undefined) bytes.push(((c & 3) << 6) | d);
  }
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const lead = bytes[i];
    const size = lead < 0x80 ? 1 : lead >= 0xc2 && lead < 0xe0 ? 2 : lead >= 0xe0 && lead < 0xf0 ? 3 : lead >= 0xf0 && lead < 0xf5 ? 4 : 0;
    if (size === 0 || i + size > bytes.length) return null;
    let code = size === 1 ? lead : lead & (0x7f >> size);
    for (let k = 1; k < size; k += 1) { if ((bytes[i + k] & 0xc0) !== 0x80) return null; code = (code << 6) | (bytes[i + k] & 63); }
    if (code > 0x10ffff || (code >= 0xd800 && code < 0xe000)) return null;
    out += String.fromCodePoint(code); i += size;
  }
  return out;
}

const get = (definition, path) => path.split('.').reduce((each, key) => (Array.isArray(each) ? each[0][key] : each[key]), definition);
/** 検査を通った定義を書く。順は表のとおりで、定義の中の順によらない */
export function writeOwn(definition) {
  const write = {
    number: (path) => String(get(definition, path)), word: (path) => get(definition, path), flag: (path) => (get(definition, path) ? '1' : '0'),
    text: (path) => pack(get(definition, path)), ids: () => definition.cylinders.map(({ id }) => pack(id)).join('.'), layout: () => layoutOf(definition),
  };
  return ITEMS.filter(([, , , isIn]) => isIn(definition)).map(([key, path, kind]) => `${key}:${write[kind](path)}`).join();
}
/** 読む。形を作って検査に通し、書き戻して一字ずつ同じになるものだけを受け付ける。だめなら null */
export function readOwn(text) {
  const values = new Map();
  for (const each of text.split(',')) {
    const at = each.indexOf(':');
    if (at < 1 || values.has(each.slice(0, at))) return null;
    values.set(each.slice(0, at), each.slice(at + 1));
  }
  const layout = values.get('layout');
  const delays = Object.hasOwn(LAYOUTS, layout ?? '') ? LAYOUTS[layout].delays : null;
  if (delays === null && layout !== 'rotary') return null;
  const json = { format: 'engine-lens-engine', version: 1, ...(delays === null ? { rotor: {} } : { cylinders: delays.map((delay, i) => ({ id: String(i + 1), delay })) }) };
  const side = delays === null ? 'rotor' : 'cylinders';
  const put = (path, value) => {
    const keys = path.split('.'); const last = keys.pop();
    const holder = keys.reduce((each, key) => (each[key] ??= {}), json);
    for (const one of Array.isArray(holder) ? holder : [holder]) one[last] = value;
  };
  for (const [key, path, kind] of ITEMS) {
    const value = values.get(key);
    if (value === undefined || kind === 'layout' || ((path.startsWith('cylinders.') || path.startsWith('rotor.')) && !path.startsWith(`${side}.`))) continue;
    if (kind === 'ids') { const ids = value.split('.').map(unpack); if (ids.length !== delays?.length || ids.includes(null)) return null; json.cylinders.forEach((each, i) => { each.id = ids[i]; }); continue; }
    if (kind === 'flag' && value !== '0' && value !== '1') return null;
    const read = kind === 'number' ? Number(value) : kind === 'flag' ? value === '1' : kind === 'text' ? unpack(value) : value;
    if (read === null) return null;
    put(path, read);
  }
  const result = parseEngine(json);
  return result.ok && writeOwn(result.engine.definition) === text ? result.engine : null;
}
