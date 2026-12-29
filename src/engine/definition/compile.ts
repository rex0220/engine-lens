import { type Piston, pistonAt } from '../crank';
import { crankAngle, mapCylinders, type PerCylinder } from '../cylinders';
import { DIESEL_OIL, type FuelProperties, GASOLINE, GASOLINE_WITH_OCTANE, type GasProperties, HYDROGEN_DIRECT, HYDROGEN_PORT, type Valve, WORKING_GAS } from '../gas';
import { dieselDelay, gasolineDelay, hydrogenDelay, type IgnitionDelay } from '../ignition';
import { crossingOf, flankOf, ROOM_DELAYS, roomShape, ROTARY_CYCLE, type RotarySize, type Rotor, rotorInertia, sweptOf } from '../rotary';
import { CYCLE, foldAngle, snapAngle, ZERO_CELSIUS } from '../units';
import { createValveTrain, type ValveTrain } from '../valves';
import type { CylinderDefinition, EngineDefinition, GasolineDefinition, PistonDefinition, RotaryDefinition, RotorDefinition, ValveDefinition } from './types';

/** ある角度での、作動室の形。角度はラジアンで微分する。 */
export interface Shape {
  /** 容積（m³）と、その微分（m³/rad）。圧力の差に掛けると、ガスのトルクになる */
  readonly volume: number;
  readonly volumeSlope: number;
  /** 熱の逃げる壁の面積（m²） */
  readonly wallArea: number;
  /** 往復する部品の慣性を、クランクから見た値（kg·m²）と、その微分の半分（kg·m²/rad） */
  readonly inertia: number;
  readonly inertiaHalfSlope: number;
}

/** 作動室。計算は、中が気筒かどうかを知らない（AD-10）。 */
export interface Chamber {
  /** 1 番の作動室からの、サイクルの遅れ（度）。どの角度も、この遅れを引いたもの（気筒の角度）で数える（AD-26） */
  readonly delay: number;
  readonly shapeAt: (angle: number) => Shape;
  readonly intake: Valve;
  /** 絞りを全開にしたときの、有効な面積（m²）。軽油には絞りが無いので null */
  readonly throttleArea: number | null;
  readonly exhaust: Valve;
}

/** ピストンのエンジンの、台を揺らす部品（PHY-08・PHY-10）。どの気筒も同じ。回転の計算には使わない（AD-21）。 */
export interface Reciprocating {
  /** 1 気筒の、往復する部品の質量（kg） */
  readonly mass: number;
  /** クランクの半径（m） */
  readonly radius: number;
  readonly pistonAt: (angle: number) => Piston;
  /** 釣り合いおもりと、バランサー軸の割合 */
  readonly counterweight: number;
  readonly shaft: number;
  /** 隣の気筒との間隔（m）。偶力に使う。仮の値（AD-30） */
  readonly spacing: number;
}

export type ValveEvent = 'intake-open' | 'intake-close' | 'exhaust-open' | 'exhaust-close';
/** 弁の開閉の角度（どちらも 0 以上 `engine.period` 未満）と、正転・逆転で通ったときのできごと。 */
export interface ValveStop {
  readonly cylinder: number;
  /** 気筒の角度と、それをクランクの角度に直したもの（AD-26） */
  readonly angle: number;
  readonly crank: number;
  readonly forward: ValveEvent;
  readonly backward: ValveEvent;
}

/** 検査を通ったエンジン。中まで凍結してあり、動かしている間は変わらない（DEF-05）。値は SI 単位（ENG-06）。 */
export interface Engine {
  readonly definition: EngineDefinition;
  /** 1 サイクルの長さ（出力軸の角度、度）。4 分の 1 が 1 行程。ピストンは 720、ロータリーは 1,080（AD-52） */
  readonly period: number;
  /** はずみ車とクランクの慣性（kg·m²）。ロータリーでは、ローターのぶんを含む（PHY-19） */
  readonly inertia: number;
  readonly friction: number;
  readonly frictionPerSpeed: number;
  /** 作動ガスと壁の性質。水素では、気体定数を成分から求め直す（`propertiesOf()`） */
  readonly gas: GasProperties;
  readonly fuel: FuelProperties;
  /** 着火の遅れの式。水素では、熱い所での着火の遅れ。自然着火を計算しない定義なら null（SHR-05） */
  readonly ignitionDelay: IgnitionDelay | null;
  readonly chambers: PerCylinder<Chamber>;
  /** すべての気筒の、弁の開閉 */
  readonly valveStops: readonly ValveStop[];
  /** 弁とピストンの位置と、当たる角度（PHY-17）。定義に `belt` が無ければ null（SHR-05） */
  readonly valveTrain: ValveTrain | null;
  /** ピストンのエンジンだけ。ロータリーなら null */
  readonly reciprocating: Reciprocating | null;
  /** ロータリーだけ。ピストンのエンジンなら null（AD-53） */
  readonly rotor: Rotor | null;
}

const MM = 1e-3;
/** 1 mm² は何 m² か */
export const MM2 = 1e-6;
/** 気筒の間隔の、内径に対する割合。内径 70 mm で 80 mm。仮の値（AD-30） */
const SPACING = 8 / 7;

/** ベルトの歯 1 つぶんのずれ（クランクの角度、度）。クランク側の歯車を 24 枚とした、仮の値（要件 0 章の「コマ」） */
export const TOOTH = 15;

/** 弁の角度は格子にそろえ、流れの計算と、できごとの角度の両方で使う（AD-14）。`shift` は、ベルトのずれで遅れる角度（PHY-16）。 */
const compileValve = ({ open, close, area }: ValveDefinition, shift: number): Valve =>
  Object.freeze({ open: snapAngle(open + shift), close: snapAngle(close + shift), area: area * MM2, crossing: null });

const radiusOf = ({ stroke }: CylinderDefinition): number => (stroke * MM) / 2;

function cylinderShape(cylinder: CylinderDefinition): (angle: number) => Shape {
  const bore = cylinder.bore * MM;
  const radius = radiusOf(cylinder);
  const rod = cylinder.rod * MM;
  const area = (Math.PI * bore ** 2) / 4;
  const clearance = (area * 2 * radius) / (cylinder.compressionRatio - 1);
  const mass = cylinder.reciprocatingMass;
  return (angle) => {
    const { travel, slope, curve } = pistonAt(radius, rod, angle);
    return {
      volume: clearance + area * travel,
      volumeSlope: area * slope,
      wallArea: 2 * area + Math.PI * bore * travel,
      inertia: mass * slope * slope,
      inertiaHalfSlope: mass * slope * curve,
    };
  };
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const inner of Object.values(value)) deepFreeze(inner);
    Object.freeze(value);
  }
  return value;
}

/** 軽油を噴くエンジンか */
export const isDiesel = ({ definition }: Engine): boolean => definition.fuel === 'diesel';
/** 水素のエンジンか */
export const isHydrogen = ({ definition }: Engine): boolean => definition.fuel === 'hydrogen';

/** 書いてあれば、オクタン価。ロータリーには書けない（DEF-12） */
const octaneOf = (definition: GasolineDefinition | RotaryDefinition): number | null => ('rotor' in definition ? null : (definition.octane ?? null));
function fuelOf(definition: EngineDefinition): FuelProperties {
  if (definition.fuel === 'diesel') return DIESEL_OIL;
  if (definition.fuel === 'hydrogen') return definition.supply === 'port' ? HYDROGEN_PORT : HYDROGEN_DIRECT;
  return octaneOf(definition) === null ? GASOLINE : GASOLINE_WITH_OCTANE;
}
function ignitionDelayOf(definition: EngineDefinition): IgnitionDelay | null {
  if (definition.fuel === 'diesel') return dieselDelay;
  if (definition.fuel === 'hydrogen') return hydrogenDelay(definition.hotSpot + ZERO_CELSIUS);
  const octane = octaneOf(definition);
  return octane === null ? null : gasolineDelay(octane);
}

/** 作動室と、それを動かす部品。ピストンとロータリーで違うのは、ここだけ。 */
type Parts = Pick<Engine, 'period' | 'chambers' | 'valveTrain' | 'reciprocating' | 'rotor'>;

/** 気筒は、遅れのほかは同じもの（6.3）。 */
function pistonParts(definition: PistonDefinition): Parts {
  const [cylinder, ...others] = definition.cylinders;
  if (cylinder === undefined) throw new Error('気筒がありません');
  const belt = definition.fuel === 'gasoline' ? (definition.belt ?? null) : null;
  const shift = belt === null ? 0 : belt.slip * TOOTH;
  const intake = compileValve(definition.intake, shift);
  const exhaust = compileValve(definition.exhaust, shift);
  const radius = radiusOf(cylinder);
  const pistonOf = (angle: number): Piston => pistonAt(radius, cylinder.rod * MM, angle);
  const throttleArea = definition.fuel === 'diesel' ? null : definition.intake.throttleArea * MM2;
  return {
    period: CYCLE,
    chambers: mapCylinders([cylinder, ...others], (each): Chamber => ({ delay: each.delay, shapeAt: cylinderShape(each), intake, throttleArea, exhaust })),
    valveTrain: belt === null ? null : createValveTrain({
      valves: { intake, exhaust },
      lift: belt.lift * MM,
      gap: (cylinder.stroke * MM) / (cylinder.compressionRatio - 1),
      travelAt: (angle) => pistonOf(angle).travel,
    }),
    reciprocating: {
      mass: cylinder.reciprocatingMass,
      radius,
      pistonAt: pistonOf,
      spacing: cylinder.bore * MM * SPACING,
      ...definition.balancer,
    },
    rotor: null,
  };
}

/** ハウジングとローターの大きさ。定義の検査（parse.ts）も、同じ値で調べる */
export const rotarySizeOf = ({ eccentricity, radius, width }: Omit<RotorDefinition, 'compressionRatio' | 'mass'>): RotarySize => ({ eccentricity: eccentricity * MM, radius: radius * MM, width: width * MM });

/** 3 つの部屋は、遅れのほかは同じもの（10.3）。 */
function rotaryParts({ rotor, balancer: { counterweight }, intake, exhaust }: RotaryDefinition): Parts {
  const { compressionRatio, mass } = rotor;
  const size = rotarySizeOf(rotor);
  const flank = flankOf(size, compressionRatio);
  if (flank === null) throw new Error('ローターの横腹が、へこんでいます');
  const room = roomShape(size, flank, compressionRatio);
  const port = compileValve(exhaust, 0);
  const chamber: Omit<Chamber, 'delay'> = {
    // 往復する部品は無い。ローターの慣性は、角度によらないので、はずみ車に足す
    shapeAt: (angle) => ({ ...room(angle), inertia: 0, inertiaHalfSlope: 0 }),
    intake: compileValve(intake, 0),
    throttleArea: intake.throttleArea * MM2,
    exhaust: Object.freeze({ ...port, crossing: crossingOf(port.open, port.close) }),
  };
  return {
    period: ROTARY_CYCLE,
    chambers: mapCylinders(ROOM_DELAYS, (delay): Chamber => ({ delay, ...chamber })),
    valveTrain: null,
    reciprocating: null,
    rotor: { ...size, flank, swept: sweptOf(size), mass, counterweight },
  };
}

/** 検査を通った定義から、エンジンを作る。 */
export function compileEngine(definition: EngineDefinition): Engine {
  const parts = 'rotor' in definition ? rotaryParts(definition) : pistonParts(definition);
  const { period, chambers, rotor } = parts;
  const [{ intake, exhaust }] = chambers;
  // 1 サイクルの長さを足し引きすると、最後の桁が格子の数からずれる。丸め直して、同じ角度の停留点が分かれないようにする（2dC-02）
  const stopAt = (angle: number): number => snapAngle(foldAngle(angle, period));
  const valveStops = [
    { angle: stopAt(intake.open), forward: 'intake-open', backward: 'intake-close' },
    { angle: stopAt(intake.close), forward: 'intake-close', backward: 'intake-open' },
    { angle: stopAt(exhaust.open), forward: 'exhaust-open', backward: 'exhaust-close' },
    { angle: stopAt(exhaust.close), forward: 'exhaust-close', backward: 'exhaust-open' },
  ] as const;
  const { crankshaft } = definition;
  return deepFreeze({
    definition,
    ...crankshaft,
    inertia: rotor === null ? crankshaft.inertia : crankshaft.inertia + rotorInertia(rotor, rotor.mass),
    gas: definition.fuel === 'diesel' ? { ...WORKING_GAS, wallTemperature: definition.wallTemperature + ZERO_CELSIUS } : WORKING_GAS,
    fuel: fuelOf(definition),
    ignitionDelay: ignitionDelayOf(definition),
    ...parts,
    valveStops: chambers.flatMap(({ delay }, index) => valveStops.map((stop) => ({ cylinder: index, crank: crankAngle(stop.angle, delay, period), ...stop }))),
  } satisfies Engine);
}
