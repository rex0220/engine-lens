import { type Engine, initialState, parseEngine } from '../../../src/engine';
import { SAMPLES } from '../../../src/samples';
import { textFor } from '../../../src/text';
import { Cutaway } from '../../../src/ui/panels/Cutaway';
import { RotaryFigure } from '../../../src/ui/panels/RotaryFigure';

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
  ['ロータリー標準', rotary(8.6, 60.2, 46.5, 10), 60],
  ['ロータリー R=20 e=3', rotary(3, 20, 46.5, 10), 60],
  ['ロータリー R=250 e=25', rotary(25, 250, 80, 10), 60],
  ['ロータリー R÷e=5', rotary(12, 60, 46.5, 10), 60],
  ['ロータリー R÷e=11 圧縮比 18', rotary(6, 66, 46.5, 18), 60],
  ['ロータリー 吸気 -60〜250 圧縮比 14', rotary(8.6, 60.2, 46.5, 14, { io: -60, ic: 250 }), 60],
];
const SIZE = { width: 300, height: 330 };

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
            <div style={SIZE}><Figure engine={engine} shown={shown as never} cylinder={0} size={SIZE} isSmall={false} strongest={null} returned={null} onChoose={() => {}} text={text(engine)} /></div>
          </div>
        );
      })}
    </div>
  );
}
