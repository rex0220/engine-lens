// 実験を、製品の計算のまま進めて、途中の値を取り出す（設計書 12.5、付録 J.1）。製品のファイルは変えない。
import { advance, initialState, inspect, NOTCH } from './names.mjs';
import { build, settingsOf } from '../../src/share/experiment.ts';

/** 実験を組み立てて、`cycles` サイクル進める。`changes` は、組み立てる値の違い */
export function play(id, changes = {}, cycles = 1) {
  const { engine } = build(id, { ...settingsOf(id), ...changes });
  const sections = []; let state = initialState(engine); let halt = null;
  while (state.cycle < cycles && sections.length < 1e5) {
    const moved = advance(engine, state);
    if (moved.type !== 'moved') { halt = moved.type; break; }
    sections.push({ from: state, to: moved.next, events: moved.events, balance: moved.balance, returned: moved.returned }); state = moved.next;
  }
  const first = initialState(engine);
  return { engine, sections, state, halt, first, events: sections.flatMap(({ from, events }) => events.map((each) => ({ ...each, cycle: from.cycle }))) };
}
/** 気筒 `cylinder` のガスの仕事。`from`〜`to` は、気筒の角度（度。1 サイクル目から続けて数える） */
export function work({ engine, sections }, from, to, cylinder = 0, cycle = 0) {
  return sections.reduce((sum, { from: a, to: b, balance }) => {
    const at = a.angle + engine.period * (a.cycle - cycle); const end = b.angle + engine.period * (b.cycle - cycle);
    return at >= from - 1e-6 && end <= to + 1e-6 && end > at ? sum + balance.chambers[cylinder].gasWork : sum;
  }, 0);
}
export const energyAt = ({ engine, sections, first }, angle, cycle = 0) => { const found = angle === 0 && cycle === 0 ? first : sections.find(({ to }) => to.cycle === cycle && Math.abs(to.angle - angle) < 1e-6)?.to; return found === undefined ? null : inspect(engine, found).kineticEnergy; };
export const f = (value, digits = 2) => (value === null || value === undefined ? '—' : value.toFixed(digits));
export { inspect, NOTCH };
