// 欄の横に書く、ほかの値で決まる範囲の案（設計書 11.3、付録 I.7。製品では `limits.ts`）。
// 書いた数は必ず検査を通り、いちばん下の桁を 1 つ外へずらすと断られる（3bA-04・3bR-03）。通る範囲が無いか決まらなければ、数の代わりに、先に直す欄を返す（3bR-04）。
import { parseEngine } from '../../src/engine/index.ts';
import { MM2, rotarySizeOf } from '../../src/engine/definition/compile.ts';
import { compressionLimits, mouthAreaOf, wallFaceOf } from '../../src/engine/rotary.ts';

export const down = (value, digits) => Math.floor(value * 10 ** digits) / 10 ** digits;
export const up = (value, digits) => Math.ceil(value * 10 ** digits) / 10 ** digits;
export const step = (value, way, digits) => Number((value + way * 10 ** -digits).toFixed(digits));
const put = (json, [group, key], value) => { const next = structuredClone(json); if (group === 'cylinders') for (const each of next.cylinders) each[key] = value; else next[group][key] = value; return next; };
/** その値にしたときに、その項目が断られるか。ほかの項目の誤りは見ない。名前を空にして、わざと誤りを 1 つ入れ、時間のかかる初めの状態は作らない */
export const refuses = (json, path, value) => { const result = parseEngine({ ...put(json, path, value), name: '' }); return !result.ok && result.diagnostics.some(({ where }) => where.replace(/\[\d\]/, '') === path.join('.')); };
/** 画面に書く端の数。`way` は内側の向き（下限なら 1、上限なら -1）。式の端を内側に丸めた数から始め、断られたら内へ、一つ外も通るなら外へ、1 つずらす */
export function edgeOf(json, path, value, digits, way) {
  if (refuses(json, path, value)) return step(value, way, digits);
  const wider = step(value, -way, digits); return refuses(json, path, wider) ? value : wider;
}

/** 式の端。`first` は、先に直す欄 */
export function rawLimitsOf(json) {
  if ('rotor' in json) {
    const { eccentricity: e, radius, width } = json.rotor; const { open, close } = json.exhaust; const size = rotarySizeOf({ eccentricity: e, radius, width });
    const [ratio, face, isTimed] = [compressionLimits(size), wallFaceOf(size) / MM2, close - open >= 365 && close - open <= 450];
    return [
      { path: ['rotor', 'radius'], least: Math.max(5 * e, 20), most: Math.min(11 * e, 250), digits: 1 },
      { path: ['rotor', 'compressionRatio'], least: Math.max(ratio.flat, 4), most: Math.min(ratio.touching, 25), digits: 2 },
      { path: ['intake', 'area'], least: face * 0.005, most: face * 0.15, digits: 1 },
      { path: ['intake', 'throttleArea'], least: face * 0.00005, most: face * 0.15, digits: 1 },
      // 時期が誤っていれば、口の広さが決まらないので、上限を書かない
      { path: ['exhaust', 'area'], least: face * 0.005, most: isTimed ? Math.min(mouthAreaOf(size, open, close) / MM2, face * 0.15) : null, digits: 1, first: ['exhaust', 'close'] },
      { path: ['exhaust', 'close'], least: open + 365, most: open + 450, digits: 1 },
    ];
  }
  const { bore, stroke } = json.cylinders[0]; const piston = (Math.PI * bore ** 2) / 4; const isSame = (key) => json.cylinders.every((each) => each[key] === json.cylinders[0][key]);
  const area = { digits: 1, ...(isSame('bore') ? {} : { first: ['cylinders', 'bore'], least: null, most: null }) };
  return [
    { path: ['cylinders', 'rod'], least: stroke, most: 5 * stroke, digits: 1, ...(isSame('stroke') ? {} : { first: ['cylinders', 'stroke'], least: null, most: null }) },
    { path: ['intake', 'area'], least: piston * 0.01, most: piston * 0.3, ...area },
    { path: ['exhaust', 'area'], least: piston * 0.01, most: piston * 0.3, ...area },
    ...(json.fuel === 'diesel' ? [] : [{ path: ['intake', 'throttleArea'], least: piston * 0.0001, most: piston * 0.3, ...area }]),
  ];
}
/** 画面に出すもの。`{ path, least, most }` か、`{ path, first }`（「先に〜を直してください」） */
export const limitsOf = (json) => rawLimitsOf(json).map(({ path, least, most, digits, first }) => {
  if ((least === null && most === null) || (least !== null && most !== null && up(least, digits) > down(most, digits))) return { path, digits, first };
  return { path, digits, least: least === null ? null : edgeOf(json, path, up(least, digits), digits, 1), most: most === null ? null : edgeOf(json, path, down(most, digits), digits, -1), ...(most === null ? { first } : {}) };
});
