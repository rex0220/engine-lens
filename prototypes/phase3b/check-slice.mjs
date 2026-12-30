// 検査を、15° の区間ごとに分けたときに、1 回に止まる時間（BLD-09、AD-66、設計書 11.4、付録 I.1）。長いのは、2 番から後の気筒の初めの状態を作るところ。
// 使い方: node --import ./hooks.mjs check-slice.mjs 種類 種 個数
import { advance, initialState, parseEngine } from '../../src/engine/index.ts';
import { definitionOf, randomOf } from './random.mjs';

/** src/engine/start.ts の turned() と同じ道を、1 区間ずつ時間を計りながら */
export function piecesOf(engine) {
  const start = initialState(engine); const times = [];
  for (const chamber of engine.chambers.slice(1)) {
    const alone = { ...engine, inertia: 1e9, chambers: [{ ...chamber, delay: 0 }], valveStops: engine.valveStops.filter(({ cylinder }) => cylinder === 0) };
    let state = { ...start, chambers: [start.chambers[0]] };
    while (state.angle !== engine.period - chamber.delay) { const from = performance.now(); const result = advance(alone, state); times.push(performance.now() - from); if (result.type !== 'moved') break; state = result.next; }
  }
  return times;
}
const [kind, first, count] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4])];
const tools = randomOf(first * 65537 + 7); const rows = [];
for (let i = 0; i < count; i += 1) {
  const { json } = definitionOf(kind, tools);
  const from = performance.now(); const { engine } = parseEngine(json); const whole = performance.now() - from;
  const pieces = piecesOf(engine); rows.push({ whole, longest: Math.max(0, ...pieces), rest: Math.max(0, whole - pieces.reduce((a, b) => a + b, 0)), count: pieces.length });
}
const at = (key, share) => { const list = rows.map((row) => row[key]).sort((a, b) => a - b); return list[Math.min(list.length - 1, Math.floor(list.length * share))].toFixed(1); };
console.log(`${kind} 種 ${first}、${count} 個、${rows[0].count} 区間: 検査の全体 中央 ${at('whole', 0.5)} 99% ${at('whole', 0.99)} 最大 ${at('whole', 1)} ミリ秒｜1 区間のいちばん長いもの 中央 ${at('longest', 0.5)} 99% ${at('longest', 0.99)} 最大 ${at('longest', 1)} ミリ秒`);
