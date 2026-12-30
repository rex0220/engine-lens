import { type ControlKey, controlOf, type Controls, type Fields } from '../../engine';
import { CONTROL_KEYS } from '../../share/experiment';
import { type Difference, differencesOf, type Field, FIELDS, formOf, type Place, valueOf } from '../../share/fields';

// 自分のエンジンの、写した元と違う値（UI-08・BLD-06、docs/architecture.md 11.6）。写した元・自分の初めの値・いまの操作の 3 つを分ける。

/** 名前と気筒の ID は、見分けるためのもので、動きを変えないので、値に数えない */
const LABELS: readonly Place[] = ['name', 'cylinders.id'];
/** 始めからやり直さずに変えられる、操作の値か */
export const isControlField = ({ place }: Field): boolean => CONTROL_KEYS.some((key) => place === `start.${key}`);
/** 値の違い。操作の初めの値も入る */
export const valueDifferences = (origin: Fields, definition: Fields): readonly Difference[] => differencesOf(origin, definition).filter(({ field }) => !LABELS.includes(field.place));
/** 操作の値を、いまのものにした定義 */
export const withControls = (definition: Fields, controls: Controls): Fields => ({ ...definition, start: { ...(definition.start as Fields), ...controls } });

type Control = number | boolean;
export type OwnChange =
  /** 定義の値。`isStart` は、操作の初めの値だけが違い、いまの操作は写した元と同じ。`canRestore` は、「作る」に、戻す欄があるか */
  | { readonly kind: 'definition'; readonly isStart: boolean; readonly difference: Difference; readonly canRestore: boolean }
  /** いまの操作の値 */
  | { readonly kind: 'control'; readonly key: ControlKey; readonly field: Field; readonly before: Control; readonly now: Control }
  /** 燃料が違うので、写した元に無い操作。`instead` は、写した元の、対になる操作 */
  | { readonly kind: 'other'; readonly field: Field; readonly now: Control; readonly instead: { readonly field: Field; readonly before: unknown } };

/** 軽油と、ほかの燃料で、対になる操作。進角と噴射の時期は、同じ場所にある */
const PAIRS: Readonly<Partial<Record<ControlKey, ControlKey>>> = { throttle: 'amount', amount: 'throttle', spark: 'injection', injection: 'spark' };
const fieldOf = (key: ControlKey): Field => FIELDS.find(({ place }) => place === `start.${key}`) as Field;
/** 選び直すと、ほかの項目も替わる欄。「戻す」は無いが、「作る」で選び直せる */
const isChosen = ({ place }: Field): boolean => place === 'layout' || place === 'fuel';

/** `origin` は写した元の定義、`definition` は動いている定義、`controls` はいまの操作 */
export function ownChangesFrom(origin: Fields, definition: Fields, controls: Controls): readonly OwnChange[] {
  const differences = valueDifferences(origin, definition);
  const isOtherFuel = (formOf(origin).fuel === 'diesel') !== (formOf(definition).fuel === 'diesel');
  return [
    ...differences.filter(({ field }) => !isControlField(field)).map((difference): OwnChange => ({ kind: 'definition', isStart: false, difference, canRestore: difference.canRestore || isChosen(difference.field) })),
    ...CONTROL_KEYS.flatMap((key): readonly OwnChange[] => {
      const now = controlOf(controls, key);
      if (now === undefined) return [];
      const field = fieldOf(key);
      if (isOtherFuel && key !== 'load') {
        const instead = fieldOf(PAIRS[key] ?? key);
        return [{ kind: 'other', field, now, instead: { field: instead, before: valueOf(origin, instead) } }];
      }
      const before = valueOf(origin, field) as Control;
      if (now !== before) return [{ kind: 'control', key, field, before, now }];
      const difference = differences.find((each) => each.field === field);
      return difference === undefined ? [] : [{ kind: 'definition', isStart: true, difference, canRestore: difference.canRestore }];
    }),
  ];
}
