import { shake, shakeOrders } from '../../engine';
import type { Text } from '../../text';
import { degrees, force, percent, signedForce, speed } from '../../text/format';
import type { PlayerHandle } from '../hooks/use-player';
import { averageOf, lastCycleOf } from '../model/recent';

const ORDERS = ['first', 'second'] as const;
const DIRECTIONS = ['vertical', 'horizontal'] as const;

/** 台を揺らす力（UI-09、5.10）。 */
export function VibrationPanel({ player: { engine, shown }, recent, text: { vibration: t } }: Pick<PlayerHandle, 'player' | 'recent'> & { readonly text: Text }) {
  const { near, far } = recent.at(shown.position);
  const sections = [...far, ...near];
  // 見せている途中の区間は、見せ終えてから入れる
  const average = averageOf(lastCycleOf(shown.elapsed === null ? sections : sections.slice(0, -1)));
  const { rpm } = average;
  const now = shake(engine, shown.state);
  const { plain, balanced } = shakeOrders(engine, rpm ?? 0);
  return (
    <div className="text-xs">
      {rpm === null ? (
        <p className="text-muted">{t.unknown}</p>
      ) : (
        <>
          <table className="account w-full">
            <thead>
              <tr>
                <th scope="col">{t.orders}</th>
                {t.columns.map((name) => (
                  <th key={name} scope="col">
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ORDERS.flatMap((order) =>
                DIRECTIONS.map((direction) => {
                  const [whole, left] = [plain[order][direction], balanced[order][direction]];
                  return (
                    <tr key={`${order} ${direction}`}>
                      <th scope="row">{t.rows.name(t.rows[order], t.rows[direction])}</th>
                      <td>{force(whole)}</td>
                      <td>{force(left)}</td>
                      <td>{whole === 0 ? t.nothing : percent(1 - left / whole, 0)}</td>
                    </tr>
                  );
                }),
              )}
            </tbody>
          </table>
          <p className="text-muted">{t.basis(degrees(average.degrees), speed(rpm))}</p>
        </>
      )}
      <dl className="readings mt-1">
        {(
          [
            [t.now.vertical, signedForce(now.vertical)],
            [t.now.horizontal, signedForce(now.horizontal)],
            [t.now.size, force(Math.hypot(now.vertical, now.horizontal))],
          ] as const
        ).map(([name, value]) => (
          <div key={name} className="flex justify-between gap-2 border-b border-raised">
            <dt className="text-muted">{name}</dt>
            <dd className="font-mono whitespace-nowrap tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-0.5 text-muted">{t.note}</p>
    </div>
  );
}
