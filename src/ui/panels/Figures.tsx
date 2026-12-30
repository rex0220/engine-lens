import { AMBIENT, type Engine, isHydrogen } from '../../engine';
import { canAutoignite } from '../../explain';
import type { Text } from '../../text';
import { pressure, UNITS } from '../../text/format';
import { type PlayerHandle, useShown } from '../hooks/use-player';
import { useSize } from '../hooks/use-size';
import { type Figure, figuresFor, type Look, type Wave, WAVES } from '../../share/look';
import { Segments } from './Button';
import { Cutaway, GAS, gasName } from './Cutaway';
import { Panel } from './Panel';
import { PvChart } from './PvChart';
import { RotaryFigure } from './RotaryFigure';
import { RowFigure, StrokesFigure } from './RowFigure';
import { WaveChart } from './WaveChart';

/** 大きさがまだ分からないときの、仮の大きさ（ピクセル） */
const ASSUMED = { width: 480, height: 360 } as const;

interface FiguresProps {
  readonly handle: PlayerHandle;
  readonly look: Look;
  readonly onLook: (changes: Partial<Look>) => void;
  readonly text: Text;
}

/** 図 1 つ。描画のたびに、これだけを描き直す。 */
function Drawing({ figure, handle, look: { wave, tab, cylinder }, onLook, isSmall, text }: FiguresProps & { readonly figure: Figure; readonly isSmall: boolean }) {
  const shown = useShown(handle);
  const [measured, measure] = useSize();
  const size = measured ?? ASSUMED;
  const { engine } = handle.player;
  const common = { engine, shown, cylinder, size, isSmall, text };
  const onChoose = (chosen: number): void => onLook({ cylinder: chosen });
  const draw = () => {
    if (size.width === 0 || size.height === 0) return null; // 狭い窓では、小さい図を出さない
    if (figure === 'row') {
      const Row = engine.rotor === null ? RowFigure : StrokesFigure;
      return <Row {...common} layout={handle.settings.layout} onChoose={onChoose} />;
    }
    const span = handle.recent.at(shown.position, cylinder);
    if (figure === 'section') {
      const strongest = tab === 'vibration' ? Math.max(0, ...[...span.far, ...span.near].map(({ strongestShake }) => strongestShake)) : null;
      if (engine.rotor !== null) return <RotaryFigure {...common} strongest={strongest} onChoose={onChoose} />;
      const latest = span.near.at(-1);
      // 操作の記録で止まっているときは、その前の区間のことを出さない（ほかの印と同じ）
      const returned = shown.elapsed === null && latest?.position === shown.position ? (latest.hydrogen?.returned ?? null) : null;
      return <Cutaway {...common} strongest={strongest} returned={returned} />;
    }
    return figure === 'wave' ? <WaveChart {...common} span={span} wave={wave} /> : <PvChart {...common} span={span} />;
  };
  return (
    <div ref={measure} className="relative min-h-0 flex-1">
      <div className="absolute inset-0">{draw()}</div>
    </div>
  );
}

/** 図の下の説明。線の濃さと、色の読み方。 */
function Caption({ look: { figure, wave, cylinder }, engine, text }: { readonly look: Look; readonly engine: Engine; readonly text: Text }) {
  const isMulti = engine.chambers.length > 1;
  const extra = (note: string): string => (isMulti ? `${text.gap}${note}` : '');
  if (figure === 'section') {
    if (engine.rotor !== null) return text.rotary.note;
    const enlarged = text.cutaway.enlarged(isMulti);
    const marks = canAutoignite(engine) ? text.cutaway.marks : isHydrogen(engine) ? text.cutaway.hydrogenMarks : null;
    return `${engine.valveTrain === null ? text.cutaway.note : text.cutaway.belt.note}${enlarged === null ? '' : `${text.gap}${enlarged}`}${marks === null ? '' : `${text.gap}${marks}`}`;
  }
  if (figure === 'wave') return `${text.wave.note}${wave === 'torque' ? `${text.wave.torqueNote}${extra(text.wave.cylinderNote(cylinder + 1))}` : ''}`;
  if (figure === 'row') return text.row.note;
  return (
    <>
      {Object.entries(GAS).map(([stroke, color]) => (
        <span key={stroke} className="mr-2.5 inline-block">
          <span className="mr-1 inline-block h-0.75 w-3.5 align-middle" style={{ backgroundColor: color }} />
          {text.strokes[stroke as keyof typeof GAS]}
        </span>
      ))}
      <span className="mr-2.5 inline-block">
        <span className="mr-1 inline-block w-3.5 border-t-2 border-dashed border-muted align-middle" />
        {text.pv.atmosphere} {pressure(AMBIENT.pressure)}
      </span>
      <span className="inline-block">{text.pv.note}</span>
    </>
  );
}

/** 大きい図の欄。どの図を大きく見るかと、見る気筒と、波形の縦軸を選ぶ（UI-01・UI-11）。 */
export function FigurePanel({ handle, look, onLook, text }: FiguresProps) {
  const { figure, wave, cylinder } = look;
  const { figures: t, wave: w, cylinder: c } = text;
  const { engine } = handle.player;
  const { chambers } = engine;
  const isMulti = chambers.length > 1;
  return (
    <Panel
      title={t.names[figure]}
      area="figure"
      tools={
        <>
          <Segments label={t.title} current={figure} choices={figuresFor(chambers.length).map((key) => ({ key, label: t.names[key] }))} onChoose={(key) => onLook({ figure: key })} isCompact />
          {isMulti ? (
            <div className="flex items-center gap-1 text-[0.8125rem] text-muted">
              <span aria-hidden="true">{c.title}</span>
              <Segments label={c.title} current={cylinder} choices={chambers.map((_, key) => ({ key, label: c.short(key + 1), name: c.name(key + 1) }))} onChoose={(key) => onLook({ cylinder: key })} isCompact />
            </div>
          ) : null}
          {figure === 'wave' ? (
            <select
              aria-label={w.quantity}
              value={wave}
              onChange={({ target }) => onLook({ wave: target.value as Wave })}
              className="min-w-0 rounded border border-line bg-raised px-1 text-[0.8125rem] leading-5.5 font-semibold text-ink"
            >
              {WAVES.map((key) => (
                <option key={key} value={key}>
                  {w.withUnit(w.quantities[key], UNITS[key].unit)}
                </option>
              ))}
            </select>
          ) : null}
        </>
      }
    >
      <div className="flex h-full flex-col">
        <Drawing key={figure} figure={figure} handle={handle} look={look} onLook={onLook} isSmall={false} text={text} />
        <p className="text-xs text-muted">
          <Caption look={look} engine={engine} text={text} />
        </p>
      </div>
    </Panel>
  );
}

/** 小さい図の欄。大きく見ていないものを出す。3 つあるとき、狭い窓では、終わりの 1 つを layout.css が隠す（6.5）。 */
export function MiniFigures({ handle, look, onLook, text }: FiguresProps) {
  const { figure: chosen, wave, cylinder } = look;
  const { names, named } = text.figures;
  const { engine, shown } = handle.player;
  // どの図も選んだ気筒のもの。番号は、幅の狭い窓の英語では入らないので、上の「気筒」のボタンと、図の読み上げの名前に任せる
  const headings: Readonly<Record<Figure, string>> = {
    section: named(names.section, gasName(engine, shown.state, text, cylinder)),
    wave: named(names.wave, text.wave.quantities[wave]),
    row: names.row,
    pv: names.pv,
  };
  return (
    <div className="minis">
      {figuresFor(engine.chambers.length).filter((figure) => figure !== chosen).map((figure) => (
        <Panel key={figure} title={names[figure]} heading={headings[figure]}>
          <div className="flex h-full flex-col">
            <Drawing figure={figure} handle={handle} look={look} onLook={onLook} isSmall text={text} />
          </div>
        </Panel>
      ))}
    </div>
  );
}
