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

const valueOf = (clearance, angle) => clearance(foldAngle(angle));
/** 二分法で、`f` の符号が変わる角度。`low` の側が正（当たっていない） */
function edge(f, clear, touching) {
  let [a, b] = [clear, touching];
  for (let i = 0; i < 200; i += 1) {
    const middle = a + (b - a) / 2;
    if (middle === a || middle === b) break;
    if (f(middle) > 0) a = middle;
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
/** 当たる範囲。`from` は正転で、`to` は逆転で当たる角度 */
export function zonesOf(engine, lift = 9) {
  const clearances = clearanceOf(engine, lift);
  return ['exhaust', 'intake'].flatMap((valve) => minimaOf(clearances[valve]).filter(({ gap }) => gap <= 0).map(({ angle, gap }) => {
    const f = (a) => valueOf(clearances[valve], a);
    let [before, after] = [angle, angle];
    while (f(before) <= 0) before -= 1;
    while (f(after) <= 0) after += 1;
    return { valve, from: edge(f, before, before + 1 > angle ? angle : before + 1), to: edge(f, after, after - 1 < angle ? angle : after - 1), deepest: { angle, gap } };
  }));
}
