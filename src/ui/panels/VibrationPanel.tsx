import { shake, type ShakeOrders, shakeOrders, type Sway } from '../../engine';
import type { Text } from '../../text';
import { degrees, force, percent, signedForce, speed, strength } from '../../text/format';
import type { PlayerHandle } from '../hooks/use-player';
import { averageOf, lastCycleOf } from '../model/recent';

const ORDERS = ['first', 'second'] as const;
const DIRECTIONS = ['vertical', 'horizontal'] as const;

/** これより小さければ、0 とみなす（N か N·m）。気筒どうしで打ち消し合う力は、計算の丸めで、ごく小さく残る（6.6） */
const NOTHING = 1e-6;

interface OrdersProps {
  readonly title: string;
  readonly plain: ShakeOrders;
  readonly balanced: ShakeOrders;
  /** 表にする値を選ぶ */
  readonly pick: (shaking: ShakeOrders['first']) => Sway;
  readonly write: (size: number) => string;
  readonly text: Text;
}

/** 一次・二次 × 上下・横の表。おもり無しと、いまの釣り合いを並べる。 */
function Orders({ title, plain, balanced, pick, write, text: { vibration: t } }: OrdersProps) {
  return (
    <table className="account w-full">
      <thead>
        <tr>
          <th scope="col">{title}</th>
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
            const [whole, left] = [plain, balanced].map((orders) => pick(orders[order])[direction]) as [number, number];
            return (
              <tr key={`${order} ${direction}`}>
                <th scope="row">{t.rows.name(t.rows[order], t.rows[direction])}</th>
                <td>{write(whole)}</td>
                <td>{write(left)}</td>
                <td>{whole < NOTHING ? t.nothing : percent(1 - left / whole, 0)}</td>
              </tr>
            );
          }),
        )}
      </tbody>
    </table>
  );
}

/** 台を揺らす力（UI-09、5.10）と、2 気筒以上のときの偶力（PHY-10、6.6）。1 つのローターには、偶力が無い（PHY-19）。 */
export function VibrationPanel({ player: { engine, shown }, recent, text }: Pick<PlayerHandle, 'player' | 'recent'> & { readonly text: Text }) {
  const t = text.vibration;
  const { near, far } = recent.at(shown.position);
  const sections = [...far, ...near];
  // 見せている途中の区間は、見せ終えてから入れる
  const average = averageOf(lastCycleOf(shown.elapsed === null ? sections : sections.slice(0, -1), engine.period), engine.period);
  const { rpm } = average;
  const now = shake(engine, shown.state);
  const { plain, balanced } = shakeOrders(engine, rpm ?? 0);
  return (
    <div className="text-xs">
      {rpm === null ? (
        <p className="text-muted">{t.unknown}</p>
      ) : (
        <>
          <Orders title={t.orders} plain={plain} balanced={balanced} pick={(shaking) => shaking} write={force} text={text} />
          <p className="text-muted">{t.basis(degrees(average.degrees), speed(rpm))}</p>
          {engine.chambers.length === 1 || engine.rotor !== null ? null : (
            <>
              <Orders title={t.couples} plain={plain} balanced={balanced} pick={({ couple }) => couple} write={strength} text={text} />
              <p className="text-muted">{t.coupleNote}</p>
            </>
          )}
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
