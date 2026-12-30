import { type Chamber, type CylinderDefinition, cylinderAngle, type Engine, type State, valveAreaAt, type ValveName } from '../../engine';
import { SAMPLES } from '../../samples';

// ピストンのエンジンの断面図の形（docs/architecture.md 5.7・6.5・9.5・11.5）。長さは mm。原点はクランクの中心で、x は右、y は下が正。
//
// ピストン・コンロッド・クランクの位置と、すき間の高さは、定義の寸法と計算の値で決まる。
// 部品の厚みは模式で、内径 70 mm（1 気筒の見本のすべて）に合わせてある。どのエンジンも、内径が 70 mm になる割合で、拡大するか縮めて描く（AD-63）。

export type Vector = readonly [x: number, y: number];

/** 描く気筒の内径 */
const BORE = 70;
/** 公開した実験の、気筒の行程とコンロッド。内径を 70 mm にしたとき、どれもこの長さになる */
const USUAL = { stroke: 65, rod: 120 } as const;
/** クランクの中心から、下死点のコンロッドの上の軸まで。これより短ければ、部品の厚みを縮める */
const ROOM = 60;
/** コンロッドの上の軸から、ピストンの上の面まで */
const CROWN = 28;
/** 燃焼室の天井から、弁の上の端まで */
const VALVE_TOP = 52;
/** 標準のはずみ車の半径と、慣性 */
const FLYWHEEL = { radius: 78, inertia: SAMPLES['idle-1'].definition.crankshaft.inertia, smallest: 0.4, largest: 1.4 } as const;
/** おもりの、割合が 1 のときの半径。クランクのまわりのものと、バランサー軸 */
const COUNTERWEIGHT = 58;
const SHAFT_WEIGHT = 24;
/** 圧縮比の下限（3.2）。燃焼室の天井が、いちばん高くなる */
export const LOWEST_RATIO = 4;
/** クランクのピンのまわりの、腕の太さの半分 */
const WEB = 13;
/** 弁のいちばん大きい動き。揚程の無い定義で使う、模式の値 */
export const LIFT = 9;
/** 弁の形。下の面の真ん中を原点に描く */
export const VALVE = 'M-13 0h26l-9 -6h-3v-46h-2v46h-3z';
const MARGIN = 4;

/** 角度 `angle`（度。0 が上で、正転の向きに増える）へ、中心から `distance` のところ */
export function polar(angle: number, distance: number): Vector {
  const theta = (angle * Math.PI) / 180;
  return [distance * Math.sin(theta), -distance * Math.cos(theta)];
}

/** 動かしている間は変わらない形。 */
export interface Body {
  readonly halfBore: number;
  /** 公開した実験と、同じ形の気筒か。同じなら、図の文字の場所を変えない（SHR-05） */
  readonly isUsual: boolean;
  /** 部品の模式の厚みを縮める割合。ふつうは 1 */
  readonly thin: number;
  /** クランクの中心から、ピンまで */
  readonly reach: number;
  /** 燃焼室の天井と、シリンダーの下の端の y */
  readonly head: number;
  readonly skirt: number;
  /** 圧縮比がいちばん低いときの、燃焼室の天井の y。組み替えても変わらない */
  readonly highest: number;
  readonly flywheel: number;
  /** おもりの半径。無ければ 0 */
  readonly counterweight: number;
  readonly shaftWeight: number;
  /** 描く範囲の上と下の y。組み替えても変わらない */
  readonly top: number;
  readonly bottom: number;
}

/** 1 番の気筒と、往復する部品。この図は、ピストンのエンジンだけに使う */
function pistonOf({ definition, reciprocating }: Engine): { readonly cylinder: CylinderDefinition; readonly reciprocating: NonNullable<Engine['reciprocating']> } {
  const cylinder = 'cylinders' in definition ? definition.cylinders[0] : undefined;
  if (cylinder === undefined || reciprocating === null) throw new Error('ピストンのエンジンではありません');
  return { cylinder, reciprocating };
}
/** 気筒を拡大する割合と、部品の厚みを縮める割合。厚みは、コンロッドが短くて、クランクとピストンの間に部品が入らないときだけ縮める */
function sharesOf({ bore, stroke, rod }: CylinderDefinition): { readonly enlargement: number; readonly thin: number } {
  const enlargement = BORE / bore;
  return { enlargement, thin: Math.min(1, ((rod - stroke / 2) * enlargement) / ROOM) };
}

export function bodyOf(engine: Engine): Body {
  const { crankshaft, balancer } = engine.definition;
  const { cylinder } = pistonOf(engine);
  const { compressionRatio } = cylinder;
  const { enlargement, thin } = sharesOf(cylinder);
  const [bore, stroke, rod] = [cylinder.bore, cylinder.stroke, cylinder.rod].map((length) => length * enlargement) as [number, number, number];
  const headFor = (ratio: number): number => -(stroke / 2 + rod + CROWN * thin + stroke / (ratio - 1));
  const { radius, inertia, smallest, largest } = FLYWHEEL;
  const highest = headFor(LOWEST_RATIO);
  return {
    halfBore: bore / 2,
    // 並びに分けた気筒は、割り切れない小数で縮めてある
    isUsual: Math.abs(stroke - USUAL.stroke) < 1e-6 && Math.abs(rod - USUAL.rod) < 1e-6,
    thin,
    reach: stroke / 2,
    head: headFor(compressionRatio),
    skirt: -(rod - stroke / 2 - 18 * thin),
    highest,
    // 同じ厚みの円板なら、慣性は半径の 4 乗に比例する
    flywheel: radius * Math.min(Math.max((crankshaft.inertia / inertia) ** 0.25, smallest), largest),
    // おもりの面積を、割合に比例させる
    counterweight: COUNTERWEIGHT * Math.sqrt(balancer.counterweight),
    shaftWeight: SHAFT_WEIGHT * Math.sqrt(balancer.shaft),
    // 行程の短い気筒では、はずみ車が弁より上に、行程の長い気筒では、クランクがはずみ車より下に出る
    top: Math.min(highest - VALVE_TOP, -radius * largest) - MARGIN,
    bottom: Math.max(radius * largest, stroke / 2 + WEB) + MARGIN,
  };
}

/** ある瞬間の、1 つの気筒の、動く部品の位置。 */
export interface Pose {
  /** 気筒の角度 */
  readonly angle: number;
  /** クランクのピン */
  readonly pin: Vector;
  /** コンロッドの上の軸と、ピストンの上の面の y */
  readonly wrist: number;
  readonly crown: number;
  /** 弁の、下がった長さ */
  readonly intake: number;
  readonly exhaust: number;
}

export function poseOf(engine: Engine, state: State, cylinder = 0): Pose {
  const { chambers, valveTrain } = engine;
  const { cylinder: definition, reciprocating: { radius, pistonAt } } = pistonOf(engine);
  const { stroke, rod, compressionRatio } = definition;
  const chamber = chambers[cylinder] as Chamber;
  const angle = cylinderAngle(state.angle, chamber.delay, engine.period);
  const { enlargement, thin } = sharesOf(definition);
  const travel = pistonAt(angle).travel * 1000;
  /** 燃焼室の天井から、ピストンの上の面まで。模式の動きは、ここで止める */
  const room = (stroke / (compressionRatio - 1) + travel) * enlargement;
  /** ベルトのずれを計算するときは、定義の揚程で描く（9.5） */
  const liftOf = (valve: ValveName): number =>
    valveTrain === null ? Math.min((LIFT * valveAreaAt(chamber[valve], angle, engine.period)) / chamber[valve].area, room) : valveTrain.liftAt(valve, angle) * 1000 * enlargement;
  const wrist = -(radius * 1000 + rod - travel) * enlargement;
  return {
    angle,
    pin: polar(angle, radius * 1000 * enlargement),
    wrist,
    crown: wrist - CROWN * thin,
    intake: liftOf('intake'),
    exhaust: liftOf('exhaust'),
  };
}
