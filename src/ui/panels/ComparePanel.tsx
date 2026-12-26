import { cycleName, nameSetting, type Text, writeSetting } from '../../text';
import { degrees, force, percent, pressure, speed, strength } from '../../text/format';
import type { ExperimentHandle } from '../hooks/use-experiment';
import type { PlayerHandle } from '../hooks/use-player';
import { differencesBetween, type Outcome } from '../model/compare';

/** 速さが 0 になったところ。 */
function zeroText({ zero, isCut, settings: { layout } }: Outcome, text: Text): string {
  const t = text.compare.zero;
  if (zero === null) return isCut ? t.noneKept : t.none;
  // 行程と角度は、いつも 1 番の気筒のもの（2aB-03）
  return t.at(cycleName(zero.cycle, text), layout === '1' ? null : 1, zero, degrees(zero.angle), zero.kind === 'reversed', zero.ignition === null ? null : t.ignition[zero.ignition]);
}

/** 組み替えの前と後（UI-08・UI-15、5.11・6.6）。 */
export function ComparePanel({ before, comparer, text }: Pick<ExperimentHandle, 'before'> & Pick<PlayerHandle, 'comparer'> & { readonly text: Text }) {
  const { compare: t, settings: s } = text;
  if (before === null) return <p className="text-xs text-muted">{t.none}</p>;
  const after = comparer.outcome;
  const both = [before, after] as const;
  const known = (value: number | null, write: (value: number) => string): string => (value === null ? t.unknown : write(value));
  const rowOf = (name: string, write: (outcome: Outcome) => string): readonly [string, ...string[]] => [name, ...both.map(write)];

  const rows = [
    ...differencesBetween(before, after).map(({ kind, key }) => {
      // 片方でも 2 気筒以上なら、質量は合計と書く
      const own = nameSetting(text, key, before.settings.layout === '1' ? after.settings.layout : before.settings.layout);
      const name = { setting: own, start: s.start(own), end: s.end(own) }[kind];
      return rowOf(name, ({ settings, controls }) => writeSetting(text, key, kind === 'end' ? { ...settings, ...controls }[key] : settings[key]));
    }),
    ...(both.some(({ isControlled }) => isControlled) ? [rowOf(t.controlled.name, ({ isControlled, isOpened }) => (isControlled ? t.controlled.yes : isOpened ? t.controlled.noKept : t.controlled.no))] : []),
    rowOf(t.zero.name, (outcome) => zeroText(outcome, text)),
    rowOf(t.speed, ({ average }) => known(average.rpm, speed)),
    rowOf(t.pressure, ({ highestPressure }) => known(highestPressure, pressure)),
    rowOf(t.swing, ({ swing }) => known(swing, (share) => percent(share, 1))),
    rowOf(t.shake, ({ strongestShake }) => known(strongestShake, force)),
    // 1 気筒には、偶力が無い
    ...(both.some(({ settings: { layout } }) => layout !== '1') ? (['first', 'second'] as const).map((order) => rowOf(t.couples[order], ({ couples }) => known(couples?.[order] ?? null, strength))) : []),
    rowOf(t.when.name, ({ average, cycle }) => (average.degrees === 0 ? t.when.start : t.when.text(cycleName(cycle, text), degrees(average.degrees)))),
  ];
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
          {rows.map(([name, ...values]) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              {values.map((value, i) => (
                <td key={i}>{value}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {before.cycle === after.cycle ? null : <p className="mt-0.5 text-changed">{t.cyclesDiffer}</p>}
    </div>
  );
}
