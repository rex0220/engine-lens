import { type Diagnostic, type Fields, type FuelName, FUELS, isFields, MAX_CYLINDERS, type Path, STARTS, SUPPLIES, writePath } from '../engine';
import { layoutOf } from './layout';

// 「作る」の部品と欄（BLD-02、docs/architecture.md 11.3）。欄、検査の結果の場所の名前、共有 URL の `own` を、どれもこの表から作る。
// `json` は、どれも作りかけの定義で、壊れていてもよい。名前は `src/text/`、範囲は `limitsOf()` が決める。

/** 書き方。`share` は % で見せる割合、`switch` は入り切り、`layout` は気筒の並び、`ids` は気筒ごとの ID */
export type FieldKind = 'text' | 'number' | 'share' | 'choice' | 'switch' | 'layout' | 'ids';
interface FieldSpec {
  /** JSON の場所。`cylinders` の下は、全気筒に同時に書く */
  readonly place: string;
  /** 共有 URL の `own` に書く名前（11.7）。公開した後は、名前も、この表の順も変えない（SHR-01） */
  readonly own: string;
  readonly kind: FieldKind;
  readonly choices?: readonly string[];
  /** 片方の形にだけある */
  readonly shape?: 'piston' | 'rotary';
  /** その燃料にだけある */
  readonly fuels?: readonly FuelName[];
  /** 書かなくてもよい項目。1 気筒のガソリンだけで使え、消すときは、この項目をまるごと消す */
  readonly optional?: 'octane' | 'belt';
  /** 場所が同じでも、形か、火の付け方（火花か噴射）が違えば、別のもの（3bR-07） */
  readonly differsBy?: 'shape' | 'ignition';
}
const SPARKED: readonly FuelName[] = ['gasoline', 'hydrogen'];
const TABLE = [
  { place: 'name', own: 'name', kind: 'text' },
  { place: 'fuel', own: 'fuel', kind: 'choice', choices: FUELS },
  { place: 'crankshaft.inertia', own: 'inertia', kind: 'number' },
  { place: 'crankshaft.friction', own: 'friction', kind: 'number' },
  { place: 'crankshaft.frictionPerSpeed', own: 'drag', kind: 'number' },
  { place: 'balancer.counterweight', own: 'weight', kind: 'share', differsBy: 'shape' },
  { place: 'balancer.shaft', own: 'shaft', kind: 'share' },
  { place: 'layout', own: 'layout', kind: 'layout' }, // 気筒の数と `delay`。ロータリーなら `rotor` があること
  { place: 'cylinders.bore', own: 'bore', kind: 'number', shape: 'piston' },
  { place: 'cylinders.stroke', own: 'stroke', kind: 'number', shape: 'piston' },
  { place: 'cylinders.rod', own: 'rod', kind: 'number', shape: 'piston' },
  { place: 'cylinders.compressionRatio', own: 'ratio', kind: 'number', shape: 'piston' },
  { place: 'cylinders.reciprocatingMass', own: 'mass', kind: 'number', shape: 'piston', differsBy: 'shape' },
  { place: 'cylinders.id', own: 'ids', kind: 'ids', shape: 'piston' },
  { place: 'rotor.eccentricity', own: 'eccentricity', kind: 'number', shape: 'rotary' },
  { place: 'rotor.radius', own: 'radius', kind: 'number', shape: 'rotary' },
  { place: 'rotor.width', own: 'width', kind: 'number', shape: 'rotary' },
  { place: 'rotor.compressionRatio', own: 'ratio', kind: 'number', shape: 'rotary' },
  { place: 'rotor.mass', own: 'mass', kind: 'number', shape: 'rotary', differsBy: 'shape' },
  { place: 'intake.open', own: 'iopen', kind: 'number', differsBy: 'shape' },
  { place: 'intake.close', own: 'iclose', kind: 'number', differsBy: 'shape' },
  { place: 'intake.area', own: 'iarea', kind: 'number', differsBy: 'shape' },
  { place: 'intake.throttleArea', own: 'ithrottle', kind: 'number', fuels: SPARKED, differsBy: 'shape' },
  { place: 'exhaust.open', own: 'eopen', kind: 'number', differsBy: 'shape' },
  { place: 'exhaust.close', own: 'eclose', kind: 'number', differsBy: 'shape' },
  { place: 'exhaust.area', own: 'earea', kind: 'number', differsBy: 'shape' },
  { place: 'octane', own: 'octane', kind: 'number', fuels: ['gasoline'], optional: 'octane' },
  { place: 'belt.slip', own: 'slip', kind: 'number', fuels: ['gasoline'], optional: 'belt' },
  { place: 'belt.lift', own: 'lift', kind: 'number', fuels: ['gasoline'], optional: 'belt' },
  { place: 'wallTemperature', own: 'wall', kind: 'number', fuels: ['diesel'] },
  { place: 'supply', own: 'supply', kind: 'choice', choices: SUPPLIES, fuels: ['hydrogen'] },
  { place: 'hotSpot', own: 'spot', kind: 'number', fuels: ['hydrogen'] },
  { place: 'start.from', own: 'from', kind: 'choice', choices: STARTS },
  { place: 'start.rpm', own: 'rpm', kind: 'number' },
  { place: 'start.throttle', own: 'throttle', kind: 'share', fuels: SPARKED },
  { place: 'start.amount', own: 'amount', kind: 'share', fuels: ['diesel'] },
  { place: 'start.load', own: 'load', kind: 'number' },
  { place: 'start.advance', own: 'advance', kind: 'number', differsBy: 'ignition' },
  { place: 'start.spark', own: 'spark', kind: 'switch', fuels: SPARKED },
  { place: 'start.injection', own: 'injection', kind: 'switch', fuels: ['diesel'] },
] as const satisfies readonly FieldSpec[];

export type Place = (typeof TABLE)[number]['place'];
export interface Field extends FieldSpec {
  readonly place: Place;
}
/** すべての欄。共有 URL に書く順 */
export const FIELDS: readonly Field[] = TABLE;

/** 部品と、欄を並べる順 */
export const PARTS = {
  whole: ['name', 'layout', 'fuel'],
  cylinder: ['cylinders.bore', 'cylinders.stroke', 'cylinders.rod', 'cylinders.compressionRatio', 'cylinders.reciprocatingMass', 'cylinders.id'],
  rotor: ['rotor.eccentricity', 'rotor.radius', 'rotor.width', 'rotor.compressionRatio', 'rotor.mass'],
  crank: ['crankshaft.inertia', 'crankshaft.friction', 'crankshaft.frictionPerSpeed', 'balancer.counterweight', 'balancer.shaft'],
  intake: ['intake.open', 'intake.close', 'intake.area', 'intake.throttleArea'],
  exhaust: ['exhaust.open', 'exhaust.close', 'exhaust.area'],
  extra: ['octane', 'belt.slip', 'belt.lift', 'wallTemperature', 'supply', 'hotSpot'],
  start: ['start.from', 'start.rpm', 'start.throttle', 'start.amount', 'start.load', 'start.advance', 'start.spark', 'start.injection'],
} as const satisfies Readonly<Record<string, readonly Place[]>>;
export type PartKey = keyof typeof PARTS;
export const PART_KEYS = Object.keys(PARTS) as readonly PartKey[];
/** 欄の入っている部品 */
export const partOf = (place: Place): PartKey => PART_KEYS.find((key) => (PARTS[key] as readonly Place[]).includes(place)) as PartKey;
const fieldOf = (place: Place): Field => FIELDS.find((field) => field.place === place) as Field;

/** どの欄があるかと、欄の名前を決めるもの */
export interface Form {
  readonly isRotary: boolean;
  /** 知らない燃料は、`parseEngine()` と同じく、ガソリンとして扱う */
  readonly fuel: FuelName;
  readonly isSingle: boolean;
}
export const formOf = ({ cylinders, rotor, fuel }: Fields): Form => ({
  isRotary: rotor !== undefined && cylinders === undefined,
  fuel: FUELS.find((each) => each === fuel) ?? 'gasoline',
  isSingle: Array.isArray(cylinders) && cylinders.length === 1,
});
/** その形と燃料に、その欄があるか。`optional` の欄は、書いていなくても「ある」 */
const isIn = ({ shape, fuels, optional }: Field, { isRotary, fuel, isSingle }: Form): boolean =>
  (shape === undefined || (shape === 'rotary') === isRotary) && (fuels === undefined || fuels.includes(fuel)) && (optional === undefined || isSingle);
/** 書かなくてもよい項目が、書いてあるか */
const isWritten = ({ optional }: Field, json: Fields): boolean => optional !== undefined && json[optional] !== undefined;
/** その定義に書く欄。`optional` の欄は、書いてあるときだけ */
export const fieldsIn = (json: Fields): readonly Field[] => {
  const form = formOf(json);
  return FIELDS.filter((field) => isIn(field, form) && (field.optional === undefined || isWritten(field, json)));
};

/** 欄の、JSON の場所。気筒の値は、`cylinder`（0 から数える）のもの。並びには、1 つの場所が無い */
export const pathOf = (place: Exclude<Place, 'layout'>, cylinder = 0): Path => {
  const [section, key] = place.split('.') as [string, string | undefined];
  if (section === 'cylinders') return [section, cylinder, key as string];
  return key === undefined ? [section] : [section, key];
};
/** 欄の値。気筒の値は、`cylinder` のもの。無ければ `undefined` */
export const valueOf = (json: Fields, { place }: Field, cylinder = 0): unknown =>
  place === 'layout' ? layoutOf(json) : pathOf(place, cylinder).reduce<unknown>((value, key) => ((isFields(value) || Array.isArray(value)) && Object.hasOwn(value, key) ? (value as Fields)[key] : undefined), json);

/** 部品と、いま出す欄 */
export interface Part {
  readonly key: PartKey;
  readonly fields: readonly Field[];
}
/** その欄の入っている部品が、欄を出せる形をしているか */
function isReadable({ place, optional }: Field, json: Fields): boolean {
  if (optional !== undefined || !place.includes('.')) return true;
  const [section = ''] = place.split('.');
  const holder = json[section];
  return section === 'cylinders' ? Array.isArray(holder) && holder.length > 0 && holder.length <= MAX_CYLINDERS && holder.every(isFields) : isFields(holder);
}
/** 欄を出せる部品（11.4）。壊れている部品は出さない。「全体」は、いつも出す。`optional` の欄は、使えるか、書いてあるとき */
export function partsOf(json: Fields): readonly Part[] {
  const form = formOf(json);
  const isShown = (field: Field): boolean => (isIn(field, form) || isWritten(field, json)) && isReadable(field, json);
  return PART_KEYS.map((key) => ({ key, fields: PARTS[key].map(fieldOf).filter(isShown) })).filter(({ fields }) => fields.length > 0);
}

/** 検査の結果の場所にあたる、部品と欄。部品の全体のことなら、欄は null。`cylinder` は、気筒ごとの値のときだけ */
export interface Spot {
  readonly part: PartKey;
  readonly field: Field | null;
  readonly cylinder: number | null;
}
/** 部品にまとめた、JSON の項目 */
const SECTIONS: ReadonlyMap<string, PartKey> = new Map<string, PartKey>([['crankshaft', 'crank'], ['balancer', 'crank'], ['intake', 'intake'], ['exhaust', 'exhaust'], ['belt', 'extra'], ['start', 'start']]);
/** 知らせの場所を、部品と欄にする。欄にも部品にも無い場所（知らない項目、形式、版、全体）なら null */
export function spotOf(diagnostic: Diagnostic): Spot | null {
  const { where } = diagnostic;
  const [section, index, key] = where;
  const at = (part: PartKey, field: Field | null = null, cylinder: number | null = null): Spot => ({ part, field, cylinder });
  if (section === 'cylinders' || section === 'rotor') {
    // 形はあって、値が合わないもの
    if (diagnostic.code === 'unsupported' && diagnostic.reason !== 'layout') return at(section === 'rotor' ? 'rotor' : 'cylinder');
    if (diagnostic.code === 'rebuild-mass') return at('cylinder', fieldOf('cylinders.reciprocatingMass'));
    // 気筒かローターの全体が無いか、形が違うものと、気筒の数と遅れ。並びを選び直すと直る
    if (where.length === 1 || (section === 'cylinders' && (where.length === 2 || key === 'delay'))) return at('whole', fieldOf('layout'));
  }
  const cylinder = section === 'cylinders' && typeof index === 'number' ? index : null;
  const place = cylinder === null ? writePath(where) : `cylinders.${key}`;
  const field = FIELDS.find((each) => each.place === place && each.place !== 'layout'); // `layout` という名前の項目は、知らない項目
  if (field !== undefined) return at(partOf(field.place), field, cylinder);
  const part = SECTIONS.get(place);
  return part === undefined ? null : at(part);
}

/** 写した元といまの、欄の意味での違い（UI-08、3bR-07）。`before`・`now` が `undefined` なら、その値は無い */
export interface Difference {
  readonly field: Field;
  /** `field` の名前を決めるもの。いまの定義に無い欄なら、写した元のもの */
  readonly form: Form;
  /** 気筒の ID なら、何番目か */
  readonly cylinder: number | null;
  readonly before: unknown;
  readonly now: unknown;
  /** 「戻す」を出すか。写した元にもいまにも、同じ意味の欄があるとき。`optional` のものは、写した元に無ければ、項目を消す */
  readonly canRestore: boolean;
}
/** 同じものとみなすための名前。写した元といまで同じなら、比べる */
const meaningOf = ({ own, differsBy }: Field, { isRotary, fuel }: Form): string => {
  if (differsBy === 'shape') return `${own} ${isRotary ? 'rotary' : 'piston'}`;
  return differsBy === 'ignition' ? `${own} ${fuel === 'diesel' ? 'injection' : 'spark'}` : own;
};
/** `-0` は、検査が 0 にそろえるので、0 と同じ */
const isSame = (one: unknown, other: unknown): boolean => one === other || (typeof one === 'object' && typeof other === 'object' && JSON.stringify(one) === JSON.stringify(other));
/** 名前・並び・燃料は、選び直すとほかの項目も替わるので、「戻す」を出さない */
const CHOSEN: readonly Place[] = ['name', 'layout', 'fuel'];
/** 2 気筒以上とロータリーで、値が 1 つに決まる欄（DEF-11） */
const FIXED: readonly Place[] = ['start.from', 'balancer.shaft'];
/** 値が 1 つに決まる欄か。気筒の数が分からなければ、決めつけない */
export const isFixed = ({ cylinders, rotor }: Fields, { place }: Field): boolean =>
  FIXED.includes(place) && (cylinders === undefined ? rotor !== undefined : rotor === undefined && Array.isArray(cylinders) && cylinders.length > 1);

/** 比べる値 1 つ。`cylinder` は、気筒の ID なら、何番目か */
interface Item extends Pick<Difference, 'field' | 'form' | 'cylinder'> {
  readonly value: unknown;
}
/** その定義の、比べる値。鍵は、同じものとみなすための名前 */
function itemsOf(json: Fields): ReadonlyMap<string, Item> {
  const form = formOf(json);
  const count = Array.isArray(json.cylinders) ? Math.min(json.cylinders.length, MAX_CYLINDERS) : 0;
  return new Map(FIELDS.filter((field) => isIn(field, form)).flatMap((field) => {
    const cylinders: readonly (number | null)[] = field.kind === 'ids' ? Array.from({ length: count }, (_, i) => i) : [null];
    return cylinders.map((cylinder) => [`${meaningOf(field, form)} ${cylinder ?? ''}`, { field, form, cylinder, value: valueOf(json, field, cylinder ?? 0) }] as const);
  }));
}
/** 写した元と違う値。表の順で、いまの定義に無い欄は後ろ */
export function differencesOf(before: Fields, now: Fields): readonly Difference[] {
  const [was, is] = [itemsOf(before), itemsOf(now)];
  const inNow = [...is].map(([meaning, { value, ...item }]): Difference => {
    const old = was.get(meaning)?.value;
    const { field, form } = item;
    const isChoosable = !CHOSEN.includes(field.place) && (form.isSingle || !FIXED.includes(field.place));
    return { ...item, before: old, now: value, canRestore: isChoosable && (old !== undefined || field.optional !== undefined) };
  });
  const onlyBefore = [...was].filter(([meaning]) => !is.has(meaning)).map(([, { value, ...item }]): Difference => ({ ...item, before: value, now: undefined, canRestore: false }));
  return [...inNow, ...onlyBefore].filter((each) => !isSame(each.before, each.now));
}
