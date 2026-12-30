// 並びと燃料を替える道すべてで、書けない項目が残らないか（3bA-06、設計書 11.3・11.9、付録 I.7）。使い方: node --import ./hooks.mjs check-change.mjs
import { parseEngine } from '../../src/engine/index.ts';
import { build } from '../../src/share/experiment.ts';
import { LAYOUT_IDS } from '../../src/share/layout.ts';
import { SAMPLE_IDS } from '../../src/samples/index.ts';
import { changeFuel, changeLayout, differences } from './change.mjs';
import { definitionOf, KINDS, randomOf } from './random.mjs';

const FUELS = ['gasoline', 'diesel', 'hydrogen'];
const json = (definition) => ({ format: 'engine-lens-engine', version: 1, ...JSON.parse(JSON.stringify(definition)) });
const look = (each) => { const result = parseEngine(JSON.parse(JSON.stringify(each))); return result.ok ? ['通る', ''] : [result.diagnostics.some(({ kind }) => kind === 'error') ? 'エラー' : '未対応', result.diagnostics.map(({ where, message }) => `${where} ${message}`).join('／')]; };
const count = (list, value) => list.filter((each) => each === value).length;

// 6 つの並び × 3 つの燃料の、どれからどれへも
const [start, states] = [json(build('idle-1').engine.definition), []];
for (const layout of LAYOUT_IDS) for (const fuel of FUELS) states.push(changeFuel(changeLayout(start, layout, true), fuel));
for (const isSame of [true, false]) {
  const ends = []; const errors = [];
  for (const from of states) {
    for (const layout of LAYOUT_IDS) { const next = changeLayout(from, layout, isSame); if (next !== from) { const [end, why] = look(next); ends.push(end); if (end === 'エラー') errors.push(why); } }
    for (const fuel of FUELS) { const next = changeFuel(from, fuel); if (next !== from) { const [end, why] = look(next); ends.push(end); if (end === 'エラー') errors.push(why); } }
  }
  console.log(`標準のアイドルから、${isSame ? '1 気筒の大きさをそのまま' : '合計をそろえる'}: ${ends.length} 通り。通る ${count(ends, '通る')}、未対応 ${count(ends, '未対応')}、エラー ${count(ends, 'エラー')}`); if (errors.length) console.log(errors.slice(0, 5).join('\n'));
}
// 15 の実験と、でたらめな定義から、1 回替える
for (const [name, from] of [['15 の実験', SAMPLE_IDS.map((id) => json(build(id).engine.definition))], ['でたらめな定義 500 個', KINDS.flatMap((kind, k) => Array.from({ length: 50 }, (_, i) => definitionOf(kind, randomOf(52000 + 100 * k + i)).json))]]) for (const isSame of [true, false]) {
  const ends = []; const errors = {};
  for (const each of from) for (const next of [...LAYOUT_IDS.map((layout) => changeLayout(each, layout, isSame)), ...FUELS.map((fuel) => changeFuel(each, fuel))]) if (next !== each) { const [end, why] = look(next); ends.push(end); if (end === 'エラー') for (const one of why.split('／')) { const place = one.split(' ')[0].replace(/\[\d\]/, ''); errors[place] = (errors[place] ?? 0) + 1; } }
  console.log(`${name}、${isSame ? 'そのまま' : 'そろえる'}: ${ends.length} 通り。通る ${count(ends, '通る')}、未対応 ${count(ends, '未対応')}、エラー ${count(ends, 'エラー')} ${JSON.stringify(errors)}`);
}
const show = (name, a, b) => console.log(`${name}: ${differences(a, b).map(([path, x, y]) => `${path} ${JSON.stringify(x)} → ${JSON.stringify(y)}`).join('、')}`);
const kick = json(build('kick-start-1').engine.definition); show('キック → 直列 2 気筒（360°）、そのまま', kick, changeLayout(kick, '2-360', true));
const diesel = json(build('diesel-idle-1').engine.definition); show('軽油 → ガソリン', diesel, changeFuel(diesel, 'gasoline')); show('軽油 → ロータリー', diesel, changeLayout(diesel, 'rotary', true));
const rotary = json(build('rotary-1').engine.definition); show('ロータリー → 直列 4 気筒', rotary, changeLayout(rotary, '4', true));
