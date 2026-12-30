// 写した元と違う値の一覧と「戻す」が、意味の違う値を混ぜないか（3bR-07、設計書 11.3・11.9、付録 I.7）。使い方: node --import ./hooks.mjs check-meaning.mjs
import { parseEngine } from '../../src/engine/index.ts';
import { build } from '../../src/share/experiment.ts';
import { LAYOUT_IDS } from '../../src/share/layout.ts';
import { SAMPLE_IDS } from '../../src/samples/index.ts';
import { changeFuel, changeLayout } from './change.mjs';
import { changesOf, placesOf, restore } from './meaning.mjs';

const json = (id) => ({ format: 'engine-lens-engine', version: 1, ...JSON.parse(JSON.stringify(build(id).engine.definition)) });
const errorsOf = (each) => { const result = parseEngine({ ...each, name: '' }); return result.diagnostics.filter(({ kind, where }) => kind === 'error' && where !== 'name'); };
const leavesOf = (value, path = '') => (typeof value === 'object' && value !== null && path !== 'belt' ? Object.entries(value).flatMap(([key, each]) => leavesOf(each, path === '' ? key : `${path}.${key}`)) : [path]);
const counts = { 組: 0, 違う値: 0, 戻せる: 0, 戻すと範囲の外: 0, 欄の漏れ: 0, 戻しても違う: 0, 全部戻しても元にならない: 0 }; const outside = {}; const samples = [];
// 表に、定義のどの項目も入っているか（名前・形式・版・燃料・並び・ID を除く）
for (const id of SAMPLE_IDS) { const each = json(id); const places = [...placesOf(each).values()]; for (const path of leavesOf(each)) if (!/^(format|version|name|fuel|cylinders\.\d+\.(id|delay)|cylinders\.[1-9]\..*)$/.test(path) && !places.includes(path)) { counts.欄の漏れ += 1; samples.push(`${id} ${path}`); } }
for (const id of SAMPLE_IDS) for (const layout of LAYOUT_IDS) for (const fuel of ['gasoline', 'diesel', 'hydrogen']) {
  const source = json(id); const now = changeFuel(changeLayout(source, layout, true), fuel); counts.組 += 1;
  let all = now;
  for (const { name, before, canRestore } of changesOf(source, now)) {
    counts.違う値 += 1; if (!canRestore) continue; counts.戻せる += 1;
    const next = restore(source, now, name); all = restore(source, all, name);
    if (changesOf(source, next).some((each) => each.name === name)) { counts.戻しても違う += 1; samples.push(`${id} → ${layout} ${fuel}: ${name}`); }
    if (errorsOf(next).length > 0) { counts.戻すと範囲の外 += 1; outside[name] = (outside[name] ?? 0) + 1; }
  }
  // 形も燃料も同じなら、全部戻すと、元と同じ値になる
  if (all.fuel === source.fuel && ('rotor' in all) === ('rotor' in source) && changesOf(source, all).some(({ canRestore }) => canRestore)) counts.全部戻しても元にならない += 1;
}
console.log(JSON.stringify(counts), JSON.stringify(outside)); if (samples.length) console.log(samples.slice(0, 8).join('\n'));
const show = (title, source, now) => console.log(`${title}: ${changesOf(source, now).map(({ name, before, now: value, canRestore }) => `${name} ${JSON.stringify(before) ?? '無し'} → ${JSON.stringify(value) ?? '無し'}${canRestore ? '［戻す］' : ''}`).join('、')}`);
show('標準のアイドル → 軽油', json('idle-1'), changeFuel(json('idle-1'), 'diesel'));
show('標準のアイドル → ロータリー', json('idle-1'), changeLayout(json('idle-1'), 'rotary', true));
show('キック → 直列 4 気筒', json('kick-start-1'), changeLayout(json('kick-start-1'), '4', true));
