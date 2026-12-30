import { checkDefinition, type FuelName, FUELS } from '../src/engine';
import type { SampleId } from '../src/samples';
import { LAYOUTS, type PistonLayout } from '../src/share/layout';
import { type Json, picker, sample, SAMPLE_IDS } from './helpers';

// 「作る」のテストで使う、定義の JSON（docs/architecture.md 11.9）。

/** 形式と版を付けた、見本の定義。JSON から読んだものと同じ */
export const full = (id: SampleId): Json => ({ format: 'engine-lens-engine', version: 1, ...sample(id) });
export const SOURCES: readonly Json[] = SAMPLE_IDS.map(full);
/** 極端な値の組。検査の範囲の中だが、2 番から後の気筒を、初めの角度まで回せない（2aC-01） */
export const extreme = (): Json => {
  const six = { ...full('six-1'), intake: { open: -60, close: 220, area: 1000, throttleArea: 1000 }, exhaust: { open: 500, close: 780, area: 1000 } };
  six.cylinders.forEach((each: Json) => Object.assign(each, { bore: 70, stroke: 20, rod: 80, compressionRatio: 25 }));
  Object.assign(six.start, { rpm: 100, throttle: 1 });
  return six;
};
/** 形と燃料と、追加の計算の組。動かせるもののすべて */
export const KINDS = ['gasoline', 'octane', 'belt', 'diesel', 'hydrogen', '2-360', '2-180', '4', '6', 'rotary'] as const;
export type Kind = (typeof KINDS)[number];

/** 検査のすぐ済むところを通る、でたらめな定義。どの項目も、範囲の全部から、端の値を多めに選ぶ。数は、JSON に手で書くくらいの桁に丸める */
export function randomDefinition(kind: Kind, random: () => number): Json {
  const pick = picker(random);
  const round = (value: number, digits: number): number => Number(value.toFixed(digits)) + 0; // -0 を 0 にそろえる
  const fuel: FuelName = FUELS.find((each) => each === kind) ?? 'gasoline';
  const isDiesel = fuel === 'diesel';
  const delays: readonly number[] = kind in LAYOUTS ? LAYOUTS[kind as PistonLayout].delays : [0];
  const isSingle = kind !== 'rotary' && delays.length === 1;
  // 通る割合は、低い種類でも 1 割より多い。いつまでも通らなければ、検査がおかしいので、止まらずに失敗させる
  for (let tries = 0; tries < 2000; tries += 1) {
    const shape = kind === 'rotary' ? rotaryShape(pick, round) : pistonShape(delays, pick, round);
    if (isDiesel) delete shape.intake.throttleArea;
    const json: Json = {
      format: 'engine-lens-engine',
      version: 1,
      name: 'でたらめなエンジン',
      crankshaft: { inertia: round(pick(0.001, 10), 4), friction: round(pick(0.1, 100), 3), frictionPerSpeed: round(pick(0.0001, 0.1), 5) },
      balancer: { counterweight: round(pick(0, 1), 2), shaft: isSingle ? round(pick(0, 1), 2) : 0 },
      ...shape,
      fuel,
      ...(kind === 'octane' ? { octane: round(pick(80, 100), 1) } : {}),
      ...(kind === 'belt' ? { belt: { slip: round(pick(-8, 8), 0), lift: round(pick(1, 15), 1) } } : {}),
      ...(isDiesel ? { wallTemperature: round(pick(0, 250), 0) } : {}),
      ...(fuel === 'hydrogen' ? { supply: random() < 0.5 ? 'port' : 'direct', hotSpot: round(pick(200, 900), 0) } : {}),
      start: {
        from: isSingle && random() < 0.4 ? 'kick' : 'running',
        rpm: round(pick(100, 6000), 0),
        [isDiesel ? 'amount' : 'throttle']: round(pick(0, 1), 3),
        load: random() < 0.5 ? 0 : round(pick(0.1, 1000), 2),
        advance: round(pick(-20, 60), 1),
        [isDiesel ? 'injection' : 'spark']: random() < 0.9,
      },
    };
    if (checkDefinition(json).ok) return json;
  }
  throw new Error(`${kind} の定義が、2,000 回作っても検査を通りません`);
}
type Pick = (lo: number, hi: number) => number;
type Round = (value: number, digits: number) => number;
function pistonShape(delays: readonly number[], pick: Pick, round: Round): Json {
  const [bore, stroke] = [round(pick(20, 200), 1), round(pick(20, 200), 1)];
  const cylinder = { bore, stroke, rod: round(stroke * pick(1, 5), 1), compressionRatio: round(pick(4, 25), 1), reciprocatingMass: round(pick(0.001, 5), 4) };
  const piston = (Math.PI * bore ** 2) / 4;
  return {
    cylinders: delays.map((delay, i) => ({ id: String(i + 1), ...cylinder, delay })),
    intake: { open: round(pick(-60, 40), 0), close: round(pick(150, 280), 0), area: round(piston * pick(0.0101, 0.299), 1), throttleArea: round(piston * pick(0.0002, 0.299), 2) },
    exhaust: { open: round(pick(440, 570), 0), close: round(pick(680, 780), 0), area: round(piston * pick(0.0101, 0.299), 1) },
  };
}
function rotaryShape(pick: Pick, round: Round): Json {
  const eccentricity = round(pick(3, 25), 2);
  const [radius, width] = [round(eccentricity * pick(5, 11), 2), round(pick(15, 200), 1)];
  const face = Math.sqrt(3) * radius * width;
  const open = round(pick(640, 800), 0);
  return {
    rotor: { eccentricity, radius, width, compressionRatio: round(pick(4, 20), 2), mass: round(pick(0.01, 5), 3) },
    intake: { open: round(pick(-60, 80), 0), close: round(pick(250, 380), 0), area: round(face * pick(0.0051, 0.149), 1), throttleArea: round(face * pick(0.0001, 0.149), 2) },
    exhaust: { open, close: open + round(pick(365, 450), 0), area: round(face * pick(0.0051, 0.149), 1) },
  };
}

/** "a.b[0].c" の場所の値を書き換えた、新しい JSON。`undefined` なら、項目を消す */
export function put(json: Json, path: readonly (string | number)[], value: unknown): Json {
  if (path.length === 0) return value;
  const next = structuredClone(json);
  const holder = path.slice(0, -1).reduce((each, key) => each[key], next);
  const last = path.at(-1) as string | number;
  if (value === undefined) delete holder[last];
  else holder[last] = value;
  return next;
}
/** 値のある場所のすべて。オブジェクトと配列そのものは `withHolders` のときだけ入る */
export function pathsIn(value: unknown, withHolders = false, path: readonly (string | number)[] = []): readonly (readonly (string | number)[])[] {
  if (typeof value !== 'object' || value === null) return [path];
  const inner = Object.entries(value).flatMap(([key, each]) => pathsIn(each, withHolders, [...path, Array.isArray(value) ? Number(key) : key]));
  return withHolders ? [path, ...inner] : inner;
}
export const at = (json: Json, path: readonly (string | number)[]): unknown => path.reduce((each, key) => each?.[key], json);
