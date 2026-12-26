import { type ChamberState, inspect } from '../../engine';
import { accountsOf } from '../../explain';
import type { Text } from '../../text';
import { degrees, fixed, mass, signed, time, torque, volume } from '../../text/format';
import type { ExperimentHandle } from '../hooks/use-experiment';
import type { PlayerHandle } from '../hooks/use-player';
import { type Tab, TABS } from '../../share/look';
import { Segments } from './Button';
import { ComparePanel } from './ComparePanel';
import { Panel } from './Panel';
import { RebuildPanel } from './RebuildPanel';
import { VibrationPanel } from './VibrationPanel';

/** 収支を出す行程の数 */
const STROKES = 4;

interface Seen extends Pick<PlayerHandle, 'player' | 'recent'> {
  /** 選んだ気筒（0 から数える） */
  readonly cylinder: number;
  readonly text: Text;
}

/** 行程ごとの収支（5.10・6.6）。古い順で、いちばん下がいまの行程。行程は、選んだ気筒のもの。 */
function Accounts({ player: { engine, shown }, recent, cylinder, text }: Seen) {
  const t = text.values;
  const isMulti = engine.chambers.length > 1;
  const columns = isMulti ? t.columnsOf : t.columns;
  const { near, far } = recent.at(shown.position, cylinder);
  const sections = [...far, ...near];
  // 見せている途中の区間は、見せ終えてから足す
  const accounts = accountsOf(engine, shown.elapsed === null ? sections : sections.slice(0, -1), cylinder).slice(-STROKES);
  return (
    <table className={`account w-full ${isMulti ? 'crowded' : ''}`}>
      <thead>
        <tr>
          <th scope="col">{t.accounts}</th>
          {columns.map((name) => (
            <th key={name} scope="col">
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {accounts.length > 0 ? null : (
          <tr>
            <th colSpan={1 + columns.length}>{t.noAccounts}</th>
          </tr>
        )}
        {accounts.map(({ stroke, start, end, before, gas, others, resistance, after }, i) => (
          <tr key={i}>
            <th scope="row">
              {text.strokes[stroke]} <span className="whitespace-nowrap">{t.between(degrees(start), degrees(end))}</span>
            </th>
            <td>{fixed(before, 1)}</td>
            <td>{signed(gas, 1)}</td>
            {others === null ? null : <td>{signed(others, 1)}</td>}
            <td>{fixed(-resistance, 1)}</td>
            <td>{fixed(after, 1)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** 図と同じ瞬間の、計測に無い値。容積と質量は、選んだ気筒のもの。 */
function Readings({ player: { engine, shown: { state } }, cylinder, text: { values: t } }: Seen) {
  const { torque: turning, volume: room } = inspect(engine, state, cylinder);
  const { mass: gas, fuel } = state.chambers[cylinder] as ChamberState;
  const isMulti = engine.chambers.length > 1;
  const nameOf = (key: 'volume' | 'gasMass' | 'fuelMass'): string => (isMulti ? t.of[key](cylinder + 1) : t[key]);
  const rows: readonly (readonly [name: string, value: string, note?: string])[] = [
    [isMulti ? t.totalGasTorque : t.gasTorque, torque(turning.gas)],
    ...(isMulti ? [[t.of.gasTorque(cylinder + 1), torque(turning.cylinderGas)] as const] : []),
    [t.resistance, torque(turning.resistance)],
    [t.net, torque(turning.net)],
    [t.reciprocating, torque(turning.reciprocating), t.reciprocatingNote],
    [nameOf('volume'), volume(room)],
    [nameOf('gasMass'), mass(gas)],
    [nameOf('fuelMass'), mass(fuel)],
    [t.time, time(state.time), t.timeNote],
  ];
  return (
    <dl className="readings mt-1">
      {rows.map(([name, value, note]) => (
        <div key={name} title={note} className="flex justify-between gap-2 border-b border-raised">
          <dt className="text-muted">{name}</dt>
          <dd className="font-mono whitespace-nowrap tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

interface ValuesPanelProps {
  readonly handle: PlayerHandle;
  readonly experiment: ExperimentHandle;
  readonly tab: Tab;
  /** 選んだ気筒（0 から数える） */
  readonly cylinder: number;
  readonly onTab: (tab: Tab) => void;
  readonly text: Text;
}

/** 値の欄（5.10・6.6）。 */
export function ValuesPanel({ handle, experiment, tab, cylinder, onTab, text }: ValuesPanelProps) {
  const { title, names } = text.tabs;
  const draw = () => {
    if (tab === 'rebuild') return <RebuildPanel {...handle} {...experiment} text={text} />;
    if (tab === 'compare') return <ComparePanel {...handle} {...experiment} text={text} />;
    if (tab === 'vibration') return <VibrationPanel {...handle} text={text} />;
    return (
      <div className="text-xs">
        <Accounts {...handle} cylinder={cylinder} text={text} />
        <Readings {...handle} cylinder={cylinder} text={text} />
      </div>
    );
  };
  return (
    <Panel title={title} area="values" scrolls tools={<Segments label={title} current={tab} choices={TABS.map((key) => ({ key, label: names[key] }))} onChoose={onTab} isCompact />}>
      {draw()}
    </Panel>
  );
}
