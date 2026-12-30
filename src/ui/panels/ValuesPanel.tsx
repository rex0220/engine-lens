import { type ChamberState, inspect, isDiesel, isHydrogen } from '../../engine';
import { accountsOf, canAutoignite, chargeIn, eventOf, knockingIn, narrowerOf, returnedIn } from '../../explain';
import { type BuildText, clearanceText, returnedText, type Text } from '../../text';
import { degrees, displacement, fineDegrees, fixed, ignitionDelay, mass, millimeters, percent, progress, signed, temperature, time, torque, volume } from '../../text/format';
import type { ExperimentHandle } from '../hooks/use-experiment';
import type { PlayerHandle } from '../hooks/use-player';
import { omissionOf } from '../model/notes';
import { averageOf, lastCycleOf, type Section } from '../model/recent';
import { type Tab, TABS } from '../../share/look';
import { Segments } from './Button';
import { ComparePanel } from './ComparePanel';
import { OwnCompare } from './OwnCompare';
import { Panel } from './Panel';
import { OwnRebuild, RebuildPanel } from './RebuildPanel';
import { VibrationPanel } from './VibrationPanel';

/** 収支を出す行程の数 */
const STROKES = 4;

interface Seen extends Pick<PlayerHandle, 'player' | 'recent'> {
  /** 選んだ気筒（0 から数える） */
  readonly cylinder: number;
  readonly text: Text;
}

/** 見せ終えた区間。見せている途中の区間は、見せ終えてから入れる */
function finishedOf({ player: { shown }, recent, cylinder }: Pick<Seen, 'player' | 'recent' | 'cylinder'>): readonly Section[] {
  const { near, far } = recent.at(shown.position, cylinder);
  const sections = [...far, ...near];
  return shown.elapsed === null ? sections : sections.slice(0, -1);
}

/** 行程ごとの収支（5.10・6.6）。古い順で、いちばん下がいまの行程。行程は、選んだ気筒のもの。 */
function Accounts({ text, ...seen }: Seen) {
  const { player: { engine }, cylinder } = seen;
  const t = text.values;
  const isMulti = engine.chambers.length > 1;
  const columns = isMulti ? t.columnsOf : t.columns;
  const accounts = accountsOf(engine, finishedOf(seen), cylinder).slice(-STROKES);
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

/** 名前と値の 1 行。値を分けて渡すと、その間で折り返してよい。`note` は、重ねると出る説明 */
type Row = readonly [name: string, value: string | readonly string[], note?: string];
interface RowsProps {
  readonly rows: readonly Row[];
  /** 分けて渡した値の行を、欄の幅いっぱいに置くか。名前も値も長く、列に入れると、どちらも細かく折り返すため（9.5） */
  readonly isWide?: boolean;
}
const Rows = ({ rows, isWide = false }: RowsProps) => (
  <dl className="readings mt-1">
    {rows.map(([name, value, note]) => (
      <div key={name} title={note} className={`flex justify-between gap-2 border-b border-raised${isWide && typeof value !== 'string' ? ' col-span-full break-keep' : ''}`}>
        <dt className="text-muted">{name}</dt>
        {typeof value === 'string' ? (
          <dd className="font-mono whitespace-nowrap tabular-nums">{value}</dd>
        ) : (
          <dd className="flex flex-wrap justify-end gap-x-2 text-right font-mono tabular-nums">
            {value.map((part) => (
              <span key={part} className="whitespace-nowrap">
                {part}
              </span>
            ))}
          </dd>
        )}
      </div>
    ))}
  </dl>
);

/** 図と同じ瞬間の、計測に無い値。容積と質量は、選んだ気筒のもの。 */
function Readings({ player: { engine, shown: { state } }, cylinder, text: { values: t } }: Seen) {
  const { torque: turning, volume: room } = inspect(engine, state, cylinder);
  const { mass: gas, fuel } = state.chambers[cylinder] as ChamberState;
  const isMulti = engine.chambers.length > 1;
  const nameOf = (key: 'volume' | 'gasMass' | 'fuelMass'): string => (isMulti ? t.of[key](cylinder + 1) : t[key]);
  const rows: readonly Row[] = [
    [isMulti ? t.totalGasTorque : t.gasTorque, torque(turning.gas)],
    ...(isMulti ? [[t.of.gasTorque(cylinder + 1), torque(turning.cylinderGas)] as const] : []),
    [t.resistance, torque(turning.resistance)],
    [t.net, torque(turning.net)],
    // 回るだけのローターには、無い（10.5）
    ...(engine.rotor === null ? [[t.reciprocating, torque(turning.reciprocating), t.reciprocatingNote] as const] : []),
    [nameOf('volume'), volume(room)],
    [nameOf('gasMass'), mass(gas)],
    [nameOf('fuelMass'), mass(fuel)],
    [t.time, time(state.time), t.timeNote],
  ];
  return <Rows rows={rows} />;
}

/** 着火の遅れが、これより長ければ、数で書かない（秒）。冷えたガスでは、何時間にもなる */
const LONG = 0.99995;

/** 自然着火の組（7.5）。計算する実験だけに出す。 */
function Ignition({ text, ...seen }: Seen) {
  const { player: { engine, shown: { state } }, cylinder } = seen;
  const { values: { ignition: t }, compare: { unknown, knock: { none } } } = text;
  const { autoignition } = inspect(engine, state, cylinder);
  if (autoignition === null) return null;
  const { delay, endGas } = autoignition;
  const near = lastCycleOf(finishedOf(seen), engine.period);
  const knock = (): string => {
    const found = knockingIn(near, averageOf(near, engine.period).degrees >= engine.period, cylinder);
    if (found.kind === 'knock') return percent(found.left, 1);
    return { early: t.title, none, unknown }[found.kind];
  };
  const injected = near.flatMap(({ events }) => eventOf(events, 'injection', cylinder) ?? []).at(-1);
  const rows: readonly Row[] = [
    [t.progress, progress(autoignition.progress), t.progressNote],
    [t.delay, delay === null ? t.nothing : delay >= LONG ? t.long : ignitionDelay(delay), t.delayNote],
    ...(isDiesel(engine)
      ? [[t.injected, injected === undefined ? t.nothing : mass(injected.injected), t.injectedNote] as const]
      : [[t.endGas, endGas === null ? t.nothing : temperature(endGas), t.endGasNote] as const, [t.knock, knock(), t.knockNote] as const]),
  ];
  return (
    <section aria-label={t.title} className="mt-1">
      <h3 className="font-semibold text-muted">{t.title}</h3>
      <Rows rows={rows} />
    </section>
  );
}

/** 水素の組（8.5）。水素の実験だけに出す。 */
function Hydrogen({ text, ...seen }: Seen) {
  const { player: { engine, shown: { state } }, cylinder } = seen;
  const { values: { ignition: { nothing }, hydrogen: t } } = text;
  const { hydrogen, autoignition } = inspect(engine, state, cylinder);
  if (hydrogen === null || autoignition === null) return null;
  // 閉じたときの空気と、戻ったガスは、見せ終えた区間だけから読む（2cB-07）
  const near = lastCycleOf(finishedOf(seen), engine.period);
  const charge = chargeIn(near);
  const rows: readonly Row[] = [
    [t.share, percent(hydrogen.share, 1), t.shareNote],
    [t.charge, charge === null ? nothing : [mass(charge.air), ...(charge.injection === null ? [] : [t.injected(mass(charge.injection.mass))]), ...(charge.isLit ? [t.lit] : [])], t.chargeNote],
    [t.progress, progress(autoignition.progress), t.progressNote],
    [t.returned, near.length === 0 ? nothing : returnedText(returnedIn(near), text), t.returnedNote],
  ];
  return (
    <section aria-label={t.title} className="mt-1">
      <h3 className="font-semibold text-muted">{t.title}</h3>
      <Rows rows={rows} />
    </section>
  );
}

/** 弁とピストンの組（9.5）。ベルトのずれの実験だけに出す。 */
function Valves({ text, ...seen }: Seen) {
  const { player: { engine, shown: { state } } } = seen;
  const { valves: t, values: { ignition: { nothing }, valves: notes } } = text;
  const { valves } = inspect(engine, state);
  const gap = narrowerOf(engine, state);
  if (valves === null || gap === null) return null;
  // いちばん狭いすき間は、見せ終えた区間だけから読む
  const narrowest = finishedOf(seen).at(-1)?.valves?.narrowest;
  // 英語は長いので、「0.00 mm」と「(collision)」の間でも折り返す
  const write = (each: { readonly clearance: number; readonly isHit: boolean }): readonly string[] => [clearanceText(each, text), ...(each.isHit ? [t.collided] : [])];
  const rows: readonly Row[] = [
    [t.lifts.intake, millimeters(valves.intake.lift)],
    [t.lifts.exhaust, millimeters(valves.exhaust.lift)],
    [t.clearance, [...write(gap), t.names(valves.collision?.valves ?? [gap.valve])], notes.clearanceNote],
    [notes.narrowest, narrowest === undefined ? [nothing] : [...write(narrowest), t.names(narrowest.valves), (narrowest.isHit ? fineDegrees : degrees)(narrowest.angle)], notes.narrowestNote],
  ];
  return (
    <section aria-label={t.title} className="mt-1">
      <h3 className="font-semibold text-muted">{t.title}</h3>
      <Rows rows={rows} isWide />
    </section>
  );
}

/** ロータリーの組（DEF-17、10.5）。値は、形から求める。 */
function Rotary({ player: { engine }, text: { values: { rotary: t } } }: Pick<Seen, 'player' | 'text'>) {
  const { rotor, period, chambers } = engine;
  if (rotor === null) return null;
  // 容積は、0° でいちばん小さく、1 行程の終わりでいちばん大きい
  const [least, most] = [0, period / 4].map((angle) => chambers[0].shapeAt(angle).volume) as [number, number];
  const swept = most - least;
  const rows: readonly Row[] = [
    [t.swept, displacement(swept), t.sweptNote],
    // どの部屋も、1 サイクルに 1 回吸う
    [t.drawn, displacement((swept * chambers.length * 720) / period), t.drawnNote],
    [t.displacement, displacement(swept), t.displacementNote],
  ];
  return (
    <section aria-label={t.title} className="mt-1">
      <h3 className="font-semibold text-muted">{t.title}</h3>
      <Rows rows={rows} />
    </section>
  );
}

interface ValuesPanelProps {
  readonly handle: PlayerHandle;
  readonly experiment: ExperimentHandle;
  readonly tab: Tab;
  /** 選んだ気筒（0 から数える） */
  readonly cylinder: number;
  readonly onTab: (tab: Tab) => void;
  /** 「作る」の作りかけが、動いているエンジンと同じか */
  readonly isDraft: boolean;
  /** 「作る」へ移る。作りかけが違えば、写してから */
  readonly onBuild: () => void;
  readonly build: BuildText;
  readonly text: Text;
}

/** 値の欄（5.10・6.6・10.5）。 */
export function ValuesPanel({ handle, experiment, tab, cylinder, onTab, isDraft, onBuild, build, text }: ValuesPanelProps) {
  const { title, names } = text.tabs;
  const { engine } = handle.player;
  const { origin } = experiment;
  const draw = () => {
    if (tab === 'rebuild') return origin === null ? <RebuildPanel {...handle} {...experiment} text={text} /> : <OwnRebuild isDraft={isDraft} onBuild={onBuild} build={build} />;
    if (tab === 'compare') return origin === null ? <ComparePanel {...handle} {...experiment} text={text} /> : <OwnCompare {...handle} origin={origin} trial={experiment.trial} words={{ t: build, text }} />;
    if (tab === 'vibration') return <VibrationPanel {...handle} text={text} />;
    return (
      <div className="text-xs">
        <Accounts {...handle} cylinder={cylinder} text={text} />
        {canAutoignite(engine) ? <Ignition {...handle} cylinder={cylinder} text={text} /> : null}
        {isHydrogen(engine) ? <Hydrogen {...handle} cylinder={cylinder} text={text} /> : null}
        <Valves {...handle} cylinder={cylinder} text={text} />
        <Rotary {...handle} text={text} />
        <Readings {...handle} cylinder={cylinder} text={text} />
        <p className="mt-1 text-muted">{text.values.omitted[omissionOf(engine)]}</p>
      </div>
    );
  };
  return (
    <Panel title={title} area="values" scrolls tools={<Segments label={title} current={tab} choices={TABS.map((key) => ({ key, label: names[key] }))} onChoose={onTab} isCompact />}>
      {draw()}
    </Panel>
  );
}
