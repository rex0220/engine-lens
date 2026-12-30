import { type CylinderDefinition, type Fields, isFields, type ValveDefinition } from '../engine';

// 気筒の並び（DEF-09・DEF-10・DEF-17、docs/architecture.md 6.4・10.4、AD-28）。
// 共有 URL に名前が入るので、公開した後は、表も分け方も変えない（SHR-01）。別の比べ方を足すときは、別の名前にする。

/**
 * `delays` は、1 番の気筒からの、サイクルの遅れ（度）。1 番から順。
 * `scale` は、1 気筒のときに対する寸法の割合で、気筒の数の 3 乗根の逆数。計算すると、最後の桁がブラウザーによって違いうるので、数を書く。
 */
export const LAYOUTS = {
  '1': { delays: [0], scale: 1 },
  '2-360': { delays: [0, 360], scale: 0.7937005259840998 },
  '2-180': { delays: [0, 180], scale: 0.7937005259840998 },
  '4': { delays: [0, 540, 180, 360], scale: 0.6299605249474366 },
  '6': { delays: [0, 480, 240, 600, 120, 360], scale: 0.5503212081491045 },
} as const satisfies Readonly<Record<string, { readonly delays: readonly number[]; readonly scale: number }>>;
/** ピストンの並び */
export type PistonLayout = keyof typeof LAYOUTS;
/** ロータリー。気筒を分けるのではなく、形そのものを替えるので、上の表には無い（10.4） */
export const ROTARY = 'rotary';
export type LayoutId = PistonLayout | typeof ROTARY;
/** 並べる順。`Object.keys()` では、`4` と `6` が先に来る */
export const PISTON_LAYOUTS = ['1', '2-360', '2-180', '4', '6'] as const satisfies readonly PistonLayout[];
export const LAYOUT_IDS = [...PISTON_LAYOUTS, ROTARY] as const satisfies readonly LayoutId[];
export const isLayoutId = (value: string): value is LayoutId => LAYOUT_IDS.some((each) => each === value);
/** どちらもピストンか、どちらもロータリーか */
export const isSameShape = (one: LayoutId, other: LayoutId): boolean => (one === ROTARY) === (other === ROTARY);

/** 作りかけの定義の、いまの並び。形が分からないか、動かせる並びでなければ `undefined`（11.4） */
export function layoutOf(json: Fields): LayoutId | undefined {
  const { cylinders, rotor } = json;
  const [hasCylinders, hasRotor] = [Object.hasOwn(json, 'cylinders'), Object.hasOwn(json, 'rotor')];
  if (hasCylinders && hasRotor) return undefined;
  if (hasRotor) return isFields(rotor) ? ROTARY : undefined;
  if (!Array.isArray(cylinders)) return undefined;
  const delays = cylinders.map((each: unknown) => (isFields(each) ? each.delay : undefined));
  return PISTON_LAYOUTS.find((id) => LAYOUTS[id].delays.length === delays.length && LAYOUTS[id].delays.every((delay, i) => delay === delays[i]));
}

/** 気筒に分けると変わるところ */
interface Divided {
  readonly cylinders: readonly CylinderDefinition[];
  /** 軽油の定義には、絞りが無い */
  readonly intake: ValveDefinition & { readonly throttleArea?: number };
  readonly exhaust: ValveDefinition;
}

/**
 * 1 気筒の定義を、同じ形の気筒に等しく分ける。総排気量、往復する部品の質量の合計、絞りの面積の合計は変わらない（DEF-10）。
 * 弁の面積は、内径と同じ割合で縮むので、合計は増える。圧縮比、弁の時期、摩擦、はずみ車、おもりの割合は変えない。
 */
export function divide<T extends Divided>(definition: T, layout: PistonLayout): T {
  const { delays, scale } = LAYOUTS[layout];
  const { intake, exhaust, cylinders } = definition;
  const area = scale * scale;
  return {
    ...definition,
    cylinders: cylinders.flatMap((cylinder) =>
      delays.map((delay, i) => ({
        ...cylinder,
        id: String(i + 1),
        delay,
        bore: cylinder.bore * scale,
        stroke: cylinder.stroke * scale,
        rod: cylinder.rod * scale,
        reciprocatingMass: cylinder.reciprocatingMass / delays.length,
      })),
    ),
    intake: { ...intake, area: intake.area * area, ...(intake.throttleArea === undefined ? {} : { throttleArea: intake.throttleArea / delays.length }) },
    exhaust: { ...exhaust, area: exhaust.area * area },
  };
}
