import type { Engine, Fields } from '../../engine';
import type { Origin } from '../../share/experiment';
import { type Difference, type Field, FIELDS, formOf, type Place } from '../../share/fields';
import type { PlayerHandle } from '../hooks/use-player';
import type { Outcome } from '../model/compare';
import { isControlField, valueDifferences, withControls } from '../model/own-changes';
import type { Trial } from '../model/trials';
import { volumesOf } from '../model/volumes';
import { type CompareRow, CompareTable } from './ComparePanel';
import { cc, differenceName, fullText, originName, type Words } from './words';

/** 1 気筒ぶんで書いてある値のうち、合計と取り違えやすいもの */
const PER_CYLINDER: readonly Place[] = ['cylinders.reciprocatingMass', 'intake.area', 'intake.throttleArea', 'exhaust.area'];
const MASS = FIELDS.find(({ place }) => place === 'cylinders.reciprocatingMass') as Field;

/** いちばん上に足す行: 排気量と、違う値（3bB-04） */
function valueRows(before: Pick<Trial, 'engine' | 'outcome'>, after: Pick<Trial, 'engine' | 'outcome'>, words: Words): readonly CompareRow[] {
  const { t: { ownCompare: t }, text: { settings: s } } = words;
  const engines: readonly Engine[] = [before.engine, after.engine];
  const [was, is] = [before, after].map(({ engine }) => engine.definition as unknown as Fields) as [Fields, Fields];
  const [one, other] = [before, after].map(({ engine }) => volumesOf(engine)) as [ReturnType<typeof volumesOf>, ReturnType<typeof volumesOf>];
  const hasRotary = engines.some(({ rotor }) => rotor !== null);
  const isOtherShape = formOf(was).isRotary !== formOf(is).isRotary;
  const hasMulti = engines.some(({ rotor, chambers }) => rotor === null && chambers.length > 1);
  const { displacements } = t;
  /** 値の行。`json` は、その値の入っている定義 */
  const rowOf = (name: string, field: Field, values: readonly [unknown, unknown]): CompareRow => [name, fullText(words, field, values[0], was), fullText(words, field, values[1], is)];

  const nameOf = (difference: Difference): string => {
    const { field, form } = difference;
    const name = differenceName(words, difference, isOtherShape);
    if (isControlField(field)) return s.start(name);
    return hasMulti && !form.isRotary && PER_CYLINDER.includes(field.place) ? t.each(name) : name;
  };
  const totals = [before.outcome.settings.mass, after.outcome.settings.mass] as const;
  /** 終わりの操作の値。燃料が違って、片方にしか無いものは、初めの値から変えたときだけ */
  const isMoved = ({ controls }: Outcome, definition: Fields, { place }: Field): boolean => {
    const key = place.slice('start.'.length);
    return (controls as unknown as Fields)[key] !== (definition.start as Fields)[key];
  };
  const ends = valueDifferences(withControls(was, before.outcome.controls), withControls(is, after.outcome.controls)).filter(
    ({ field, before: old, now }) => isControlField(field) && (old !== undefined || isMoved(after.outcome, is, field)) && (now !== undefined || isMoved(before.outcome, was, field)),
  );
  return [
    [displacements[hasRotary ? 'either' : 'one'], cc(one.one), cc(other.one)],
    [displacements[hasRotary ? 'turns' : 'all'], cc(one.turns), cc(other.turns)],
    ...valueDifferences(was, is).map((difference) => rowOf(nameOf(difference), difference.field, [difference.before, difference.now])),
    ...(hasMulti && !hasRotary && totals[0] !== totals[1] ? [rowOf(s.total(s.names.mass), MASS, totals)] : []),
    ...ends.map((difference) => rowOf(s.end(differenceName(words, difference, false)), difference.field, [difference.before, difference.now])),
  ];
}

interface OwnCompareProps extends Pick<PlayerHandle, 'player' | 'comparer'> {
  readonly origin: Origin;
  /** 写した元を動かした結果。まだ動かしていなければ null */
  readonly trial: Trial | null;
  readonly words: Words;
}
/** 自分のエンジンの「前と後」。「前」は、写した元を動かした最後の結果（AD-64、11.6） */
export function OwnCompare({ player: { engine }, comparer, origin, trial, words }: OwnCompareProps) {
  if (trial === null) return <p className="text-xs text-muted">{words.t.ownCompare.none(originName(words, origin))}</p>;
  const { outcome } = comparer;
  return <CompareTable both={[trial.outcome, outcome]} values={valueRows(trial, { engine, outcome }, words)} omitted={words.t.ownCompare.omitted} text={words.text} />;
}
