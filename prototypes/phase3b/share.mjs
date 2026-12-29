// 自分のエンジンの定義を URL に入れる書き方の案（SHR-07、設計書 11.7、付録 I.5）。
import { deflateRawSync } from 'node:zlib';
import { LAYOUTS } from '../../src/share/layout.ts';

const base64 = (bytes) => Buffer.from(bytes).toString('base64url');
export const pack = (text) => base64(new TextEncoder().encode(text));

const layoutOf = ({ cylinders }) =>
  Object.keys(LAYOUTS).find((id) => LAYOUTS[id].delays.length === cylinders.length && LAYOUTS[id].delays.every((delay, i) => delay === cylinders[i].delay));
/** 気筒の ID。1 番から順の数なら、書かない */
const idsOf = (cylinders) => (cylinders.every(({ id }, at) => id === String(at + 1)) ? {} : { ids: cylinders.map(({ id }) => pack(id)).join('.') });
function bodyOf(definition) {
  if ('rotor' in definition) {
    const { eccentricity, radius, width, compressionRatio: ratio, mass } = definition.rotor;
    return { layout: 'rotary', eccentricity, radius, width, ratio, mass };
  }
  const [{ bore, stroke, rod, compressionRatio: ratio, reciprocatingMass: mass }] = definition.cylinders;
  return { layout: layoutOf(definition), bore, stroke, rod, ratio, mass, ...idsOf(definition.cylinders) };
}
/** 書く値と、名前。燃料と形で、無いものがある */
export function itemsOf(definition) {
  const { name, crankshaft: c, balancer: b, intake: i, exhaust: e, fuel, start, octane, belt, wallTemperature: wall, supply, hotSpot: spot } = definition;
  return {
    name: pack(name), fuel, inertia: c.inertia, friction: c.friction, drag: c.frictionPerSpeed, weight: b.counterweight, shaft: b.shaft,
    ...bodyOf(definition),
    iopen: i.open, iclose: i.close, iarea: i.area,
    ...(i.throttleArea === undefined ? {} : { ithrottle: i.throttleArea }),
    eopen: e.open, eclose: e.close, earea: e.area,
    ...(octane === undefined ? {} : { octane }),
    ...(belt === undefined ? {} : { slip: belt.slip, lift: belt.lift }),
    ...(wall === undefined ? {} : { wall }),
    ...(supply === undefined ? {} : { supply, spot }),
    ...start,
  };
}
const write = (value) => String(typeof value === 'boolean' ? Number(value) : value);
/** 案 1: いまの `set` と同じ、`名前:値` */
export const named = (definition) => Object.entries(itemsOf(definition)).map(([key, value]) => `${key}:${write(value)}`).join();
/** 案 2: 決まった順に、値だけ */
export const listed = (definition) => Object.values(itemsOf(definition)).map(write).join();
/** 案 3: 空白を省いた JSON を縮める（Watch Lens のやり方） */
export const deflated = (definition) => base64(deflateRawSync(JSON.stringify(definition), { level: 9 }));
