// 1 気筒の結果が、製品のエンジンとビットまで同じか（TST-05 のもとになる確かめ）
import { readFileSync } from 'node:fs';
import { advance as v1, initialState as start1, parseEngine } from '../../src/engine/index.ts';
import { advance, engineOf, initialState } from './model.mjs';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
for (const id of ['idle-1', 'light-flywheel-1', 'kick-start-1', 'early-spark-1', 'balancer-1']) {
  const json = JSON.parse(readFileSync(new URL(`../../src/samples/${id}.json`, import.meta.url), 'utf8'));
  const { engine } = parseEngine(json);
  const mine = engineOf(json);
  let [a, b] = [start1(engine), initialState(mine)];
  let [sections, differences] = [0, same(a, b) ? 0 : 1];
  for (; sections < 4800; sections += 1) {
    const [x, y] = [v1(engine, a), advance(mine, b)];
    if (x.type !== y.type) differences += 1;
    if (x.type !== 'moved') break;
    const events = y.events.map(({ kind, angle }) => ({ kind, angle }));
    if (!same(x.next, y.next) || !same(x.events, events) || !Object.is(x.balance.mechanical.error, y.balance.mechanical.error)) differences += 1;
    [a, b] = [x.next, y.next];
  }
  console.log(id.padEnd(18), sections, '区間、違い', differences);
}
