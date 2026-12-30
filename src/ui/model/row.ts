import { type Chamber, crankAngle, cylinderAngle, type Engine, inspect, isIgnitionOn, sparkAngle, type State, type Stroke, strokeAt } from '../../engine';
import { type Body, type Pose, poseOf } from './cutaway';

// 並びの図の、値と場所（docs/architecture.md 6.5・10.5、UI-12・UI-20）。上に、横から見た全気筒、下に、クランクの角度で 1 サイクルの一覧を置く。
// ロータリーでは、一覧だけにする。3 つの部屋は、断面図に出ているため（P38）。
// ピストンとピンの高さは、断面図と同じ計算の値。気筒の間隔は、模式。

/** 1 つの気筒か部屋の、いまのようす。 */
export interface Member {
  readonly stroke: Stroke;
  readonly burning: boolean;
  /** その気筒の角度（度） */
  readonly angle: number;
  /** ロータリーには無い */
  readonly pose: Pose | null;
  /** 点火するクランクの角度（度）。点火を切ってあれば null */
  readonly spark: number | null;
}
export function membersOf(engine: Engine, state: State): readonly Member[] {
  const { period, rotor } = engine;
  return engine.chambers.map(({ delay }, i) => {
    const { stroke, burning } = inspect(engine, state, i);
    return {
      stroke,
      burning,
      angle: cylinderAngle(state.angle, delay, period),
      pose: rotor === null ? poseOf(engine, state, i) : null,
      spark: isIgnitionOn(state.controls) ? crankAngle(sparkAngle(state.controls, period), delay, period) : null,
    };
  });
}

/** 一覧の 1 行を、行程ごとに分けたもの。クランクの角度（度）。0° をまたぐ行程は、2 つに分かれる */
export interface Bar {
  readonly stroke: Stroke;
  readonly from: number;
  readonly to: number;
}
export function barsOf({ delay }: Pick<Chamber, 'delay'>, period: number): readonly Bar[] {
  const stroke = period / 4;
  // クランクの 0° から 1 行程ごとに区切ると、行程の途中から始まることがある。行程の替わるところで区切る
  const first = delay % stroke;
  const edges = [0, ...Array.from({ length: 4 }, (_, i) => first + i * stroke), period].filter((edge, i, all) => edge !== all[i - 1]);
  return edges.slice(0, -1).map((from, i) => ({ stroke: strokeAt(cylinderAngle(from, delay, period), period), from, to: edges[i + 1] ?? period }));
}

/** 目盛りの文字の大きさ（ピクセル）。chart.tsx の FONT と同じ */
const FONT = 12;
/** クランクの中心から、下の端まで（断面図の mm）。行程が長ければ、クランクの腕の太さの半分と、すき間が入るところまで広げる（11.5） */
const BELOW = { least: 46, web: 11, gap: 2 } as const;
/** 気筒と気筒の間隔（mm）。広いところでは広げる */
const PITCH = { least: 84, most: 120 } as const;
/** 細長い気筒でも空ける、気筒と気筒の間隔（ピクセル）。番号と、燃えている印が入る幅 */
const CLOSEST = 26;
/** 公開した実験の形の、天井からクランクの下まで（mm）。248.2 mm を切り上げたもの。低い図では、この形のときの間隔より広げない（SHR-05） */
const USUAL = 250;
/** 一覧の 1 行の高さ（ピクセル） */
const ROW = { least: 12, most: 26 } as const;
/** 一覧だけのときの、1 行の高さの上限（ピクセル） */
const TALLEST = 56;
/** これより低ければ、行程の名前と軸の名前を省く（ピクセル） */
const LOW = 220;

/** 一覧の場所（ピクセル）。 */
export interface Chart {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly rowHeight: number;
  /** 軸に名前を書くか */
  readonly hasTitle: boolean;
}
/** 図の中の場所（ピクセル）。 */
export interface RowPlan {
  /** 断面図の 1 mm が、何ピクセルか */
  readonly scale: number;
  readonly pitch: number;
  /** 気筒の名前を書く所の上の端と、行の数。1 行なら番号だけ */
  readonly top: number;
  readonly lines: 1 | 2;
  /** クランクの中心の高さと、図の下の端 */
  readonly axis: number;
  readonly bottom: number;
  /** 気筒の真ん中の横の場所。1 番から順 */
  readonly centers: readonly number[];
  readonly chart: Chart | null;
}

/** 名前を書く所の高さ（ピクセル） */
const labelHeight = (lines: number): number => lines * (FONT + 3) + 3;

/** 図の大きさから、場所を決める。`isSmall` なら、一覧と行程の名前を省く。動いている間も、組み替えても、同じ大きさなら変わらない。 */
export function rowPlan({ chambers }: Engine, { highest, reach, thin }: Body, { width, height }: { readonly width: number; readonly height: number }, isSmall: boolean): RowPlan {
  const count = chambers.length;
  const isLow = height < LOW;
  const lines = isSmall || isLow ? 1 : 2;
  const footer = isLow ? FONT + 7 : 2 * FONT + 8;
  const rowHeight = Math.min(Math.max((height * 0.42 - footer) / count, ROW.least), ROW.most);
  const chartHeight = isSmall ? 0 : count * rowHeight + footer;
  const room = height - chartHeight - (isSmall ? 0 : 6);

  const label = labelHeight(lines);
  const below = Math.max(BELOW.least, reach + BELOW.web * thin + BELOW.gap);
  const tall = below - highest; // 天井からクランクの下まで（mm）
  const scale = Math.max(Math.min((room - label) / tall, width / (count * PITCH.least)), Math.min(0.01, (0.01 * USUAL) / tall));
  const closest = Math.min(CLOSEST, (PITCH.most * (room - label)) / USUAL);
  const pitch = Math.min(width / count, Math.max(PITCH.most * scale, closest));
  const top = Math.max((room - label - tall * scale) / 2, 0);
  const axis = top + label - highest * scale;
  return {
    scale,
    pitch,
    top,
    lines,
    axis,
    bottom: axis + below * scale,
    centers: chambers.map((_, i) => width / 2 + (i - (count - 1) / 2) * pitch),
    chart: isSmall ? null : { left: 22, right: width - 10, top: height - chartHeight, rowHeight, hasTitle: !isLow },
  };
}

/** 一覧だけの図（ロータリー、10.5）の場所。余った高さは、上下に分ける。 */
export function strokesPlan(rows: number, { width, height }: { readonly width: number; readonly height: number }, isSmall: boolean): Chart {
  const hasTitle = !isSmall && height >= LOW / 2;
  const footer = hasTitle ? 2 * FONT + 8 : FONT + 7;
  const rowHeight = Math.min(Math.max((height - footer - 4) / rows, ROW.least), TALLEST);
  return { left: 22, right: width - 10, top: Math.max((height - footer - rows * rowHeight) / 2, 4), rowHeight, hasTitle };
}
