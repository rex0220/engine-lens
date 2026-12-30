import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach } from 'vitest';
import { type Engine, initialState } from '../../src/engine';
import { BUILD_TEXTS, type Language, textFor } from '../../src/text';
import { Cutaway, type CutawayProps } from '../../src/ui/panels/Cutaway';
import { RotaryFigure } from '../../src/ui/panels/RotaryFigure';
import { TimingChart } from '../../src/ui/panels/TimingChart';
import { withState } from '../helpers';

// 断面図と時期の図を、画面に出さずに 1 枚ずつ描いて読む。

export const LANGUAGES = ['ja', 'en'] as const satisfies readonly Language[];
const SIZE = { width: 420, height: 400 };

// 読んだ図を、happy-dom は、次の仕事に移るまで捨てない。何千枚も読むので、テストごとに仕事を区切る
afterEach(() => new Promise<void>((done) => void setImmediate(done)));

/** 描いた図。動かさずに文字にしたものを読む */
export function drawn(element: ReactElement): SVGSVGElement {
  const holder = document.createElement('div');
  holder.innerHTML = renderToStaticMarkup(element);
  return holder.querySelector('svg')!;
}
export const shownAt = (engine: Engine, angle: number, omega = 100): CutawayProps['shown'] => ({ position: 1, state: withState(initialState(engine), { angle, omega }), events: [], elapsed: null });
interface Options {
  readonly size?: CutawayProps['size'];
  readonly language?: Language;
  readonly strongest?: number | null;
  readonly omega?: number;
}
export const figureOf = (engine: Engine, angle: number, { size = SIZE, language = 'ja', strongest = null, omega }: Options = {}): ReactElement => {
  const Figure = engine.rotor === null ? Cutaway : RotaryFigure;
  return <Figure engine={engine} shown={shownAt(engine, angle, omega)} cylinder={0} size={size} isSmall={false} strongest={strongest} returned={null} onChoose={() => {}} text={textFor(language, engine)} />;
};
export const timingOf = (engine: Engine, width = 420, language: Language = 'ja'): ReactElement => <TimingChart engine={engine} width={width} text={textFor(language, engine)} names={BUILD_TEXTS[language].timingChart} />;
export const numbers = (of: Element, ...names: readonly string[]): readonly number[] => names.map((name) => Number(of.getAttribute(name)));
export const viewOf = (svg: SVGSVGElement): readonly number[] => svg.getAttribute('viewBox')!.split(' ').map(Number);
