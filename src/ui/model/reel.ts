import { type Autoignition, type ChamberState, type EngineEvent, mapCylinders, type Point, type State } from '../../engine';

// 図に見せている瞬間（docs/architecture.md 5.5）。記録と記録の間を、`trace()` の点から補う。`period` は、1 サイクルの長さ（AD-52）。

const DEGREES_PER_RADIAN = 180 / Math.PI;

/** 始めた 0 サイクル目の 0° から数えた角度（度） */
export const totalAngle = ({ cycle, angle }: State, period: number): number => cycle * period + angle;
/** 2 つの状態の間で、進んだ角度の大きさ（度）。向きによらない */
export const travelled = (from: State, to: State, period: number): number => Math.abs(totalAngle(to, period) - totalAngle(from, period));

/** 図と計測に出す瞬間。 */
export interface Shown {
  readonly state: State;
  /** 見せている区間で起きたこと。記録の角度で止まっていれば、その記録までの区間のもの */
  readonly events: readonly EngineEvent[];
  /** 見せている区間の、終わりの記録の番号。記録の角度で止まっていれば、その記録 */
  readonly position: number;
  /** 見せている区間の初めからの、計算の中の時間（秒）。記録の角度で止まっていれば null */
  readonly elapsed: number | null;
}

/** 図に見せる 1 区間。 */
export interface Leg {
  /** 終わりの記録の番号 */
  readonly position: number;
  /** 区間の途中の点。初めから終わりまで、時間の順 */
  readonly points: readonly Point[];
  readonly events: readonly EngineEvent[];
  /** 見せる長さ（秒） */
  readonly seconds: number;
  /** 終わりから初めへ、逆に見せるか（Step Back） */
  readonly isBackward: boolean;
}

/** 区間にかかった、計算の中の時間（秒） */
export const elapsedOf = ({ points }: Pick<Leg, 'points'>): number => points.at(-1)?.elapsed ?? 0;

const mix = (from: number, to: number, share: number): number => from + (to - from) * share;

/** 角度を 0 以上 `period` 未満に直す。0° のごくわずか手前は、丸めると `period` になるので、次のサイクルの 0° とする。 */
function fold(cycle: number, angle: number, period: number): { readonly cycle: number; readonly angle: number } {
  const turns = Math.floor(angle / period);
  const folded = angle - turns * period;
  return folded < period ? { cycle: cycle + turns, angle: folded } : { cycle: cycle + turns + 1, angle: 0 };
}

/** 2 点の間の、自然着火のようす。進みは減らないので、減っていれば、終わりの点で 0 に戻したもの（7.3） */
const ignitionBetween = ({ progress, reference, injected }: Autoignition, after: number, share: number, since: number): Autoignition => ({
  progress: after < progress ? progress : mix(progress, after, share),
  reference,
  injected: injected === null ? null : { angle: injected.angle, age: injected.age + since },
});

/** 隣り合う 2 点の間の状態。角度は速さも使う 3 次の式で、ほかは直線で補う。 */
function between(from: Point, to: Point, elapsed: number, period: number): State {
  const seconds = to.elapsed - from.elapsed;
  const since = elapsed - from.elapsed;
  if (since <= 0) return from.state;
  if (since >= seconds) return to.state;
  const [a, b] = [from.state, to.state];
  const share = since / seconds;
  const rest = 1 - share;
  const whole = totalAngle(b, period) - totalAngle(a, period);
  const slope = (omega: number): number => omega * DEGREES_PER_RADIAN * seconds;
  const cubic = share * rest * rest * slope(a.omega) + share * share * (3 - 2 * share) * whole - share * share * rest * slope(b.omega);
  // 止まる直前でも、2 点の間から出さない
  const moved = Math.min(Math.max(cubic, Math.min(whole, 0)), Math.max(whole, 0));
  const { cycle, angle } = fold(a.cycle, a.angle + moved, period);
  const chambers = mapCylinders(a.chambers, (before, i): ChamberState => {
    const after = b.chambers[i] as ChamberState;
    return {
      mass: mix(before.mass, after.mass, share),
      energy: mix(before.energy, after.energy, share),
      fuel: mix(before.fuel, after.fuel, share),
      // 点火と燃え終わりは、どの気筒のものも必ず点になっているので、間では変わらない
      fired: before.fired,
      burn: before.burn === null ? null : { age: before.burn.age + since, duration: before.burn.duration },
      autoignition: before.autoignition === null || after.autoignition === null ? null : ignitionBetween(before.autoignition, after.autoignition.progress, share, since),
      hydrogen: before.hydrogen === null || after.hydrogen === null ? null : { burned: mix(before.hydrogen.burned, after.hydrogen.burned, share), lit: before.hydrogen.lit },
    };
  });
  return { ...a, cycle, angle, omega: mix(a.omega, b.omega, share), time: a.time + since, chambers };
}

/** 区間の初めから `elapsed` 秒の状態。範囲の外なら、初めか終わりの状態。 */
export function stateAt(points: readonly Point[], elapsed: number, period: number): State {
  const next = points.findIndex((point) => point.elapsed > elapsed);
  const [first, last] = [points[0], points.at(-1)];
  if (first === undefined || last === undefined) throw new RangeError('点がありません');
  if (next === -1) return last.state;
  const [from, to] = [points[next - 1], points[next]];
  return from === undefined || to === undefined ? first.state : between(from, to, elapsed, period);
}

/** 見せ始めてから `spent` 秒の瞬間。 */
export function shownIn(leg: Leg, spent: number, period: number): Shown {
  const share = Math.min(spent / leg.seconds, 1);
  const elapsed = (leg.isBackward ? 1 - share : share) * elapsedOf(leg);
  return { state: stateAt(leg.points, elapsed, period), events: leg.events, position: leg.position, elapsed };
}
