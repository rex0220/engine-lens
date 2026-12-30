import { renderToStaticMarkup } from 'react-dom/server.browser';
import { initialState } from '../../../src/engine';
import { SAMPLES } from '../../../src/samples';
import { buildEngine, sampleEngine, settingsOf } from '../../../src/share/experiment';
import { LAYOUT_IDS } from '../../../src/share/layout';
import { textFor } from '../../../src/text';
import { Cutaway } from '../../../src/ui/panels/Cutaway';
import { RotaryFigure } from '../../../src/ui/panels/RotaryFigure';
import { RowFigure } from '../../../src/ui/panels/RowFigure';

/** 押したときの部品の印（`data-pick`）は、見えないので除いて比べる */
const hash = (all: string): string => { const text = all.replace(/ data-pick="[^"]*"/g, ''); let h = 0x811c9dc5; for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0; return h.toString(16); };
/** 公開済みの実験と、組める並びのすべてで、15° ごとの図の文字を作り、並べる。寸法の案の前と後で、同じ文字かを見る */
export function linesOfFigures(lang: 'ja' | 'en'): string {
  const lines: string[] = [];
  for (const id of Object.keys(SAMPLES) as (keyof typeof SAMPLES)[]) for (const layout of ['own', ...LAYOUT_IDS]) {
    let engine; try { engine = layout === 'own' ? sampleEngine(id) : buildEngine(id, { ...settingsOf(id), layout } as never); } catch { continue; }
    if ('ok' in engine) { if (!(engine as any).ok) continue; engine = (engine as any).engine; }
    if (engine === null || engine === undefined || !('chambers' in engine)) continue;
    const text = textFor(lang, engine); const Figure = engine.rotor === null ? Cutaway : RotaryFigure; const start = initialState(engine);
    // 並びの図は、気筒を選び替えても枠の色が変わるだけなので、1 番だけ
    const shape = layout === 'own' ? settingsOf(id).layout : layout;
    if (engine.rotor === null && engine.chambers.length > 1) for (let angle = 0; angle < engine.period; angle += 15) for (const [mark, isSmall, size] of [['r', false, { width: 420, height: 480 }], ['q', false, { width: 340, height: 200 }], ['p', true, { width: 150, height: 170 }]] as const) lines.push(`${id} ${layout} 並び ${angle} ${mark} ${hash(renderToStaticMarkup(<RowFigure engine={engine} layout={shape as never} shown={{ position: 0, state: { ...start, angle }, elapsed: null, events: [] } as never} cylinder={0} size={size} isSmall={isSmall} onChoose={() => {}} text={text} />))}`);
    for (let cylinder = 0; cylinder < engine.chambers.length; cylinder++) for (let angle = 0; angle < engine.period; angle += 15) for (const isSmall of [false, true]) {
      const size = isSmall ? { width: 150, height: 170 } : { width: 420, height: 480 };
      lines.push(`${id} ${layout} ${cylinder} ${angle} ${isSmall ? 's' : 'l'} ${hash(renderToStaticMarkup(<Figure engine={engine} shown={{ position: 0, state: { ...start, angle }, elapsed: null, events: [] } as never} cylinder={cylinder} size={size} isSmall={isSmall} strongest={null} returned={null} onChoose={() => {}} text={text} />))}`);
    }
  }
  // 「組み替え」で、バランサー軸と圧縮比を替えた 1 気筒。「振動」のタブの文字（台を揺らす力）が出る図と、小さい窓の大きさも（3bR-05）
  for (const id of (Object.keys(SAMPLES) as (keyof typeof SAMPLES)[]).filter((each) => SAMPLES[each].layout === '1')) for (const shaft of [0, 0.5, 1]) for (const ratio of [4, 12, 25]) {
    let engine; try { engine = buildEngine(id, { ...settingsOf(id), shaft, ratio } as never) as any; } catch { continue; }
    if ('ok' in engine) { if (!engine.ok) continue; engine = engine.engine; }
    if (engine === null || !('chambers' in engine)) continue;
    const text = textFor(lang, engine); const start = initialState(engine);
    for (const size of [{ width: 587, height: 394 }, { width: 300, height: 330 }, { width: 282, height: 208 }]) for (const strongest of [null, 5000]) for (let angle = 15; angle < 720; angle += 90)
      lines.push(`${id} 軸 ${shaft} 圧縮比 ${ratio} ${size.width} ${strongest} ${angle} ${hash(renderToStaticMarkup(<Cutaway engine={engine} shown={{ position: 0, state: { ...start, angle }, elapsed: null, events: [] } as never} cylinder={0} size={size} isSmall={false} strongest={strongest} returned={null} text={text} />))}`);
  }
  return lines.join('\n');
}
