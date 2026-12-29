// でたらめな定義（設計書 11.9、付録 I.1）。どの項目も、parse.ts の範囲の全部から選ぶ。端の値を多めにする。
import { parseEngine } from '../../src/engine/index.ts';
import { SAMPLES } from '../../src/samples/index.ts';

export const KINDS = ['gasoline', 'octane', 'belt', 'diesel', 'hydrogen', 'twin-360', 'twin-180', 'four', 'six', 'rotary'];
const DELAYS = { 'twin-360': [0, 360], 'twin-180': [0, 180], four: [0, 540, 180, 360], six: [0, 480, 240, 600, 120, 360] };

export function randomOf(first) {
  // `seed * 1103515245` の作り方は、2^53 を超えて、1 万回ほどで同じ並びに戻る。`Math.imul` で 32 ビットのまま計算する（mulberry32）
  let seed = Math.imul(first, 2654435761) >>> 0;
  const random = () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const isEnd = () => random() < 0.15;
  const pick = (a, b) => (isEnd() ? (random() < 0.5 ? a : b) : a + (b - a) * random());
  const log = (a, b) => (isEnd() ? (random() < 0.5 ? a : b) : a * (b / a) ** random());
  const round = (value, digits) => Number(value.toFixed(digits));
  return { random, pick, log, round };
}

/** 検査を通るまで作り直す。断られたものの数も返す */
export function definitionOf(kind, { random, pick, log, round }) {
  for (let refused = 0; ; refused += 1) {
    const isDiesel = kind === 'diesel';
    const common = {
      format: 'engine-lens-engine', version: 1, name: 'でたらめなエンジン',
      crankshaft: { inertia: round(log(0.001, 10), 4), friction: round(log(0.1, 100), 3), frictionPerSpeed: round(log(0.0001, 0.1), 5) },
      balancer: { counterweight: round(pick(0, 1), 2), shaft: kind in DELAYS || kind === 'rotary' ? 0 : round(pick(0, 1), 2) },
    };
    const start = {
      from: kind in DELAYS || kind === 'rotary' || random() < 0.6 ? 'running' : 'kick', rpm: round(log(100, 6000), 0),
      ...(isDiesel ? { amount: round(pick(0, 1), 3) } : { throttle: round(pick(0, 1), 3) }), load: random() < 0.5 ? 0 : round(log(0.1, 1000), 2), advance: round(pick(-20, 60), 1),
      ...(isDiesel ? { injection: random() < 0.9 } : { spark: random() < 0.9 }),
    };
    let body;
    if (kind === 'rotary') {
      const eccentricity = round(log(3, 25), 2); const radius = round(eccentricity * pick(5, 11), 2); const width = round(log(15, 200), 1);
      const face = Math.sqrt(3) * radius * width; const open = round(pick(640, 800), 0);
      body = {
        rotor: { eccentricity, radius, width, compressionRatio: round(pick(4, 20), 2), mass: round(log(0.01, 5), 3) },
        intake: { open: round(pick(-60, 80), 0), close: round(pick(250, 380), 0), area: round(face * log(0.0051, 0.149), 1), throttleArea: round(face * log(0.0001, 0.149), 2) },
        exhaust: { open, close: open + round(pick(365, 450), 0), area: round(face * log(0.0051, 0.149), 1) },
      };
    } else {
      const bore = round(log(20, 200), 1); const stroke = round(log(20, 200), 1); const piston = (Math.PI * bore ** 2) / 4;
      const one = { bore, stroke, rod: round(stroke * pick(1, 5), 1), compressionRatio: round(pick(4, 25), 1), reciprocatingMass: round(log(0.001, 5), 4) };
      body = {
        cylinders: (DELAYS[kind] ?? [0]).map((delay, i) => ({ id: String(i + 1), ...one, delay })),
        intake: { open: round(pick(-60, 40), 0), close: round(pick(150, 280), 0), area: round(piston * log(0.0101, 0.299), 1), ...(isDiesel ? {} : { throttleArea: round(piston * log(0.0002, 0.299), 2) }) },
        exhaust: { open: round(pick(440, 570), 0), close: round(pick(680, 780), 0), area: round(piston * log(0.0101, 0.299), 1) },
      };
    }
    const fuel = isDiesel ? 'diesel' : kind === 'hydrogen' ? 'hydrogen' : 'gasoline';
    const own = isDiesel ? { wallTemperature: round(pick(0, 250), 0) } : kind === 'hydrogen' ? { supply: random() < 0.5 ? 'port' : 'direct', hotSpot: round(pick(200, 900), 0) } : kind === 'octane' ? { octane: round(pick(80, 100), 0) } : kind === 'belt' ? { belt: { slip: Math.round(pick(-8, 8)), lift: round(pick(1, 15), 1) } } : {};
    const json = { ...common, ...body, fuel, ...own, start };
    const result = parseEngine(json);
    if (result.ok) return { json, engine: result.engine, refused };
    if (refused > 500) throw new Error(`${kind}: ${JSON.stringify(result.diagnostics)}`);
  }
}
export const sampleJson = (id) => structuredClone(SAMPLES[id].definition);
