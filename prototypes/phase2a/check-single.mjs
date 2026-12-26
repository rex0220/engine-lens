// 1 気筒の結果が、製品のエンジンとビットまで同じか（TST-05 のもとになる確かめ）。使い方: node --import ./hooks.mjs check-single.mjs
// 状態・できごと・収支のすべての項を、数ごとに Object.is で比べる。JSON の文字で比べると、-0 と 0 の違いを見逃す（2aA-03）
import { readFileSync } from 'node:fs';
import { advance as v1, initialState as start1, parseEngine, withControls } from '../../src/engine/index.ts';
import { SAMPLES } from '../../src/samples/index.ts';
import { buildEngine, settingsOf } from '../../src/share/experiment.ts';
import { decodeShare } from '../../src/share/index.ts';
import { advance, engineOf, initialState } from './model.mjs';

const same = (a, b) =>
  Object.is(a, b) || (typeof a === 'object' && typeof b === 'object' && a !== null && b !== null &&
    Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((key) => same(a[key], b[key])));
const seen = { sections: 0, differences: 0, reversed: 0, stopped: 0, backward: 0, controlled: 0 };
/** 両方を 1 区間進めて比べ、次の状態を返す。進めなければ null */
function step(engine, mine, a, b) {
  const [x, y] = [v1(engine, a), advance(mine, b)];
  if (x.type !== 'moved' || y.type !== 'moved') {
    if (x.type !== y.type || x.reason !== y.reason) seen.differences += 1;
    return null;
  }
  const { balance: { mechanical, resistanceWork, chambers: [{ gasWork, burnHeat, wallHeat, enthalpy, error, scale }] } } = y;
  const balance = { gasWork, resistanceWork, burnHeat, wallHeat, enthalpy, mechanical, chamber: { error, scale } };
  const events = y.events.map(({ kind, angle }) => ({ kind, angle }));
  seen.sections += 1;
  if (!same(x.next, y.next) || !same(x.events, events) || !same(x.balance, balance)) seen.differences += 1;
  for (const { kind } of events) if (kind in seen) seen[kind] += 1;
  if (x.next.omega < 0) seen.backward += 1;
  return [x.next, y.next];
}
const report = (name) => {
  console.log(name.padEnd(22), Object.entries({ 区間: 'sections', 違い: 'differences', 逆転: 'reversed', 停止: 'stopped', 逆向きの区間: 'backward', 途中の操作: 'controlled' }).map(([label, key]) => `${label} ${seen[key]}`).join('、'));
  Object.keys(seen).forEach((key) => { seen[key] = 0; });
};

// 1. 公開済みの 5 つの実験を、初めから
for (const [id, json] of Object.entries(SAMPLES)) {
  const { engine } = parseEngine(json);
  const mine = engineOf(json);
  let both = [start1(engine), initialState(mine)];
  if (!same(...both)) seen.differences += 1;
  for (let i = 0; i < 4800 && both !== null; i += 1) both = step(engine, mine, ...both);
  report(id);
}
// 2. 公開済みの URL。直前の記録からの計算し直しと、いまの状態からの続き
for (const line of readFileSync(new URL('../../tests/urls/arm64.txt', import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('v='))) {
  const { engine, opening: { state, before } } = decodeShare(line.split('\t')[0]).shared;
  const mine = engineOf(engine.definition);
  if (before !== undefined) step(engine, mine, before, before);
  let both = [state, state];
  for (let i = 0; i < 12 && both !== null; i += 1) both = step(engine, mine, ...both);
}
report('公開済みの URL');
// 3. 組み替えの値と、途中の操作。値は決まった並びのでたらめで、4 回に 1 回は範囲の端
let seed = 20261226;
const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const between = (min, max) => { const way = random(); return way < 0.125 ? min : way < 0.25 ? max : min + (max - min) * random(); };
const controls = () => ({ throttle: between(0, 1), load: random() < 0.6 ? 0 : between(0, 25), advance: between(-20, 60), spark: random() < 0.85 });
for (let n = 0; n < 480; n += 1) {
  const settings = { ...settingsOf(parseEngine(SAMPLES['idle-1']).engine.definition), inertia: 0.004 * 100 ** random(), ratio: between(4, 25), mass: between(0.01, 2), weight: between(0, 1), from: random() < 0.3 ? 'kick' : 'running', rpm: between(200, 6000), ...controls() };
  const built = buildEngine('idle-1', settings);
  if (!built.ok) throw new Error(JSON.stringify(built));
  const mine = engineOf(built.engine.definition);
  let both = [start1(built.engine), initialState(mine)];
  if (!same(...both)) seen.differences += 1;
  for (let i = 1; i <= 200 && both !== null; i += 1) {
    if (i % 23 === 0 || both[0].omega === 0) { const changes = controls(); both = both.map((state) => withControls(state, changes)); seen.controlled += 1; }
    both = step(built.engine, mine, ...both);
  }
}
report('組み替えと途中の操作');
