import { type MouseEvent, useMemo } from 'react';
import { type Engine, isHydrogen } from '../../engine';
import type { PartKey } from '../../share/fields';
import { type Language, textFor } from '../../text';
import { useSize } from '../hooks/use-size';
import { sceneOf } from '../model/scene';
import { volumesOf } from '../model/volumes';
import { Cutaway } from './Cutaway';
import { Panel } from './Panel';
import { partAt } from './pick';
import { RotaryFigure } from './RotaryFigure';
import { TIMING_HEIGHT, TimingChart } from './TimingChart';
import { cc, type Words } from './words';

// 「作る」の図: 断面図と、時期の図と、容積の数（BLD-02、docs/architecture.md 11.5）。

/** 容積の数の行。ロータリーは、部屋の数を掛けず、出力軸 2 回転ぶんを書く（3bB-01） */
export function volumesText(engine: Engine, { t: { figure: t } }: Words): string {
  const { definition } = engine;
  const { least, one, turns } = volumesOf(engine);
  if (!('cylinders' in definition)) return t.rotary(cc(one), cc(turns), cc(least));
  const { cylinders } = definition;
  if (cylinders.length === 1) return t.single(cc(one), cc(least));
  const order = [...cylinders].sort((one, other) => one.delay - other.delay).map(({ id }) => id);
  return t.multi(cc(one), cc(turns), cc(least), order.join('-'));
}
function captionOf(engine: Engine, { t: { figure: t }, text: { gap } }: Words): string {
  const { captions } = t;
  if (engine.rotor !== null) return captions.rotary;
  if (engine.valveTrain !== null) return captions.belt;
  return isHydrogen(engine) ? `${captions.piston}${gap}${t.hotSpot}` : captions.piston;
}

interface BuildFigureProps {
  /** 検査を通った、最後のエンジン。まだ無ければ null */
  readonly engine: Engine | null;
  /** いまの作りかけが、検査を通っていないか */
  readonly isStale: boolean;
  readonly chosen: PartKey;
  readonly onPick: (part: PartKey) => void;
  readonly language: Language;
  readonly words: Words;
}

export function BuildFigure({ engine, isStale, chosen, onPick, language, words }: BuildFigureProps) {
  const [size, measure] = useSize();
  const { t: { figure: t, timingChart } } = words;
  const shown = useMemo(() => (engine === null ? null : sceneOf(engine, chosen)), [engine, chosen]);
  if (engine === null || shown === null) {
    return (
      <Panel title={t.title} area="draw">
        <p className="text-xs text-muted">{t.none}</p>
      </Panel>
    );
  }
  const text = textFor(language, engine);
  const common = { engine, shown, cylinder: 0, isSmall: false, strongest: null, text };
  const pick = ({ target }: MouseEvent): void => {
    const part = target instanceof Element ? partAt(target) : null;
    if (part !== null) onPick(part);
  };
  const isDrawn = size !== null && size.width > 0 && size.height > 0;
  const Drawn = engine.rotor === null ? Cutaway : RotaryFigure;
  return (
    <Panel title={t.title} area="draw">
      {/* 図の部品には、キーボードで移れない。同じことが、部品の名前のボタンでできる（BLD-10） */}
      <div className={`pick pick-${chosen} relative flex h-full flex-col gap-1`} onClick={pick}>
        <div ref={measure} className={`shape relative ${isStale ? 'opacity-45' : ''}`}>
          <div className="absolute inset-0">{isDrawn ? <Drawn {...common} size={size} returned={null} onChoose={() => {}} /> : null}</div>
        </div>
        {/* 図の大きさを変えないように、上に重ねて出す */}
        {isStale ? <p className="absolute inset-x-0 top-0 rounded border border-changed bg-panel px-1.5 text-xs leading-5 text-changed">{t.stale}</p> : null}
        <div style={{ height: TIMING_HEIGHT }} className={`shrink-0 ${isStale ? 'opacity-45' : ''}`}>
          {isDrawn ? <TimingChart engine={engine} width={size.width} text={text} names={timingChart} /> : null}
        </div>
        <p className="text-xs font-semibold wrap-anywhere">{volumesText(engine, words)}</p>
        <p className="text-xs text-muted">{captionOf(engine, words)}</p>
      </div>
    </Panel>
  );
}
