import { LEAST_BACKFIRE } from '../../explain';
import { isSameShape, ROTARY } from '../../share/layout';
import { clearanceText, cycleName, delayWords, nameSetting, type Text, writeSetting } from '../../text';
import { degrees, fineDegrees, finePressure, fixed, force, grams, mass, percent, pressure, progress, speed, strength } from '../../text/format';
import type { ExperimentHandle } from '../hooks/use-experiment';
import { type Comparer, differencesBetween, type Outcome } from '../model/compare';

/** 速さが 0 になったところ。 */
function zeroText({ zero, isCut, settings: { layout } }: Outcome, text: Text): string {
  const t = text.compare.zero;
  if (zero === null) return isCut ? t.noneKept : t.none;
  if (zero.kind === 'collided') return t.collided(cycleName(zero.cycle, text), zero, fineDegrees(zero.angle));
  // 行程と角度は、いつも 1 番の気筒か A 室のもの（2aB-03）。`text` は、いまのエンジンの組なので、名前は並びから選ぶ
  const seat = layout === '1' ? null : t.seats[layout === ROTARY ? 'rotary' : 'piston'];
  return t.at(cycleName(zero.cycle, text), seat, zero, degrees(zero.angle), zero.kind === 'reversed', zero.ignition === null ? null : t.ignition[zero.ignition]);
}

/** 弁とピストン（9.5）。 */
function contactText({ contact }: Outcome, text: Text): string {
  const { valves: t, unknown } = text.compare;
  if (contact?.kind === 'hit') return t.hit(cycleName(contact.cycle, text), contact, fineDegrees(contact.angle), contact.valves);
  return contact?.kind === 'apart' ? t.apart(clearanceText({ clearance: contact.clearance, isHit: false }, text), contact.valves) : unknown;
}

/** いちばん新しいノッキング（7.5）。 */
function knockText({ knock }: Outcome, { compare: { knock: t, unknown } }: Text): string {
  if (knock?.kind === 'knock') return t.knock(degrees(knock.angle), percent(knock.left, 1));
  if (knock?.kind === 'early') return t.early(degrees(knock.angle));
  return knock?.kind === 'none' ? t.none : unknown;
}
/** いちばん新しい着火の遅れ（7.5）。 */
function delayText({ delay }: Outcome, { compare: { delay: t, unknown } }: Text): string {
  if (delay === null || delay.kind === 'unknown') return unknown;
  switch (delay.kind) {
    case 'lit':
      return t.lit(degrees(delay.injected), degrees(delay.angle), delayWords(delay.delay));
    case 'exhausted':
      return t.exhausted(progress(delay.progress));
    case 'waiting':
      return t.waiting(degrees(delay.injected));
    default:
      return t[delay.kind];
  }
}

/** いちばん新しく吸気弁が閉じたときの空気（8.5）。 */
function closingText({ closing }: Outcome, { compare: { charge: t, unknown } }: Text): string {
  if (closing?.kind === 'closed') return t.closed(mass(closing.charge.air), closing.rate === null ? null : grams(closing.rate), closing.charge.isLit);
  return closing?.kind === 'open' ? t.open : unknown;
}
/** バックファイア（8.5）。0.1 mg に届かない区間は、いくつ重なっても、そうは呼ばない */
function backfireText({ backfire }: Outcome, { compare: { backfire: t, unknown } }: Text): string {
  switch (backfire?.kind) {
    case 'returned':
      return t.returned(backfire.count === 0 ? null : fixed(backfire.count, 0), finePressure(backfire.highest), mass(backfire.mass));
    case 'lit':
      return t.lit(fixed(backfire.count, 0), backfire.hasReturned ? mass(LEAST_BACKFIRE) : null);
    case 'none':
      return t.none;
    default:
      return unknown;
  }
}

/** 燃えた熱の行き先（10.5）。 */
function heatText({ heat }: Outcome, key: 'work' | 'wall', { compare: { heat: t, unknown } }: Text): string {
  if (heat.kind === 'shares') return percent(heat[key], 1);
  return heat.kind === 'little' ? t.little : unknown;
}

/** 比べる 2 つの結果 */
type Both = readonly [before: Outcome, after: Outcome];
/** 名前と、前と、後 */
export type CompareRow = readonly [name: string, before: string, after: string];
/** 並びが違うときだけ、熱の行き先を比べる（UI-22） */
const hasHeat = ([before, after]: Both): boolean => before.settings.layout !== after.settings.layout;

/** 結果の行。`omitted` は、片方のエンジンだけが計算するものの、もう片方に書く文 */
function resultRows(both: Both, omitted: string, text: Text): readonly CompareRow[] {
  const { compare: t } = text;
  const known = (value: number | null, write: (value: number) => string): string => (value === null ? t.unknown : write(value));
  const rowOf = (name: string, write: (outcome: Outcome) => string): CompareRow => [name, write(both[0]), write(both[1])];
  /** どちらも計算しないなら、出さない */
  const optional = (key: 'knock' | 'delay' | 'closing' | 'backfire' | 'contact', name: string, write: (outcome: Outcome, text: Text) => string): readonly CompareRow[] =>
    both.every((outcome) => outcome[key] === null) ? [] : [rowOf(name, (outcome) => (outcome[key] === null ? omitted : write(outcome, text)))];
  return [
    ...(both.some(({ isControlled }) => isControlled) ? [rowOf(t.controlled.name, ({ isControlled, isOpened }) => (isControlled ? t.controlled.yes : isOpened ? t.controlled.noKept : t.controlled.no))] : []),
    // この実験で見たいことなので、低い窓でも見える上のほうに置く（7.5）
    ...optional('knock', t.knock.name, knockText),
    ...optional('delay', t.delay.name, delayText),
    ...optional('closing', t.charge.name, closingText),
    ...optional('backfire', t.backfire.name, backfireText),
    rowOf(t.zero.name, (outcome) => zeroText(outcome, text)),
    ...optional('contact', text.valves.title, contactText),
    rowOf(t.speed, ({ average }) => known(average.rpm, speed)),
    ...(hasHeat(both) ? (['work', 'wall'] as const).map((key) => rowOf(t.heat[key], (outcome) => heatText(outcome, key, text))) : []),
    rowOf(t.pressure, ({ highestPressure }) => known(highestPressure, pressure)),
    rowOf(t.swing, ({ swing }) => known(swing, (share) => percent(share, 1))),
    rowOf(t.shake, ({ strongestShake }) => known(strongestShake, force)),
    // 1 気筒とロータリーには、偶力が無い
    ...(both.some(({ settings: { layout } }) => layout !== '1' && layout !== ROTARY) ? (['first', 'second'] as const).map((order) => rowOf(t.couples[order], ({ couples }) => known(couples?.[order] ?? null, strength))) : []),
    rowOf(t.when.name, ({ average, cycle }) => (average.degrees === 0 ? t.when.start : t.when.text(cycleName(cycle, text), degrees(average.degrees)))),
  ];
}

interface CompareTableProps {
  readonly both: Both;
  /** 違う値の行。結果の行は、この下に続ける */
  readonly values: readonly CompareRow[];
  readonly omitted: string;
  readonly text: Text;
}
export function CompareTable({ both, values, omitted, text }: CompareTableProps) {
  const { compare: t } = text;
  const [before, after] = both;
  return (
    <div className="text-xs">
      <table className="compare w-full" aria-label={t.title}>
        <thead>
          <tr>
            <th scope="col">{t.columns.item}</th>
            <th scope="col">{t.columns.before}</th>
            <th scope="col">{t.columns.after}</th>
          </tr>
        </thead>
        <tbody>
          {[...values, ...resultRows(both, omitted, text)].map(([name, ...cells]) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              {cells.map((value, i) => (
                <td key={i}>{value}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {hasHeat(both) ? <p className="mt-0.5 text-muted">{t.heat.note}</p> : null}
      {both.every(({ knock }) => knock === null) ? null : <p className="mt-0.5 text-muted">{`${text.story.knocking.real}${text.gap}${text.story.knocking.omitted}`}</p>}
      {before.cycle === after.cycle ? null : <p className="mt-0.5 text-changed">{t.cyclesDiffer}</p>}
    </div>
  );
}

/** 組み替えの前と後（UI-08・UI-15・UI-22、5.11・6.6・10.5）。 */
export function ComparePanel({ before, comparer, text }: Pick<ExperimentHandle, 'before'> & { readonly comparer: Pick<Comparer, 'outcome'>; readonly text: Text }) {
  const { settings: s } = text;
  if (before === null) return <p className="text-xs text-muted">{text.compare.none}</p>;
  const after = comparer.outcome;
  const values = differencesBetween(before, after).map(({ kind, key }): CompareRow => {
    // 片方でも 2 気筒以上なら、質量は合計と書く。ピストンとロータリーでは、別のものなので、両方の名前を書く（10.4）
    const isMixed = key === 'mass' && !isSameShape(before.settings.layout, after.settings.layout);
    const own = isMixed ? s.eitherMass : nameSetting(text, key, before.settings.layout === '1' ? after.settings : before.settings);
    const name = { setting: own, start: s.start(own), end: s.end(own) }[kind];
    const write = ({ settings, controls }: Outcome): string => writeSetting(text, key, kind === 'end' ? { ...settings, ...controls }[key] : settings[key]);
    return [name, write(before), write(after)];
  });
  return <CompareTable both={[before, after]} values={values} omitted={text.compare.unknown} text={text} />;
}
