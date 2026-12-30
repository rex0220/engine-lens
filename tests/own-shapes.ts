import type { Engine } from '../src/engine';
import { LAYOUTS, type PistonLayout } from '../src/share/layout';
import { belted, changed, engineOf, type Json, rotary } from './helpers';

// 「作る」で組める、寸法の端のエンジン（AD-63、docs/architecture.md 11.5、付録 I.2）。長さは mm。

/** 内径・行程・コンロッド ÷ 行程・圧縮比。どれも、検査を通る端か、図が崩れやすい組 */
export const SHAPES: readonly (readonly [bore: number, stroke: number, rod: number, ratio: number])[] = [
  [20, 20, 1, 4],
  [20, 20, 5, 25],
  [20, 200, 1, 4],
  [20, 200, 5, 4],
  [20, 200, 5, 25],
  [20, 65, 1.8, 10],
  [20, 65, 5, 10],
  [200, 20, 1, 4],
  [200, 20, 1, 25],
  [200, 20, 5, 25],
  [200, 200, 1, 4],
  [200, 200, 1.8, 10],
  [200, 200, 5, 25],
  [70, 20, 1.8, 25],
  [70, 130, 1.2, 10],
];
export const nameOf = ([bore, stroke, rod, ratio]: (typeof SHAPES)[number]): string => `${bore}×${stroke}×${stroke * rod} mm・圧縮比 ${ratio}`;

const resize = (json: Json, [bore, stroke, rod, ratio]: (typeof SHAPES)[number]): void => {
  // 弁の面積は、ピストンの面積に合わせる。吸気と排気を足して、内径の 3 割の面積まで
  const area = (each: number): number => (each * bore ** 2) / 70 ** 2;
  Object.assign(json.cylinders[0], { bore, stroke, rod: stroke * rod, compressionRatio: ratio });
  for (const valve of [json.intake, json.exhaust]) valve.area = area(valve.area);
  if (json.intake.throttleArea !== undefined) json.intake.throttleArea = area(json.intake.throttleArea);
};
/** 標準のアイドルの寸法を替えたもの。`layout` の気筒は、どれも同じ寸法 */
export const shaped = (shape: (typeof SHAPES)[number], layout: PistonLayout = '1', change: (json: Json) => void = () => {}): Engine =>
  engineOf(
    changed('idle-1', (json) => {
      resize(json, shape);
      const [cylinder] = json.cylinders;
      json.cylinders = LAYOUTS[layout].delays.map((delay, i) => ({ ...cylinder, id: String(i + 1), delay }));
      change(json);
    }),
  );
/** ベルトのずれの実験の寸法を替えたもの。弁とピストンの拡大図が出る */
export const beltShaped = (shape: (typeof SHAPES)[number], lift: number, change: (json: Json) => void = () => {}): Engine =>
  engineOf(
    belted(0, (json) => {
      resize(json, shape);
      json.belt.lift = lift;
      change(json);
    }),
  );
/** 頂点までの長さと偏心量（mm）を替えたロータリー */
export const rotorShaped = (radius: number, eccentricity: number): Engine =>
  engineOf(
    rotary((json) => {
      Object.assign(json.rotor, { radius, eccentricity, width: Math.max(15, radius * 0.77), compressionRatio: 7 });
      for (const port of [json.intake, json.exhaust]) port.area = (port.area * radius ** 2) / 60.2 ** 2;
      json.intake.throttleArea *= radius ** 2 / 60.2 ** 2;
    }),
  );
/** 1 サイクルを 15° おきに */
export const cycleOf = ({ period }: Engine): readonly number[] => Array.from({ length: period / 15 }, (_, i) => i * 15);
