import { renderToStaticMarkup } from 'react-dom/server.browser';
import { type Engine, initialState, parseEngine } from '../../../src/engine';
import { SAMPLES } from '../../../src/samples';
import { sampleEngine } from '../../../src/share/experiment';
import { textFor } from '../../../src/text';
import { Cutaway } from '../../../src/ui/panels/Cutaway';
import { RotaryFigure } from '../../../src/ui/panels/RotaryFigure';
import { get, type Json, partsOf, put } from './fields';
import { Timing } from './Timing';

/** 図の 3 つの所。断面図は 1 サイクルを 15° おきに、時期の図、容積の数 */
function placesOf(engine: Engine): readonly string[] {
  const text = textFor('ja', engine); const start = initialState(engine); const Figure = engine.rotor === null ? Cutaway : RotaryFigure;
  const angles = Array.from({ length: engine.period / 15 }, (_, i) => i * 15);
  const shape = angles.map((angle) => renderToStaticMarkup(<Figure engine={engine} shown={{ position: 0, state: { ...start, angle }, elapsed: null, events: [] } as never} cylinder={0} size={{ width: 420, height: 480 }} isSmall={false} strongest={null} returned={null} onChoose={() => {}} text={text} />)).join('');
  const [least, most] = [0, engine.period / 4].map((angle) => (engine.chambers[0].shapeAt(angle).volume * 1e6).toFixed(1));
  return [shape, renderToStaticMarkup(<Timing engine={engine} text={text} language="ja" width={420} onPick={() => {}} />), `${most} ${least} ${engine.chambers.length}`];
}
/** 欄を 1 つだけ変えて、どこが変わるかを並べる（3bB-15、設計書 11.5） */
export function effectsOf(): string {
  const lines: string[] = [];
  for (const id of ['idle-1', 'knock-1', 'belt-1', 'diesel-idle-1', 'hydrogen-idle-1', 'twin-1', 'rotary-1'] as (keyof typeof SAMPLES)[]) {
    const json: Json = { format: 'engine-lens-engine', version: 1, ...structuredClone(sampleEngine(id).definition) };
    const before = placesOf(sampleEngine(id));
    for (const part of partsOf(json)) for (const { path, ja, choices, kind } of part.fields) {
      const value = get(json, path); if (value === undefined || path === 'layout' || path === 'fuel') continue;
      const tries = typeof value === 'number' ? [value * 1.1, value * 0.9, value + 5, value - 1, value + 1, value * 0.5].filter((next) => next !== value) : typeof value === 'boolean' ? [!value] : choices !== undefined ? Object.keys(choices).filter((key) => key !== value) : [`${value}2`];
      const engine = tries.map((next) => parseEngine(put(json, path, next))).find((result) => result.ok);
      if (engine === undefined || !engine.ok) { lines.push(`${id} ${part.ja}/${ja}: 通る値が見つからない ${kind ?? ''}`); continue; }
      const after = placesOf(engine.engine);
      lines.push(`${id} ${part.ja}/${ja}: ${['断面図', '時期の図', '容積の数'].filter((_, i) => before[i] !== after[i]).join('・') || '変わらない'}`);
    }
  }
  return lines.join('\n');
}
