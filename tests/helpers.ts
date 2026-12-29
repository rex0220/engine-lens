import { type ChamberState, type Controls, createSession, type CylinderDefinition, type Engine, type Halt, initialState, mapCylinders, parseEngine, restoreState, type Session, type State } from '../src/engine';
import * as motion from '../src/engine/motion';
import { advance, type Balance, type EngineEvent, type StepLimits } from '../src/engine/section';
import { freezeState } from '../src/engine/state';
import type { Story } from '../src/explain';
import { MODELS, SAMPLE_IDS, type SampleId, SAMPLES } from '../src/samples';
import { divide, LAYOUTS, PISTON_LAYOUTS, type PistonLayout } from '../src/share/layout';

// oxlint-disable-next-line typescript/no-explicit-any -- テストで、JSON をわざと壊すため
export type Json = any;

export { SAMPLE_IDS };
/** 1 気筒のガソリンの実験。多気筒の 3 つは、名前に `multi` の付いたテストで確かめる */
export const SINGLES = MODELS.single;
/** 自然着火を計算する実験（7.4） */
export const IGNITED: readonly SampleId[] = ['knock-1', ...MODELS.diesel];
/** 水素の実験（8.4） */
export const HYDROGEN = MODELS.hydrogen;
/** ベルトのずれの実験（9.4） */
export const BELT: SampleId = 'belt-1';
/** ロータリーの実験（10.4） */
export const ROTARY: SampleId = 'rotary-1';
/** ピストンのエンジンの実験。v1.4.0 までに公開した 14 個で、値も見え方も変えない（SHR-05） */
export const PISTONS: readonly SampleId[] = SAMPLE_IDS.filter((id) => id !== ROTARY);
/** 共有 URL にでき、案内と README に載せた実験。ロータリーは、まだ入れない（設計書 10.10 の 4 で無くす） */
export const SHARED_IDS = PISTONS;
/** 自然着火も、熱い所での着火も、弁とピストンのすき間も計算しない実験。v1.1.0 までに公開したもので、値も見え方も変えない（SHR-05） */
export const PLAIN: readonly SampleId[] = PISTONS.filter((id) => id !== BELT && !IGNITED.includes(id) && !HYDROGEN.includes(id));
/** 見本の定義 JSON。ピストンの 2 気筒以上なら、分けた後のもの。呼ぶたびに新しい値なので、書き換えてよい。 */
export function sample(id: SampleId): Json {
  const { definition, layout } = SAMPLES[id];
  return structuredClone(layout === '1' || layout === 'rotary' ? definition : divide(definition as Json, layout));
}

/** 見本を書き換えた JSON。 */
export const changed = (name: SampleId, change: (json: Json) => void): Json => {
  const json = sample(name);
  change(json);
  return json;
};

/** ノッキングを見る実験の値（設計書 7.4 の `knock-1`）。`change` で、さらに書き換える。 */
export const knocking = (change: (json: Json) => void = () => {}): Json =>
  changed('idle-1', (json) => {
    json.octane = 90;
    json.cylinders[0].compressionRatio = 13;
    json.crankshaft.inertia = 0.2;
    Object.assign(json.start, { rpm: 1700, throttle: 1, load: 16, advance: 14 });
    change(json);
  });
/** 標準のアイドルを、軽油の定義にしたもの。ディーゼルのアイドルの値（`diesel-idle-1`）。 */
export const diesel = (change: (json: Json) => void = () => {}): Json =>
  changed('idle-1', (json) => {
    Object.assign(json, { fuel: 'diesel', wallTemperature: 147 });
    delete json.intake.throttleArea;
    json.cylinders[0].compressionRatio = 18;
    Object.assign(json.crankshaft, { inertia: 0.2, frictionPerSpeed: 0.03 });
    json.start = { from: 'running', rpm: 1000, amount: 0.3, load: 0, advance: 10, injection: true };
    change(json);
  });
/** 冷えたディーゼルの始動の値（`diesel-cold-1`）。圧縮比 10 */
export const coldDiesel = (change: (json: Json) => void = () => {}): Json =>
  diesel((json) => {
    json.wallTemperature = 27;
    json.cylinders[0].compressionRatio = 10;
    Object.assign(json.start, { from: 'kick', rpm: 700 });
    change(json);
  });

/** 水素のアイドルの値（設計書 8.4 の `hydrogen-idle-1`）。吸気管への噴射で、熱い所は 400 ℃ */
export const hydrogen = (change: (json: Json) => void = () => {}): Json =>
  changed('idle-1', (json) => {
    Object.assign(json, { fuel: 'hydrogen', supply: 'port', hotSpot: 400 });
    Object.assign(json.start, { rpm: 1000, throttle: 0.124, load: 0, advance: 5 });
    change(json);
  });
/** バックファイアの実験の値（`backfire-1`）。熱い所は 600 ℃ */
export const backfire = (change: (json: Json) => void = () => {}): Json =>
  hydrogen((json) => {
    json.hotSpot = 600;
    json.crankshaft.inertia = 0.2;
    Object.assign(json.start, { rpm: 1500, throttle: 1, load: 12 });
    change(json);
  });

/** ベルトがずれた実験の値（設計書 9.4 の `belt-1`）。`slip` は、正なら弁が遅れる向き */
export const belted = (slip = 5, change: (json: Json) => void = () => {}): Json =>
  changed('idle-1', (json) => {
    json.belt = { slip, lift: 9 };
    json.crankshaft.inertia = 0.2;
    Object.assign(json.start, { rpm: 1500, throttle: 1, load: 15 });
    change(json);
  });
/** ちょうど 0° で当たるもの（付録 G.3）。5 コマ早い */
export const hittingAtZero = (change: (json: Json) => void = () => {}): Json =>
  belted(-5, (json) => {
    json.cylinders[0].compressionRatio = 9.58483698;
    change(json);
  });
/** 逆転した後に、当たる範囲の終わりの側から当たるもの（付録 G.6）。4 コマ遅れ */
export const backingIn = (): Json =>
  belted(4, (json) => {
    json.cylinders[0].compressionRatio = 14;
    json.crankshaft.inertia = 0.02;
    Object.assign(json.start, { from: 'kick', rpm: 400, advance: 45, load: 0 });
  });
/** 2 つの弁が、同じ角度で終わる弁の時期（付録 G.3）。ずれ 0 でも、揚程 15 mm なら当たる */
export const overlapped = (slip: number, lift: number, change: (json: Json) => void = () => {}): Json =>
  belted(slip, (json) => {
    json.belt.lift = lift;
    json.cylinders[0].compressionRatio = 25;
    Object.assign(json.intake, { open: -60, close: 150 });
    Object.assign(json.exhaust, { open: 570, close: 780 });
    change(json);
  });

/** ロータリーのアイドルの値（設計書 10.3・10.4 の `rotary-1`）。形・質量・おもり・ポートのほかは、標準のアイドルと同じ */
export const rotary = (change: (json: Json) => void = () => {}): Json =>
  changed('idle-1', (json) => {
    delete json.cylinders;
    json.rotor = { eccentricity: 8.6, radius: 60.2, width: 46.5, compressionRatio: 10, mass: 0.84 };
    json.balancer = { counterweight: 1, shaft: 0 };
    json.intake = { open: 32, close: 310, area: 252, throttleArea: 25 };
    json.exhaust = { open: 735, close: 1118, area: 252 };
    Object.assign(json.start, { rpm: 1000, throttle: 0.124, load: 0, advance: 10 });
    change(json);
  });

/** ピストンの、2 気筒以上の並び */
export const MULTI = PISTON_LAYOUTS.filter((name) => name !== '1');

/** 同じ気筒を、寸法を変えずに並べた JSON。 */
export function repeated(json: Json, name: PistonLayout): Json {
  const [cylinder] = json.cylinders;
  return { ...json, cylinders: LAYOUTS[name].delays.map((delay, i) => ({ ...cylinder, id: String(i + 1), delay })) };
}
/** 標準のアイドルを、総排気量・往復する部品の質量・絞りの面積の合計を変えずに分けた JSON。`change` は、分ける前に行う。 */
export const arranged = (name: PistonLayout, change: (json: Json) => void = () => {}): Json => divide(changed('idle-1', change), name);

export function engineOf(json: Json): Engine {
  const result = parseEngine(json);
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.engine;
}

/** ピストンのエンジンの、気筒の定義。ロータリーなら例外 */
export function cylindersOf({ definition }: Engine): readonly CylinderDefinition[] {
  if (!('cylinders' in definition)) throw new Error('気筒がありません');
  return definition.cylinders;
}

/** 検査で見つかったことを「種類 場所」にして返す。通れば空。 */
export function problems(json: unknown): string[] {
  const result = parseEngine(json);
  if (result.ok) return [];
  for (const { message } of result.diagnostics) if (message === '') throw new Error('理由がありません（DEF-03）');
  return result.diagnostics.map(({ kind, where }) => `${kind} ${where}`);
}

/** 進んだ結果だけを返す。進めなければ例外。 */
export function move(engine: Engine, state: State, limits?: StepLimits) {
  const result = advance(engine, state, limits);
  if (result.type !== 'moved') throw new Error(`進めません: ${JSON.stringify(result)}`);
  return result;
}

/** ピストンのエンジンの、1 サイクルの長さ（度）。`engine.period` を確かめるために、試験の側にも書く（AD-52） */
export const CYCLE = 720;
/** 収支の、機械の側と、気筒ごとの作動室の側の残りが、PHY-07 の限りに収まるか。 */
export const isBalanced = ({ mechanical, chambers }: Balance): boolean =>
  [mechanical, ...chambers.map(({ residual }) => residual)].every(({ error, scale }) => Math.abs(error) <= Math.max(1e-6 * scale, 1e-18));

/** 出力軸の角度の通算。`period` は、ピストンのエンジンなら 720 */
export const totalAngle = ({ cycle, angle }: State, period = CYCLE): number => cycle * period + angle;
export const rpmOf = ({ omega }: State): number => (omega * 30) / Math.PI;

/** 1 つの試験で進める区間の上限。壊れた計算で、テストが終わらなくなるのを防ぐ */
export const ENOUGH = 20_000;

/** 条件を満たすか、進めなくなるまで進める。通った状態とできごと（角度は、クランクの角度の通算）を返す。 */
export function run(engine: Engine, from: State, until: (state: State) => boolean, limits?: StepLimits) {
  let state = from;
  const events: EngineEvent[] = [];
  let halt: string | null = null;
  for (let count = 0; !until(state); count += 1) {
    if (count > ENOUGH) throw new Error(`${ENOUGH} 区間進めても終わらない`);
    const result = advance(engine, state, limits);
    if (result.type !== 'moved') {
      halt = result.type === 'failed' ? result.reason : result.type;
      break;
    }
    const near = totalAngle(state, engine.period);
    for (const event of result.events) {
      const crank = event.angle + (event.cylinder === null ? 0 : engine.chambers[event.cylinder]!.delay);
      events.push({ ...event, angle: crank + engine.period * Math.round((near - crank) / engine.period) });
    }
    state = result.next;
  }
  return { state, events, halt };
}
/** 進めなくなるまで `step()` を繰り返し、その理由を返す。 */
export function untilHalt(session: Session): Halt {
  for (let count = 0; count < ENOUGH; count += 1) {
    const halt = session.step();
    if (halt !== null) return halt;
  }
  throw new Error(`${ENOUGH} 区間進めても終わらない`);
}
/** 速さが 0 になるまで進めた状態。 */
export const untilZero = (engine: Engine, from = initialState(engine)): State => run(engine, from, ({ omega }) => omega === 0).state;

/** 当たる角度で、速さがちょうど 0 になる初めの回転数を、二分法で探す（付録 G.6） */
export function barely(make: (rpm: number) => Json) {
  let [low, high] = [150, 1500];
  for (let i = 0; i < 100; i += 1) {
    const rpm = (low + high) / 2;
    const engine = engineOf(make(rpm));
    const { state } = run(engine, initialState(engine), (each) => each.omega === 0 || engine.valveTrain!.contacts.some(({ from }) => from.angle === each.angle));
    const isThere = engine.valveTrain!.contacts.some(({ from }) => from.angle === state.angle);
    if (isThere && state.omega === 0) return { engine, rpm };
    if (isThere) high = rpm;
    else low = rpm;
  }
  throw new Error('見つからない');
}

/** 状態の一部を書き換える。`chamber` は、`cylinder` 番目（0 から数える）の気筒の中身。 */
export const withState = (state: State, changes: Partial<Omit<State, 'chambers'>>, chamber: Partial<ChamberState> = {}, cylinder = 0): State =>
  freezeState({ ...state, ...changes, chambers: mapCylinders(state.chambers, (content, i) => (i === cylinder ? { ...content, ...chamber } : content)) });

/** 履歴を、渡された状態から始める。 */
export const open = (engine: Engine, state: State, before?: State) => createSession(engine, { opening: { state, before } });
/** `state` の直前の記録として、`before` を使えたか */
export const links = (engine: Engine, before: State, state: State): boolean => !open(engine, state, before).droppedBefore;
/** 文字にして読み戻したもの。凍結していない、別の値になる */
export const copied = (state: State): State => JSON.parse(JSON.stringify(state)) as State;

/** 履歴の記録を 1 件ずつ、外へ出して読み戻し、同じ記録になるかを見る。 */
export function checkRoundTrip(engine: Engine, states: readonly State[]): number {
  let count = 0;
  for (const [index, state] of states.entries()) {
    const restored = restoreState(engine, copied(state));
    if (restored === null) throw new Error(`断られた: ${JSON.stringify([engine.definition, state])}`);
    if (JSON.stringify(restored) !== JSON.stringify(state)) throw new Error(`違う: ${JSON.stringify([restored, state])}`);
    const before = states[index - 1];
    if (before !== undefined && !links(engine, before, restored)) throw new Error(`つながらない: ${JSON.stringify([engine.definition, before, state])}`);
    count += 1;
  }
  return count;
}

/** 1 気筒の、1 区間の計算の途中の値。エンジンの中では数の並び（AD-25）なので、テストでは名前で書けるようにする。 */
const PLACES = {
  angle: motion.ANGLE, omega: motion.OMEGA, resistanceWork: motion.RESISTANCE_WORK,
  mass: motion.placeOf(0, motion.MASS), energy: motion.placeOf(0, motion.ENERGY), fuel: motion.placeOf(0, motion.FUEL),
  gasWork: motion.placeOf(0, motion.GAS_WORK), burnHeat: motion.placeOf(0, motion.BURN_HEAT), wallHeat: motion.placeOf(0, motion.WALL_HEAT),
  enthalpy: motion.placeOf(0, motion.ENTHALPY), progress: motion.placeOf(0, motion.PROGRESS),
  burned: motion.placeOf(0, motion.BURNED), back: motion.placeOf(0, motion.BACK),
} as const;
export type Moment = Readonly<Record<keyof typeof PLACES, number>>;
export type RateOf = (moment: Moment, after: number) => Moment;
const readMoment = (from: motion.Moment): Moment => Object.fromEntries(Object.entries(PLACES).map(([key, place]) => [key, from[place]])) as Moment;
function writeMoment(moment: Moment, out = motion.createMoment(1)): motion.Moment {
  for (const [key, place] of Object.entries(PLACES)) out[place] = moment[key as keyof Moment];
  return out;
}
const written = (rate: RateOf): motion.RateOf => (moment, after, out) => void writeMoment(rate(readMoment(moment), after), out);

export const ZERO: Moment = {
  angle: 0, omega: 0, mass: 0, energy: 0, fuel: 0, gasWork: 0, resistanceWork: 0, burnHeat: 0, wallHeat: 0, enthalpy: 0, progress: 0, burned: 0, back: 0,
};
/** エンジンの式で、1 気筒の値の変わる速さを求める。 */
export const rateOf = (engine: Engine, controls: Controls, direction: motion.Direction, burn: ChamberState['burn']): RateOf => (moment, after) => {
  const out = motion.createMoment(1);
  motion.rateOf(engine, controls, direction, [burn])(writeMoment(moment), after, out);
  return readMoment(out);
};
export function rungeKutta(rate: RateOf, from: Moment, h: number): Moment {
  const [slopes, next] = [motion.createSlopes(motion.createMoment(1).length), motion.createMoment(1)];
  writeMoment(rate(from, 0), slopes.a);
  motion.rungeKutta(written(rate), writeMoment(from), h, 0, slopes, next);
  return readMoment(next);
}
export function stepPair(rate: RateOf, from: Moment, h: number): { readonly next: Moment; readonly calm: boolean; readonly error: number } {
  const { next, ...others } = motion.createStepPair(written(rate), 1)(writeMoment(from), h);
  return { next: readMoment(next), ...others };
}
/** 同じ長さの刻みで、時間 `duration` だけ積分する。 */
export function integrate(rate: RateOf, from: Moment, duration: number, steps: number): Moment {
  const h = duration / steps;
  let now = from;
  for (let i = 0; i < steps; i += 1) now = rungeKutta((moment, after) => rate(moment, i * h + after), now, h);
  return now;
}

/** 解説の見出しか話題に書いた、見ている気筒のできごとの種類。できごとの行と合わせて、必ず 1 回ずつ出る */
export function toldEvents({ headline, topics }: Story): readonly string[] {
  const ending = headline.kind === 'section' && headline.ending !== null ? [headline.ending === 'collided' ? 'collision' : headline.ending] : [];
  return topics.reduce<readonly string[]>((told, topic) => {
    switch (topic.kind) {
      case 'passed':
        return [...told, topic.event];
      case 'opened-early':
        return [...told, 'exhaust-open'];
      case 'spark':
      case 'knock':
        return [...told, topic.kind];
      case 'injected':
        return [...told, 'injection', ...(topic.lit === null ? [] : ['ignition'])];
      case 'early':
      case 'lit':
        return [...told, 'ignition'];
      case 'burnt':
        return [...told, 'burn-end'];
      case 'intake-lit':
        return [...told, ...Array<string>(topic.count).fill('intake-ignition')];
      case 'charged':
        return [...told, 'intake-close', ...(topic.charge.injection === null ? [] : ['hydrogen-injection'])];
      case 'spent':
        return [...told, 'spark'];
      default:
        return told;
    }
  }, ending);
}

/** ロータリーの解説・計測・図・できごとの一覧に、残っていてはいけない言葉（GEN-04・05、3aB-09）。実験と並びの名前と、比べる相手の名前は除いて調べる */
export const PISTON_WORDS = { ja: /気筒|シリンダー|ピストン|クランク|弁|上死点|下死点|往復する部品/, en: /cylinder|piston|crank|valve|dead cent|reciprocating/i } as const;

/** 英語では、数でなく言葉で書くところ */
const SPELLED = /速さ 0 から|速さが 0|ほぼ 0 で|1 つ[前目]|1 行程は|3 分の 1/g;
/** 文の中の数。2 つの言語の文が、同じ数を書いているかを比べる */
export const numbersIn = (words: string): readonly string[] => [...(words.replace(SPELLED, '').match(/\d[\d,.]*\d|\d/g) ?? [])].sort();

/** 値の中まで凍結してあるか。関数は中を見ない。 */
export const isDeepFrozen = (value: unknown): boolean =>
  typeof value !== 'object' || value === null || (Object.isFrozen(value) && Object.values(value).every(isDeepFrozen));

/** `steps` 個となりの数。 */
export function neighbor(value: number, steps: number): number {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  view.setBigInt64(0, view.getBigInt64(0) + BigInt(steps));
  return view.getFloat64(0);
}

/** 決まった順のでたらめな数（0 以上 1 未満）。 */
export function randomNumbers(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** lo〜hi の数。端の値を多めにし、正の範囲は桁でならす。 */
export const picker = (random: () => number) => (lo: number, hi: number): number => {
  const u = random();
  if (u < 0.15) return lo;
  if (u > 0.85) return hi;
  return lo > 0 ? lo * (hi / lo) ** random() : lo + (hi - lo) * random();
};

/** 範囲の中の、でたらめな定義。 */
export function randomDefinition(random: () => number): Json {
  const pick = picker(random);
  const bore = pick(20, 200);
  const stroke = pick(20, 200);
  const piston = (Math.PI * bore ** 2) / 4;
  const share = (lo: number, hi: number) => piston * pick(lo, hi) * (1 + 1e-9 * (random() - 0.5));
  const within = (area: number, lo: number, hi: number) => Math.min(Math.max(area, piston * lo), piston * hi);
  return changed('idle-1', (json) => {
    Object.assign(json.crankshaft, { inertia: pick(0.001, 10), friction: pick(0.1, 100), frictionPerSpeed: pick(0.0001, 0.1) });
    Object.assign(json.cylinders[0], { bore, stroke, rod: stroke * pick(1, 5), compressionRatio: pick(4, 25), reciprocatingMass: pick(0.01, 5) });
    Object.assign(json.intake, { open: pick(-60, 40), close: pick(150, 280), area: within(share(0.01, 0.3), 0.01, 0.3), throttleArea: within(share(0.0001, 0.3), 0.0001, 0.3) });
    Object.assign(json.exhaust, { open: pick(440, 570), close: pick(680, 780), area: within(share(0.01, 0.3), 0.01, 0.3) });
    Object.assign(json.start, {
      from: random() < 0.5 ? 'running' : 'kick',
      rpm: pick(100, 6000),
      throttle: random() < 0.1 ? 0 : pick(0.01, 1),
      load: random() < 0.3 ? 0 : pick(0.1, 1000),
      advance: pick(-20, 60),
    });
  });
}

/** 範囲の中の、でたらめな、オクタン価のあるガソリンか、軽油の定義。火が付きやすい値を多めにする。 */
export function randomIgnition(random: () => number, fuel: 'gasoline' | 'diesel'): Json {
  const pick = picker(random);
  const json = randomDefinition(random);
  if (random() < 0.6) json.crankshaft.inertia = pick(0.05, 1); // 軽すぎると、火が付く前に止まる
  if (random() < 0.6) json.cylinders[0].compressionRatio = pick(12, 25);
  if (random() < 0.6) Object.assign(json.start, { load: pick(0, 20), rpm: pick(200, 3000) });
  if (fuel === 'gasoline') return { ...json, octane: pick(80, 100) };
  delete json.intake.throttleArea;
  const { throttle: amount, spark: injection, ...start } = json.start;
  return { ...json, fuel, wallTemperature: pick(0, 250), start: { ...start, amount, injection } };
}

/** 範囲の中の、でたらめな水素の定義。熱い所で火が付きやすい値を多めにする。 */
export function randomHydrogen(random: () => number): Json {
  const pick = picker(random);
  const json = randomDefinition(random);
  if (random() < 0.6) json.crankshaft.inertia = pick(0.05, 1);
  if (random() < 0.6) Object.assign(json.start, { load: pick(0, 20), rpm: pick(200, 3000) });
  json.start.spark = random() < 0.7;
  return { ...json, fuel: 'hydrogen', supply: random() < 0.5 ? 'port' : 'direct', hotSpot: random() < 0.7 ? pick(500, 900) : pick(200, 900) };
}
/** 回転数がほとんど変わらないように、はずみ車をごく重くしたエンジン */
export const held = (json: Json): Engine => ({ ...engineOf(json), inertia: 1e9 });

/** 終わりまで動かし、最初の反転と、その後を調べる（設計書 3.8）。 */
export function outcome(engine: Engine) {
  let state = initialState(engine);
  let turnedAt: number | null = null;
  let fired = false;
  let lowest = 0;
  let slowest = Infinity;
  let end = '30 サイクル';
  for (let count = 0; state.cycle < 30; count += 1) {
    if (count > ENOUGH) throw new Error(`${ENOUGH} 区間進めても終わらない`);
    const result = advance(engine, state);
    if (result.type !== 'moved') {
      end = result.type === 'stopped' ? '止まった' : result.type === 'failed' ? result.reason : result.type;
      break;
    }
    state = result.next;
    lowest = Math.min(lowest, rpmOf(state));
    slowest = Math.min(slowest, Math.abs(rpmOf(state)));
    if (turnedAt === null) fired ||= result.events.some(({ kind }) => kind === 'spark');
    if (turnedAt === null && state.omega === 0) turnedAt = totalAngle(state);
  }
  return { end, turnedAt, fired, lowest, slowest, state };
}
/** 摩擦の 2 つの項を同じ割合で、発熱と一緒に変える。 */
export function varied(name: SampleId, friction: number, heat: number): Engine {
  const engine = engineOf(
    changed(name, ({ crankshaft }) => {
      crankshaft.friction *= friction;
      crankshaft.frictionPerSpeed *= friction;
    }),
  );
  return { ...engine, fuel: { ...engine.fuel, heat: engine.fuel.heat * heat } };
}
/** 出力軸で `turns` 回転まで動かし、終わりの `last` 回転の平均を取る。逆転も停止もせずに回れば `end` は null */
export function settled(engine: Engine, turns: number, last: number) {
  let state = initialState(engine);
  const angleOf = (): number => state.cycle * engine.period + state.angle;
  let slowest = Infinity;
  const [from, sum] = [360 * (turns - last), { heat: 0, wall: 0, work: 0, time: 0 }];
  while (angleOf() < 360 * turns) {
    const isLate = angleOf() >= from;
    const result = advance(engine, state);
    if (result.type !== 'moved') return { end: result.type, slowest, rpm: 0, wall: 0, work: 0, state };
    if (isLate) {
      for (const { burnHeat, wallHeat, gasWork } of result.balance.chambers) {
        sum.heat += burnHeat;
        sum.wall += wallHeat;
        sum.work += gasWork;
      }
      sum.time += result.next.time - state.time;
    }
    state = result.next;
    if (state.omega <= 0) return { end: result.events.at(-1)!.kind, slowest, rpm: 0, wall: 0, work: 0, state };
    slowest = Math.min(slowest, rpmOf(state));
  }
  return { end: null, slowest, rpm: (last / sum.time) * 60, wall: sum.wall / sum.heat, work: sum.work / sum.heat, state };
}
/** 摩擦の 2 つの項と、発熱を変えたエンジン */
export function variedFrom(json: Json, friction: number, heat: number): Engine {
  const { crankshaft } = json;
  const engine = engineOf({ ...json, crankshaft: { ...crankshaft, friction: crankshaft.friction * friction, frictionPerSpeed: crankshaft.frictionPerSpeed * friction } });
  return { ...engine, fuel: { ...engine.fuel, heat: engine.fuel.heat * heat } };
}
/** 摩擦と発熱の、9 通りの組（TST-03） */
export const NINE = [0.9, 1, 1.1].flatMap((friction) => [0.9, 1, 1.1].map((heat) => [friction, heat] as const));
/** 摩擦・発熱・着火の遅れの、27 通りの組（TST-07） */
export const TWENTY_SEVEN = NINE.flatMap(([friction, heat]) => [0.9, 1, 1.1].map((delay) => [friction, heat, delay] as const));
/** 摩擦の 2 つの項・発熱・着火の遅れを、同じ割合で変えたエンジン。 */
export function variedIgnition(json: Json, friction: number, heat: number, delay: number): Engine {
  const { crankshaft } = json;
  const engine = engineOf({ ...json, crankshaft: { ...crankshaft, friction: crankshaft.friction * friction, frictionPerSpeed: crankshaft.frictionPerSpeed * friction } });
  const { ignitionDelay } = engine;
  if (ignitionDelay === null) throw new Error('自然着火を計算しない定義です');
  return { ...engine, fuel: { ...engine.fuel, heat: engine.fuel.heat * heat }, ignitionDelay: (pressure, temperature) => delay * ignitionDelay(pressure, temperature) };
}
