// 入れ方の違い（PHY-14）。同じ形のエンジンを、ガソリン・吸気管への噴射・直噴で動かし、空気の量と 1 回の熱と仕事を比べる。
import { readFileSync } from 'node:fs';
import { airOf, constantOf, engineOf, run } from './model.mjs';
const json = JSON.parse(readFileSync(new URL('../../src/samples/idle-1.json', import.meta.url), 'utf8'));
for (const throttle of [1, 0.124]) for (const rpm of [1000, 3000]) {
  const base = {};
  for (const options of [{ supply: 'gasoline' }, { supply: 'port' }, { supply: 'port', burned: false }, { supply: 'direct' }, { supply: 'direct', burned: false }]) {
    const engine = engineOf(json, { ...options, hold: true });
    const { rows, worst } = run(engine, { rpm, throttle, advance: 10 }, 12);
    const last = rows.at(-1);
    const spark = last.events.find(({ kind }) => kind === 'spark');
    const air = options.supply === 'gasoline' ? spark.mass - spark.fuel - spark.burned : airOf(engine, spark);
    base.air ??= air; base.heat ??= last.heat; base.work ??= last.work;
    console.log(`${throttle} ${rpm} ${options.supply}${options.burned === false ? '(燃えた後=空気)' : ''}`.padEnd(40), 'air', (air * 1e6).toFixed(1), (air / base.air).toFixed(3), 'heat J', last.heat.toFixed(1), (last.heat / base.heat).toFixed(3), 'work J', last.work.toFixed(1), (last.work / base.work).toFixed(3),
      'peak bar', (last.peak / 1e5).toFixed(1), 'Tmax', last.hottest.toFixed(0), 'wall J', last.wall.toFixed(0), 'R', constantOf(engine, spark).toFixed(0), 'inj', (((last.events.find(({ kind }) => kind === 'injection') ?? { injected: 0 }).injected) * 1e6).toFixed(2), 'worst', worst.toExponential(1));
  }
}
