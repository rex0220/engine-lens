import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { type Engine, initialState, parseEngine } from '../../../src/engine';
import { SAMPLES } from '../../../src/samples';
import { textFor } from '../../../src/text';
import { Cutaway } from '../../../src/ui/panels/Cutaway';
import { RotaryFigure } from '../../../src/ui/panels/RotaryFigure';
import { RowFigure } from '../../../src/ui/panels/RowFigure';
import { LAYOUTS } from '../../../src/share/layout';

type Json = Record<string, any>;
const of = (id: keyof typeof SAMPLES, change: (json: Json) => void): Json => { const json = structuredClone(SAMPLES[id].definition) as Json; change(json); return json; };
/** 気筒の寸法を変え、面積を同じ割合にする */
const piston = (bore: number, stroke: number, rod: number, ratio = 10) => of('idle-1', (json) => {
  const share = (bore / 70) ** 2;
  Object.assign(json.cylinders[0], { bore, stroke, rod, compressionRatio: ratio });
  json.intake.area *= share; json.intake.throttleArea *= share; json.exhaust.area *= share;
});
const rotary = (eccentricity: number, radius: number, width: number, ratio: number, times: Partial<Record<'io' | 'ic' | 'eo' | 'ec', number>> = {}) => of('rotary-1', (json) => {
  Object.assign(json.rotor, { eccentricity, radius, width, compressionRatio: ratio });
  const share = (radius * width) / (60.2 * 46.5);
  json.intake.area *= share; json.intake.throttleArea *= share; json.exhaust.area *= share;
  json.intake.open = times.io ?? 32; json.intake.close = times.ic ?? 310; json.exhaust.open = times.eo ?? 735; json.exhaust.close = times.ec ?? 1118;
});
const belt = (bore: number, stroke: number, lift: number) => of('belt-1', (json) => { const share = (bore / 70) ** 2; Object.assign(json.cylinders[0], { bore, stroke, rod: stroke * 1.85 }); json.belt.lift = lift; json.belt.slip = 0; json.intake.area *= share; json.intake.throttleArea *= share; json.exhaust.area *= share; });

const shafted = (json: Json): Json => { json.balancer.shaft = 1; return json; };

const CASES: readonly (readonly [string, Json, number])[] = [
  ['標準 70×65×120', piston(70, 65, 120), 60],
  ['内径 20・行程 65', piston(20, 65, 120), 60],
  ['内径 200・行程 65', piston(200, 65, 120), 60],
  ['行程 20・ロッド 20', piston(70, 20, 20), 60],
  ['行程 200・ロッド 200', piston(70, 200, 200), 60],
  ['行程 200・ロッド 1000', piston(70, 200, 1000), 60],
  ['内径 20・行程 200・ロッド 1000', piston(20, 200, 1000), 60],
  ['内径 200・行程 20・ロッド 20', piston(200, 20, 20), 60],
  ['内径 100・行程 100・ロッド 160（1L 級）', piston(100, 100, 160), 60],
  ['ベルト 内径 20・揚程 15', belt(20, 20, 15), 105],
  ['ベルト 内径 200・揚程 1', belt(200, 100, 1), 105],
  ['ベルト 内径 40・揚程 15', belt(40, 60, 15), 105],
  ['ベルト 内径 200・揚程 15', belt(200, 100, 15), 105],
  ['ベルト＋軸 100% 標準', shafted(belt(70, 65, 9)), 105],
  ['ベルト＋軸 100% 内径 200・行程 20', shafted(belt(200, 20, 1)), 105],
  ['ベルト＋軸 100% 内径 200・行程 100', shafted(belt(200, 100, 15)), 105],
  ['ベルト＋軸 100% 内径 100・行程 40', shafted(belt(100, 40, 9)), 105],
  ['ロータリー標準', rotary(8.6, 60.2, 46.5, 10), 60],
  ['ロータリー R=20 e=3', rotary(3, 20, 46.5, 10), 60],
  ['ロータリー R=250 e=25', rotary(25, 250, 80, 10), 60],
  ['ロータリー R÷e=5', rotary(12, 60, 46.5, 10), 60],
  ['ロータリー R÷e=11 圧縮比 18', rotary(6, 66, 46.5, 18), 60],
  ['ロータリー 吸気 -60〜250 圧縮比 14', rotary(8.6, 60.2, 46.5, 14, { io: -60, ic: 250 }), 60],
];
const SIZE = { width: 300, height: 330 };
/** 並びの図。1 気筒の形を、そのまま並べる */
const row = (layout: '2-180' | '4' | '6', bore: number, stroke: number, rod: number): Json => { const json = piston(bore, stroke, rod); return { ...json, cylinders: LAYOUTS[layout].delays.map((delay, i) => ({ ...json.cylinders[0], id: String(i + 1), delay })) }; };
const ROWS: readonly (readonly [string, '2-180' | '4' | '6', Json])[] = [
  ['4 気筒 標準', '4', row('4', 70, 65, 120)],
  ['4 気筒 20×200×1000', '4', row('4', 20, 200, 1000)],
  ['4 気筒 200×20×20', '4', row('4', 200, 20, 20)],
  ['6 気筒 20×200×1000', '6', row('6', 20, 200, 1000)],
  ['6 気筒 20×200×200', '6', row('6', 20, 200, 200)],
  ['2 気筒 70×200×200', '2-180', row('2-180', 70, 200, 200)],
  ['6 気筒 200×20×100', '6', row('6', 200, 20, 100)],
];
const BELTS: readonly (readonly [string, Json])[] = [['ベルト 標準', belt(70, 65, 9)], ['ベルト 20・揚程 15', belt(20, 20, 15)], ['ベルト 20×100・揚程 15', belt(20, 100, 15)], ['ベルト 40・揚程 15', belt(40, 60, 15)], ['ベルト 200・揚程 1', belt(200, 100, 1)], ['ベルト 200・揚程 15', belt(200, 100, 15)]];

/** 1 サイクルを 15° ずつ、2 つの大きさで描き、枠や図からはみ出すものを数える（3bB-02、付録 I.2） */
export function sweepOf(): string {
  const lines: string[] = []; const holder = document.createElement('div'); holder.style.cssText = 'position:absolute;left:0;top:0'; document.body.append(holder); const root = createRoot(holder);
  const box = (selector: string) => holder.querySelector(selector)?.getBoundingClientRect();
  const draw = (json: Json, angle: number, size: { readonly width: number; readonly height: number }, layout?: '2-180' | '4' | '6') => {
    const result = parseEngine(json); if (!result.ok) return false; const { engine } = result;
    const shown = { position: 0, state: { ...initialState(engine), angle }, elapsed: null, events: [] } as never; const common = { engine, shown, cylinder: 0, size, onChoose: () => {}, text: textFor('ja', engine) };
    flushSync(() => root.render(<div style={size}>{layout === undefined ? <Cutaway {...common} isSmall={false} strongest={null} returned={null} /> : <RowFigure {...common} layout={layout} isSmall={false} />}</div>)); return true;
  };
  for (const [name, json] of BELTS) {
    let [seen, hidden] = [0, 0]; const refused = new Set<string>();
    for (const size of [SIZE, { width: 420, height: 480 }]) for (let angle = 0; angle < 720; angle += 15) {
      if (!draw(json, angle, size)) { refused.add('検査を通らない'); continue; }
      const [frame, valve] = [box('[data-part=closeup-frame]'), box('[data-part=closeup-valve]')]; if (frame === undefined || valve === undefined) continue;
      seen += 1; if (valve.bottom > frame.bottom || valve.bottom < frame.top) hidden += 1;
    }
    lines.push(`${name}: 拡大図 ${seen} 枚、弁の下の面が枠の外 ${hidden}${[...refused].join()}`);
  }
  for (const [name, layout, json] of ROWS) {
    let [seen, over, near] = [0, 0, 0];
    for (const size of [SIZE, { width: 420, height: 480 }]) for (let angle = 0; angle < 720; angle += 15) {
      if (!draw(json, angle, size, layout)) { lines.push(`${name}: 検査を通らない`); return lines.join('\n'); }
      seen += 1; const cells = [...holder.querySelectorAll('[data-cylinder]')]; const chart = holder.querySelector('[data-row]')?.getBoundingClientRect();
      if (cells.some((cell) => [...cell.querySelectorAll('[data-part=web],[data-part=rod],[data-part=piston]')].some((part) => part.getBoundingClientRect().bottom > (chart?.top ?? Infinity)))) over += 1;
      const titles = cells.map((cell) => cell.querySelector('text')!.getBoundingClientRect()); if (titles.some((title, i) => i > 0 && title.left < titles[i - 1]!.right + 2)) near += 1;
    }
    lines.push(`${name}: 並びの図 ${seen} 枚、部品が一覧に重なる ${over}、番号が重なる ${near}`);
  }
  root.unmount(); holder.remove(); return lines.join('\n');
}

/** ベルトの拡大図とバランサー軸を一緒に出し、図の左の列（枠、数値の行、軸、台を揺らす力）の、文字と形の重なりを数える（3bR-05、付録 I.2）。`?view=column&lang=en` */
export function columnOf(lang: 'ja' | 'en'): string {
  const lines: string[] = []; const holder = document.createElement('div'); holder.style.cssText = 'position:absolute;left:0;top:0'; document.body.append(holder); const root = createRoot(holder);
  type Box = { readonly name: string; readonly isText: boolean; readonly x: readonly [number, number]; readonly y: readonly [number, number] };
  for (const shaft of [0, 0.5, 1]) for (const size of [{ width: 587, height: 394 }, { width: 300, height: 330 }, { width: 282, height: 208 }]) for (const strongest of [null, 5000]) {
    let [seen, hit, cut] = [0, 0, 0]; const kinds: Record<string, number> = {}; const examples: string[] = [];
    for (const bore of [20, 40, 70, 100, 200]) for (const stroke of [20, 65, 130, 200]) for (const times of [1, 1.8, 5]) for (const ratio of [4, 10, 25]) for (const lift of [1, 15]) for (const angle of [15, 105, 555]) {
      const json = belt(bore, stroke, lift); Object.assign(json.cylinders[0], { rod: stroke * times, compressionRatio: ratio }); json.balancer.shaft = shaft;
      const result = parseEngine(json); if (!result.ok) { kinds['検査を通らない'] = (kinds['検査を通らない'] ?? 0) + 1; continue; } const { engine } = result;
      flushSync(() => root.render(<div style={size}><Cutaway engine={engine} shown={{ position: 0, state: { ...initialState(engine), angle }, elapsed: null, events: [] } as never} cylinder={0} size={size} isSmall={false} strongest={strongest} returned={null} text={textFor(lang, engine)} /></div>));
      const svg = holder.querySelector('svg')!; const view = svg.viewBox.baseVal; const boxes: Box[] = []; seen += 1;
      for (const each of svg.querySelectorAll('text')) { if (each.dataset.part === 'closeup-zoom') continue; const box = each.getBBox(); const font = parseFloat(getComputedStyle(each).fontSize); const y = Number(each.getAttribute('y')); if (box.width > 0) boxes.push({ name: each.dataset.part ?? each.textContent!, isText: true, x: [box.x, box.x + box.width], y: [y - font * 0.8, y + font * 0.08] }); }
      const frame = svg.querySelector('[data-part=closeup-frame]')!; const at = (key: string) => Number(frame.getAttribute(key)); boxes.push({ name: '枠', isText: false, x: [at('x'), at('x') + at('width')], y: [at('y'), at('y') + at('height')] });
      const wheel = svg.querySelector('[data-part=shaft]'); if (wheel !== null) { const [x, y] = wheel.getAttribute('transform')!.match(/-?[\d.]+/g)!.map(Number) as [number, number]; const r = Math.max(24 * Math.sqrt(shaft), 9); boxes.push({ name: '軸', isText: false, x: [x - r, x + r], y: [y - r, y + r] }); }
      const radius = Number(svg.querySelector('[data-part=flywheel]')!.getAttribute('r'));
      const least = 0.5 / (holder.firstElementChild!.getBoundingClientRect().width / view.width); let bad = false; if (-radius < view.y - least || radius > view.y + view.height + least) { cut += 1; kinds['切れる: はずみ車'] = (kinds['切れる: はずみ車'] ?? 0) + 1; }
      for (const [i, a] of boxes.entries()) { if (a.isText && (a.y[1] > view.y + view.height + least || a.y[0] < view.y - least || a.x[0] < view.x - least || a.x[1] > view.x + view.width + least)) { cut += 1; kinds[`切れる: ${a.name}`] = (kinds[`切れる: ${a.name}`] ?? 0) + 1; }
        for (const b of boxes.slice(i + 1)) if (Math.min(a.x[1], b.x[1]) - Math.max(a.x[0], b.x[0]) > least && Math.min(a.y[1], b.y[1]) - Math.max(a.y[0], b.y[0]) > least) { bad = true; const kind = `${a.name}・${b.name}`; kinds[kind] = (kinds[kind] ?? 0) + 1; } }
      if (bad) { hit += 1; if (examples.length < 3) examples.push(`${bore}×${stroke}×${stroke * times} ε${ratio}`); }
    }
    lines.push(`${lang} 軸 ${shaft * 100}% ${size.width}×${size.height} 揺らす力 ${strongest === null ? '無し' : 'あり'}: ${seen} 枚、重なる ${hit}、切れるもの ${cut} ${JSON.stringify(kinds)} ${examples.join('、')}`);
  }
  root.unmount(); holder.remove(); return lines.join('\n');
}

export function Extremes() {
  const params = new URLSearchParams(location.search);
  const text = (engine: Engine) => textFor(params.get('lang') === 'en' ? 'en' : 'ja', engine);
  return (
    <div className="flex flex-wrap gap-2 p-2 text-xs">
      {CASES.map(([name, json, angle]) => {
        const result = parseEngine(json);
        if (!result.ok) return <pre key={name} className="w-75 whitespace-pre-wrap">{name}{JSON.stringify(result.diagnostics, null, 1)}</pre>;
        const { engine } = result;
        const state = { ...initialState(engine), angle };
        const shown = { position: 0, state, elapsed: null, events: [] };
        const Figure = engine.rotor === null ? Cutaway : RotaryFigure;
        return (
          <div key={name} className="border border-line bg-panel">
            <p>{name}</p>
            <div style={SIZE}><Figure engine={engine} shown={shown as never} cylinder={0} size={SIZE} isSmall={false} strongest={name.includes('軸') ? 5000 : null} returned={null} onChoose={() => {}} text={text(engine)} /></div>
          </div>
        );
      })}
      {ROWS.map(([name, layout, json]) => {
        const result = parseEngine(json); if (!result.ok) return <pre key={name}>{name}{JSON.stringify(result.diagnostics)}</pre>;
        const shown = { position: 0, state: { ...initialState(result.engine), angle: 60 }, elapsed: null, events: [] } as never;
        return <div key={name} className="border border-line bg-panel"><p>{name}</p><div style={SIZE}><RowFigure engine={result.engine} layout={layout} shown={shown} cylinder={0} onChoose={() => {}} size={SIZE} isSmall={false} text={text(result.engine)} /></div></div>;
      })}
    </div>
  );
}
