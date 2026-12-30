import { type Engine, isHydrogen } from '../../engine';
import { canAutoignite } from '../../explain';
import { intakeLagOf, isGearWide } from './rotary';

// 計算していないことと、検査を通ったエンジンの注意（BLD-05、docs/architecture.md 9.5・10.5・11.6）。文は src/text/ にある。

/** そのエンジンで計算していないことの、一覧の名前。どれも計算しているものは無い（SHR-05） */
export type Omission = 'gasoline' | 'ignition' | 'hydrogen' | 'belt' | 'rotary';
export function omissionOf(engine: Engine): Omission {
  if (engine.rotor !== null) return 'rotary';
  if (engine.valveTrain !== null) return 'belt';
  if (isHydrogen(engine)) return 'hydrogen';
  return canAutoignite(engine) ? 'ignition' : 'gasoline';
}

export type Note =
  /** この値での結末は、確かめていない */
  | { readonly kind: 'unchecked' }
  | { readonly kind: 'omitted'; readonly what: Omission }
  /** ノッキングか、弁とピストンのすき間の、足し方 */
  | { readonly kind: 'optional' }
  /** 図の吸気口が、開く角度より `degrees` 度遅れて見え始める */
  | { readonly kind: 'latePort'; readonly degrees: number }
  /** 図の歯車が、ローターからはみ出す */
  | { readonly kind: 'gear' };

/** 吸気口の遅れが、これを超えたら知らせる（度） */
const MOST_LAG = 1;
const known = new WeakMap<Engine, readonly Note[]>();
/** 検査を通ったエンジンの、注意。吸気口の遅れを調べるのに時間がかかるので、1 つのエンジンに 1 回だけ求める */
export function notesOf(engine: Engine): readonly Note[] {
  const found = known.get(engine);
  if (found !== undefined) return found;
  const { rotor, chambers } = engine;
  const what = omissionOf(engine);
  const degrees = intakeLagOf(engine);
  const notes: readonly Note[] = [
    { kind: 'unchecked' },
    { kind: 'omitted', what },
    // 2 気筒以上に足すと「未対応」になる（3bB-08）
    ...(what === 'gasoline' && chambers.length === 1 ? [{ kind: 'optional' } as const] : []),
    ...(degrees > MOST_LAG ? [{ kind: 'latePort', degrees } as const] : []),
    ...(rotor !== null && isGearWide(rotor) ? [{ kind: 'gear' } as const] : []),
  ];
  known.set(engine, notes);
  return notes;
}
