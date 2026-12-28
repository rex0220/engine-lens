// ベルトのずれの試作（設計書 9 章）。製品のエンジンに、弁の時期のずれと、弁とピストンのすき間を足して測る。
import { readFileSync } from 'node:fs';
import { parseEngine } from '../../src/engine/definition/parse.ts';
import { initialState } from '../../src/engine/start.ts';
import { advance } from '../../src/engine/section.ts';
import { foldAngle } from '../../src/engine/units.ts';
import { pressureOf, valveAreaAt } from '../../src/engine/gas.ts';

/** 1 コマ（度） */
export const TOOTH = 15;
export const RPM = Math.PI / 30;
const json = (name) => JSON.parse(readFileSync(new URL(`../../src/samples/${name}.json`, import.meta.url), 'utf8'));

/** 弁の時期を `slip` コマ遅らせた（負なら早めた）エンジン */
export function make({ base = 'idle-1', slip = 0, ratio, inertia, start = {}, friction = 1, heat = 1, intake = {}, exhaust = {} } = {}) {
  const definition = json(base);
  if (ratio !== undefined) definition.cylinders[0].compressionRatio = ratio;
  if (inertia !== undefined) definition.crankshaft.inertia = inertia;
  definition.crankshaft.friction *= friction;
  definition.crankshaft.frictionPerSpeed *= friction;
  Object.assign(definition.start, start);
  Object.assign(definition.intake, intake);
  Object.assign(definition.exhaust, exhaust);
  const parsed = parseEngine(definition);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
  return shifted(parsed.engine, slip, heat);
}
export function shifted(engine, slip, heat = 1) {
  const by = slip * TOOTH;
  const move = (valve) => ({ ...valve, open: valve.open + by, close: valve.close + by });
  const turn = (angle) => foldAngle(angle + by);
  return {
    ...engine,
    fuel: { ...engine.fuel, heat: engine.fuel.heat * heat },
    chambers: engine.chambers.map((chamber) => ({ ...chamber, intake: move(chamber.intake), exhaust: move(chamber.exhaust) })),
    valveStops: engine.valveStops.map((stop) => ({ ...stop, angle: turn(stop.angle), crank: turn(stop.crank) })),
  };
}

/** 閉じた弁の下の面と、ピストンの上の面のすき間から、弁の揚程を引いたもの（mm） */
export function clearanceOf(engine, lift = 9, relief = 0) {
  const { stroke, compressionRatio } = engine.definition.cylinders[0];
  const gap = stroke / (compressionRatio - 1) + relief;
  const { intake, exhaust } = engine.chambers[0];
  const of = (valve) => (angle) => gap + engine.reciprocating.pistonAt(angle).travel * 1000 - (lift * valveAreaAt(valve, angle)) / valve.area;
  return { intake: of(intake), exhaust: of(exhaust) };
}
/** 1 サイクルの中で、いちばん狭いところ */
export function tightest(clearance) {
  let best = { angle: 0, gap: Infinity };
  for (let i = 0; i < 72_000; i += 1) {
    const gap = clearance(i / 100);
    if (gap < best.gap) best = { angle: i / 100, gap };
  }
  return best;
}

/** `cycles` サイクル進める。1 サイクルごとの、仕事・平均の回転数・吸気弁が閉じたときの質量・最高圧力 */
export function run(engine, cycles) {
  let state = initialState(engine);
  const rows = [];
  const begun = state.time;
  let row = { work: 0, time: 0, peak: 0, trapped: null, turned: 0 };
  let halt = null;
  while (rows.length < cycles) {
    const before = state;
    const result = advance(engine, state, undefined, ({ state: s }) => {
      const p = pressureOf(engine.gas, s.chambers[0].energy, engine.chambers[0].shapeAt(s.angle).volume);
      if (p > row.peak) row.peak = p;
      if (Math.abs(s.angle - foldAngle(engine.chambers[0].intake.close)) < 1e-9) row.trapped = s.chambers[0].mass;
    });
    if (result.type !== 'moved') { halt = result.type; break; }
    state = result.next;
    row.work += result.balance.gasWork;
    row.time += state.time - before.time;
    row.turned += Math.abs((state.cycle - before.cycle) * 720 + state.angle - before.angle);
    if (state.omega === 0) { halt = result.events.at(-1).kind + ' ' + state.angle.toFixed(1); break; }
    if (state.angle === engine.definition.start.from === 'kick' ? 180 : state.angle === 0) {
      rows.push({ ...row, rpm: row.turned / 6 / row.time });
      row = { work: 0, time: 0, peak: 0, trapped: null, turned: 0 };
    }
  }
  return { rows, halt, state, time: state.time - begun };
}

// ── 衝突（9.3）。すき間はクランクの角度だけで決まるので、当たる範囲は、組み立てるときに 1 度だけ求める ──

/** すき間（mm）がこれ以下なら、触れているとみなす。原子の大きさの 100 分の 1 ほど。ちょうど 0 を境目にすると、1 点だけで触れるものが、丸め誤差で当たったり当たらなかったりする（2dR-01） */
export const TOUCH = 1e-9;
const valueOf = (clearance, angle) => clearance(foldAngle(angle));
/** 二分法で、`f` が `TOUCH` になる角度。`clear` の側は当たっていない */
function edge(f, clear, touching) {
  let [a, b] = [clear, touching];
  for (let i = 0; i < 200; i += 1) {
    const middle = a + (b - a) / 2;
    if (middle === a || middle === b) break;
    if (f(middle) > TOUCH) a = middle;
    else b = middle;
  }
  return a;
}
/** 1° ごとに見て、まわりより低い所を黄金分割で詰める */
export function minimaOf(clearance, spacing = 1) {
  const found = [];
  const f = (angle) => valueOf(clearance, angle);
  for (let angle = 0; angle < 720; angle += spacing) {
    if (!(f(angle) <= f(angle - spacing) && f(angle) < f(angle + spacing))) continue;
    let [low, high] = [angle - spacing, angle + spacing];
    for (let i = 0; i < 80; i += 1) {
      const third = (high - low) / 3;
      if (f(low + third) <= f(high - third)) high -= third;
      else low += third;
    }
    const at = (low + high) / 2;
    found.push({ angle: foldAngle(at), gap: f(at) });
  }
  return found;
}
/** 弁ごとの、当たる範囲。`from` は正転で、`to` は逆転で当たる角度。格子にそろえる前の値 */
export function zonesOf(engine, lift = 9) {
  const clearances = clearanceOf(engine, lift);
  return ['exhaust', 'intake'].flatMap((valve) => minimaOf(clearances[valve]).filter(({ gap }) => gap <= TOUCH).map(({ angle, gap }) => {
    const f = (a) => valueOf(clearances[valve], a);
    let [before, after] = [angle, angle];
    while (f(before) <= TOUCH) before -= 1;
    while (f(after) <= TOUCH) after += 1;
    return { valve, from: edge(f, before, before + 1 > angle ? angle : before + 1), to: edge(f, after, after - 1 < angle ? angle : after - 1), deepest: { angle, gap } };
  }));
}

/** 1 サイクルの、できごとの格子（10^-6°）の目盛りの数 */
const WHOLE = 720_000_000;
const between = (from, to) => (to - from + WHOLE) % WHOLE;
/** 端を、格子の目盛りの番号（整数）にする。折り返し、丸め、720° になったら 0 とする（9.3） */
export const tickOf = (angle) => Math.round(foldAngle(angle) * 1e6) % WHOLE;
export const onGrid = (angle) => tickOf(angle) / 1e6;
/** 2 つの弁の範囲をまとめたもの。重なれば 1 つにする。着ける端だけが残る。`from`・`to` は、角度と、そこで当たる弁。角度は、目盛りの番号で比べる。度のまま足し引きすると、同じ端でも違う数になる（2dR-02） */
export const contactsOf = (engine, lift = 9) => mergeOf(zonesOf(engine, lift).map(({ valve, from, to }) => ({ valve, from: tickOf(from), to: tickOf(to) })));
export function mergeOf(zones) {
  const endOf = (tick, ...sides) => ({ angle: tick / 1e6, valves: sides.map(({ valve }) => valve) });
  const apart = zones.map((zone) => ({ from: endOf(zone.from, zone), to: endOf(zone.to, zone) }));
  if (zones.length < 2) return apart;
  const [a, b] = zones;
  const reaches = (one, other) => between(one.from, other.from) <= between(one.from, one.to);
  if (!reaches(a, b) && !reaches(b, a)) return apart;
  const [first, second] = reaches(a, b) ? [a, b] : [b, a];
  const isLonger = between(first.from, second.from) + between(second.from, second.to) > between(first.from, first.to);
  return [{
    from: first.from === second.from ? endOf(first.from, first, second) : endOf(first.from, first),
    to: first.to === second.to ? endOf(first.to, first, second) : isLonger ? endOf(second.to, second) : endOf(first.to, first),
  }];
}
/** 当たる角度を、停留点に足したエンジン。着くと、できごと `hit` が出る。区間はそこで終わらないので、使う側で終える */
export function guard(engine, lift = 9) {
  const stop = (angle, forward, backward) => ({ cylinder: 0, angle, crank: angle, forward, backward });
  return { ...engine, valveStops: [...engine.valveStops, ...contactsOf(engine, lift).flatMap(({ from, to }) => (from.angle === to.angle ? [stop(from.angle, 'hit', 'hit')] : [stop(from.angle, 'hit', 'none'), stop(to.angle, 'none', 'hit')]))] };
}
