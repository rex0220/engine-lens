import { type Controls, type Stroke, strokeAt } from '../../engine';
import { cycleOf, endsOf } from '../../explain';
import { CONTROL_KEYS, differing, type SettingKey, type Settings, settingsOf } from '../../share/experiment';
import type { Player } from './player';
import { type Average, averageOf, createRecent } from './recent';

// 組み替えの前と後（docs/architecture.md 5.11）。どちらも、履歴のいちばん新しい記録の値とする。

/** 初めて速さが 0 になったところ。 */
export interface Zero {
  readonly kind: 'reversed' | 'stopped';
  /** 区間のあるサイクル */
  readonly cycle: number;
  readonly stroke: Stroke;
  /** 0 以上 720 以下 */
  readonly angle: number;
  readonly isBackward: boolean;
  /** 点火の前か後か。正転の圧縮だけに付ける（5.9） */
  readonly ignition: 'off' | 'before' | 'after' | null;
}

/** 動かした結果。 */
export interface Outcome {
  /** 定義の値 */
  readonly settings: Settings;
  /** 終わりの操作の値 */
  readonly controls: Controls;
  /** 途中で操作を変えたか */
  readonly isControlled: boolean;
  /** 初めて速さが 0 になったところ。残っている記録の中に無ければ null */
  readonly zero: Zero | null;
  /** 古い記録が捨てられているか */
  readonly isCut: boolean;
  /** 何サイクル目の値か */
  readonly cycle: number;
  /** 直近の 720° ぶん */
  readonly average: Average;
  /** 同じ範囲の最高圧力と、台を揺らす力の最大。まだ進めていなければ null */
  readonly highestPressure: number | null;
  readonly strongestShake: number | null;
}

/** 比べる値の違い。`end` は、終わりの操作の値の違い */
export interface Difference {
  readonly kind: 'setting' | 'start' | 'end';
  readonly key: SettingKey;
}

function zeroAt(player: Player, position: number): Zero {
  const { state: from } = player.recordAt(position - 1);
  const { state: next, events } = player.recordAt(position);
  const [start, end] = endsOf({ from, next });
  const isBackward = end < start;
  const stroke = strokeAt((start + end) / 2);
  const ignitionOf = (): Zero['ignition'] => {
    if (stroke !== 'compression' || isBackward) return null;
    if (next.chambers[0].fired) return 'after';
    return next.controls.spark ? 'before' : 'off';
  };
  return { kind: events.some(({ kind }) => kind === 'reversed') ? 'reversed' : 'stopped', cycle: cycleOf({ from, next }), stroke, angle: end, isBackward, ignition: ignitionOf() };
}

export interface Comparer {
  /** いまの結果。`Run` の間は、図が見せ終えた記録まで */
  readonly outcome: Outcome;
}

export function createComparer(player: Player): Comparer {
  // 図は、いまの記録のまわりを見ている。同じ控えを使うと、過去を見ている間、互いに捨て合う
  const recent = createRecent(player);
  return {
    get outcome() {
      const { engine, record, latest, oldest, motion, finished, firstZero, firstControl } = player;
      const position = motion === 'run' && record.position === latest ? finished : latest;
      const { state } = player.recordAt(position);
      const { near } = recent.at(position);
      const settings = settingsOf(engine.definition);
      const { controls: first } = player.recordAt(oldest).state;
      const most = (values: readonly number[]): number | null => (values.length === 0 ? null : Math.max(...values));
      return {
        settings,
        controls: state.controls,
        isControlled: (firstControl !== null && firstControl <= position) || CONTROL_KEYS.some((key) => first[key] !== settings[key]),
        zero: firstZero === null || firstZero > position ? null : zeroAt(player, firstZero),
        isCut: oldest > 0,
        cycle: near.at(-1)?.cycle ?? state.cycle,
        average: averageOf(near),
        highestPressure: most(near.map(({ highestPressure }) => highestPressure)),
        strongestShake: most(near.map(({ strongestShake }) => strongestShake)),
      };
    },
  };
}

/** 前と後の、値の違い。組み替えの値、操作の初めの値、終わりの操作の値の順。 */
export function differencesBetween(before: Outcome, after: Outcome): readonly Difference[] {
  const isControl = (key: SettingKey): key is keyof Controls => CONTROL_KEYS.some((each) => each === key);
  return [
    ...differing(before.settings, after.settings).map((key) => ({ kind: isControl(key) ? 'start' : 'setting', key }) as const),
    ...CONTROL_KEYS.filter((key) => before.controls[key] !== after.controls[key]).map((key) => ({ kind: 'end', key }) as const),
  ];
}
