import { inspect } from '../../engine';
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

type Handle = Pick<PlayerHandle, 'player' | 'recent'>;

/** 行程ごとの収支（5.10）。古い順で、いちばん下がいまの行程。 */
function Accounts({ player: { engine, shown }, recent, text }: Handle & { readonly text: Text }) {
  const t = text.values;
  const { near, far } = recent.at(shown.position);
  const sections = [...far, ...near];
  // 見せている途中の区間は、見せ終えてから足す
  const accounts = accountsOf(engine, shown.elapsed === null ? sections : sections.slice(0, -1)).slice(-STROKES);
  return (
    <table className="account w-full">
      <thead>
        <tr>
          <th scope="col">{t.accounts}</th>
          {t.columns.map((name) => (
            <th key={name} scope="col">
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {accounts.length > 0 ? null : (
          <tr>
            <th colSpan={1 + t.columns.length}>{t.noAccounts}</th>
          </tr>
        )}
        {accounts.map(({ stroke, start, end, before, gas, resistance, after }, i) => (
          <tr key={i}>
            <th scope="row">
              {text.strokes[stroke]} <span className="whitespace-nowrap">{t.between(degrees(start), degrees(end))}</span>
            </th>
            <td>{fixed(before, 1)}</td>
            <td>{signed(gas, 1)}</td>
            <td>{fixed(-resistance, 1)}</td>
            <td>{fixed(after, 1)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** 図と同じ瞬間の、計測に無い値。 */
function Readings({ player: { engine, shown: { state } }, text: { values: t } }: Pick<Handle, 'player'> & { readonly text: Text }) {
  const { torque: turning, volume: room } = inspect(engine, state);
  const [{ mass: gas, fuel }] = state.chambers;
  const rows: readonly (readonly [name: string, value: string, note?: string])[] = [
    [t.gasTorque, torque(turning.gas)],
    [t.resistance, torque(turning.resistance)],
    [t.net, torque(turning.net)],
    [t.reciprocating, torque(turning.reciprocating), t.reciprocatingNote],
    [t.volume, volume(room)],
    [t.gasMass, mass(gas)],
    [t.fuelMass, mass(fuel)],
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
  readonly onTab: (tab: Tab) => void;
  readonly text: Text;
}

/** 値の欄（5.10）。 */
export function ValuesPanel({ handle, experiment, tab, onTab, text }: ValuesPanelProps) {
  const { title, names } = text.tabs;
  const draw = () => {
    if (tab === 'rebuild') return <RebuildPanel {...handle} {...experiment} text={text} />;
    if (tab === 'compare') return <ComparePanel {...handle} {...experiment} text={text} />;
    if (tab === 'vibration') return <VibrationPanel {...handle} text={text} />;
    return (
      <div className="text-xs">
        <Accounts {...handle} text={text} />
        <Readings {...handle} text={text} />
      </div>
    );
  };
  return (
    <Panel title={title} area="values" scrolls tools={<Segments label={title} current={tab} choices={TABS.map((key) => ({ key, label: names[key] }))} onChoose={onTab} isCompact />}>
      {draw()}
    </Panel>
  );
}
