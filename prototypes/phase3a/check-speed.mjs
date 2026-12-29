// ポートの開き方ごとの時間。使い方: CYCLE=1080 node --import ./hooks.mjs check-speed.mjs
import { advance, firstState, peripheral, rotary, rpmOf } from './model.mjs';
/** 頂点が通る間を、直線でなく sin² でつなぐもの */
const soft = (since, whole) => Math.sin((Math.PI / 2) * peripheral(since, whole)) ** 2;
for (const [name, opening] of [['sin²', {}], ['排気だけ図形どおり', { exhaust: peripheral }], ['排気だけ、角を丸める', { exhaust: soft }]]) for (const [what, start] of [['アイドル', {}], ['全開・負荷 5', { throttle: 1, load: 5 }]]) {
  const engine = rotary({ opening, start }); let state = firstState(engine); for (let i = 0; i < 360; i += 1) state = advance(engine, state).next;
  let least = Infinity; let points = 0; for (let round = 0; round < 3; round += 1) { let s = state; points = 0; const from = performance.now(); for (let i = 0; i < 144; i += 1) s = advance(engine, s, undefined, () => { points += 1; }).next; least = Math.min(least, performance.now() - from); }
  console.log(`${name}・${what}: 1 区間 ${(least / 144).toFixed(2)} ms、組 ${(points / 144).toFixed(0)}、100 サイクル ${((least * 50) / 1000).toFixed(1)} 秒（${rpmOf(engine, state).toFixed(0)} rpm）`);
}
