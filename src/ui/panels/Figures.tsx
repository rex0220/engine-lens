import { AMBIENT } from '../../engine';
import type { Text } from '../../text';
import { pressure, UNITS } from '../../text/format';
import { type PlayerHandle, useShown } from '../hooks/use-player';
import { useSize } from '../hooks/use-size';
import { type Figure, FIGURES, type Look, type Wave, WAVES } from '../../share/look';
import { Segments } from './Button';
import { Cutaway, GAS, gasName } from './Cutaway';
import { Panel } from './Panel';
import { PvChart } from './PvChart';
import { WaveChart } from './WaveChart';

/** 大きさがまだ分からないときの、仮の大きさ（ピクセル） */
const ASSUMED = { width: 480, height: 360 } as const;

interface FiguresProps {
  readonly handle: PlayerHandle;
  readonly look: Look;
  readonly text: Text;
}

/** 図 1 つ。描画のたびに、これだけを描き直す。 */
function Drawing({ figure, handle, look: { wave, tab }, isSmall, text }: FiguresProps & { readonly figure: Figure; readonly isSmall: boolean }) {
  const shown = useShown(handle);
  const [measured, measure] = useSize();
  const size = measured ?? ASSUMED;
  const common = { engine: handle.player.engine, shown, size, isSmall, text };
  const draw = () => {
    if (size.width === 0 || size.height === 0) return null; // 狭い窓では、小さい図を出さない
    const span = handle.recent.at(shown.position);
    if (figure === 'section') {
      const strongest = tab === 'vibration' ? Math.max(0, ...[...span.far, ...span.near].map(({ strongestShake }) => strongestShake)) : null;
      return <Cutaway {...common} strongest={strongest} />;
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
function Caption({ figure, wave, text }: { readonly figure: Figure; readonly wave: Wave; readonly text: Text }) {
  if (figure === 'section') return text.cutaway.note;
  if (figure === 'wave') return `${text.wave.note}${wave === 'torque' ? text.wave.torqueNote : ''}`;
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

/** 大きい図の欄。どの図を大きく見るかと、波形の縦軸を選ぶ（UI-01）。 */
export function FigurePanel({ handle, look, onLook, text }: FiguresProps & { readonly onLook: (changes: Partial<Look>) => void }) {
  const { figure, wave } = look;
  const { figures: t, wave: w } = text;
  return (
    <Panel
      title={t.names[figure]}
      area="figure"
      tools={
        <>
          <Segments label={t.title} current={figure} choices={FIGURES.map((key) => ({ key, label: t.names[key] }))} onChoose={(key) => onLook({ figure: key })} isCompact />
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
        <Drawing key={figure} figure={figure} handle={handle} look={look} isSmall={false} text={text} />
        <p className="text-xs text-muted">
          <Caption figure={figure} wave={wave} text={text} />
        </p>
      </div>
    </Panel>
  );
}

/** 小さい図の欄。大きく見ていない 2 つを出す。 */
export function MiniFigures({ handle, look, text }: FiguresProps) {
  const { figure: chosen, wave } = look;
  const { names, named } = text.figures;
  const { engine, shown } = handle.player;
  const headings: Readonly<Record<Figure, string>> = {
    section: named(names.section, gasName(engine, shown.state, text)),
    wave: named(names.wave, text.wave.quantities[wave]),
    pv: names.pv,
  };
  return (
    <div className="minis">
      {FIGURES.filter((figure) => figure !== chosen).map((figure) => (
        <Panel key={figure} title={names[figure]} heading={headings[figure]}>
          <div className="flex h-full flex-col">
            <Drawing figure={figure} handle={handle} look={look} isSmall text={text} />
          </div>
        </Panel>
      ))}
    </div>
  );
}
