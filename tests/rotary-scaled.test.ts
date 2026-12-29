import { describe, expect, it } from 'vitest';
import { type Engine, initialState, type State } from '../src/engine';
import { snapAngle } from '../src/engine/units';
import { engineOf, type Json, rotary, run } from './helpers';

// 1,080° の計算の確かめ（PHY-18、AD-52、docs/architecture.md 10.9）。
// 部屋の角度を 2/3 に縮め、ピストンと同じ 720° のエンジンとして動かしても、同じ答えになる。長く動かすので、ほかのテストと分ける。

const K = 2 / 3;

/** 出力軸が 2/3 の速さで回るように見る。仕事と時間は変わらないので、トルクは 1/K 倍、慣性は 1/K² 倍になる */
function scaled(engine: Engine): Engine {
  const { definition, chambers, valveStops, fuel } = engine;
  const { start } = definition as Json;
  const { burn } = fuel;
  const squeeze = <T extends { readonly open: number; readonly close: number; readonly crossing: number | null }>(port: T): T =>
    ({ ...port, open: snapAngle(port.open * K), close: snapAngle(port.close * K), crossing: port.crossing === null ? null : port.crossing * K });
  return {
    ...engine,
    period: 720,
    definition: { ...definition, start: { ...start, rpm: start.rpm * K, load: start.load / K, advance: snapAngle(start.advance * K) } } as Engine['definition'],
    inertia: engine.inertia / K ** 2,
    friction: engine.friction / K,
    frictionPerSpeed: engine.frictionPerSpeed / K ** 2,
    // 燃える時間（秒）は、出力軸の、縮める前の速さで決まる
    fuel: { ...fuel, burn: { ...burn, angle: burn.angle * K ** (1 - burn.power), minRpm: burn.minRpm * K } },
    chambers: chambers.map(({ delay, shapeAt, intake, exhaust, ...others }) => ({
      ...others,
      delay: Math.round(delay * K),
      intake: squeeze(intake),
      exhaust: squeeze(exhaust),
      shapeAt: (angle: number) => {
        const shape = shapeAt(angle / K);
        return { ...shape, volumeSlope: shape.volumeSlope / K };
      },
    })) as unknown as Engine['chambers'],
    valveStops: valveStops.map((stop) => ({ ...stop, angle: snapAngle(stop.angle * K), crank: snapAngle(stop.crank * K) })),
  };
}
/** 1 サイクルごとの、3 室のガスと、出力軸の速さと時刻 */
function rowsOf(engine: Engine, scale: number, cycles: number): { readonly rows: number[][]; readonly end: string } {
  let state: State = initialState(engine);
  const rows: number[][] = [];
  for (let cycle = 1; cycle <= cycles; cycle += 1) {
    const { state: next, halt, events } = run(engine, state, (each) => each.cycle >= cycle || each.omega <= 0);
    if (halt !== null || next.omega <= 0) return { rows, end: `${halt ?? events.at(-1)!.kind} ${next.cycle} サイクル ${(next.angle / scale).toFixed(4)}°` };
    state = next;
    rows.push([...state.chambers.flatMap(({ mass, energy, fuel }) => [mass, energy, fuel]), state.omega / scale, state.time]);
  }
  return { rows, end: `${cycles} サイクル` };
}

describe('1,080° の計算と、部屋の角度を 2/3 に縮めた 720° の計算（PHY-18、AD-52）', () => {
  it.each<[string, string, (json: Json) => void]>([
    ['アイドル', '20 サイクル', () => {}],
    ['全開で負荷 3 N·m', '20 サイクル', (json) => Object.assign(json.start, { throttle: 1, load: 3 })],
    ['ごく軽いはずみ車', 'reversed', (json) => (json.crankshaft.inertia = 0.004)],
    ['点火なし', 'reversed', (json) => (json.start.spark = false)],
  ])('%s: 100 万分の 1 以内で合い、同じように終わる（%s）', (_, ending, change) => {
    const engine = engineOf(rotary(change));
    const [usual, small] = [rowsOf(engine, 1, 20), rowsOf(scaled(engine), K, 20)];
    expect(usual.end).toContain(ending);
    expect(small.end).toBe(usual.end);
    expect(small.rows).toHaveLength(usual.rows.length);
    let worst = 0;
    usual.rows.forEach((row, cycle) => row.forEach((value, i) => {
      const other = small.rows[cycle]![i]!;
      // 燃え残った燃料は、0 に近い。その部屋のガスの質量に対して比べる
      const scale = i < 9 && i % 3 === 2 ? row[i - 2]! : Math.abs(value);
      worst = Math.max(worst, Math.abs(other - value) / scale);
    }));
    expect(worst).toBeLessThan(1e-6);
  }, 120_000);
});
