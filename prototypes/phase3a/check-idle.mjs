// アイドルの候補（10.4）。引数: compare・throttle・robust 絞り 摩擦・flywheel・choices・load・twinload・ratio
import { line, peripheral, piston, rotary, run } from './model.mjs';

const what = process.argv[2];
const show = (name, engine, options) => { const r = run(engine, options); console.log(line(name, r)); return r; };
if (what === 'compare') {
  for (const [name, layout] of [['1 気筒', '1'], ['直列 2（360°）', '2-360'], ['直列 2（180°）', '2-180'], ['直列 4', '4']]) show(name, piston({ layout }));
  show('ロータリー', rotary());
}
if (what === 'throttle') for (const throttle of [0.1, 0.124, 0.14, 0.16, 0.162, 0.2, 0.3, 1]) show(`ロータリー 絞り ${throttle * 100}%`, rotary({ start: { throttle } }));
// 9 通り。遅いので、絞りと摩擦を引数で分けて、同時に動かす
if (what === 'robust') { const [throttle, resist] = process.argv.slice(3).map(Number); for (const heat of [0.9, 1, 1.1]) show(`絞り ${throttle * 100}% 摩擦 ×${resist} 発熱 ×${heat}`, rotary({ resist, heat, start: { throttle } }), { turns: 300, last: 30 }); }
if (what === 'flywheel') for (const inertia of [0.05, 0.03, 0.02, 0.015, 0.012, 0.011, 0.01, 0.008]) show(`はずみ車 ${inertia}`, rotary({ inertia }), { turns: 150 });
if (what === 'choices') {
  show('案のまま', rotary());
  show('ポートを広く（400 mm²）', rotary({ intake: { area: 400 }, exhaust: { area: 400 } }));
  show('吸気 0〜270°、排気 810〜1,175°', rotary({ intake: { open: 0, close: 270 }, exhaust: { open: 810, close: 1175 } }));
  show('吸気を 30° 遅らせて閉じる', rotary({ intake: { close: 340 } }));
  show('排気を 30° 早く開ける', rotary({ exhaust: { open: 705 } }));
  show('排気を 30° 遅く閉じる', rotary({ exhaust: { close: 1148 } }));
  show('壁 1/1.5', rotary({ wall: 1 / 1.5 }));
  show('壁 1/2', rotary({ wall: 1 / 2 }));
}
if (what === 'load') for (const [throttle, load] of [[1, 0], [1, 5], [1, 10], [1, 15], [1, 20], [0.3, 5], [0.5, 10]]) { show(`ロータリー 絞り ${throttle * 100}% 負荷 ${load}`, rotary({ start: { throttle, load } }), { turns: 180 }); }
if (what === 'twinload') for (const [throttle, load] of [[1, 0], [1, 5], [1, 10], [1, 15], [1, 20], [0.3, 5], [0.5, 10]]) { show(`直列 2（360°） 絞り ${throttle * 100}% 負荷 ${load}`, piston({ layout: '2-360', throttle, load }), { turns: 180 }); }
if (what === 'ratio') for (const ratio of [4, 6, 8, 10, 12, 14]) show(`圧縮比 ${ratio}`, rotary({ rotor: { compressionRatio: ratio } }));
// ポートの開き方。sin² か、図形どおりか。吸気は、check-ports.mjs で数えた、見えている面積の割合
if (what === 'opening') {
  const seen = [[0, 0], [8, 0.05], [28, 0.18], [48, 0.33], [68, 0.49], [98, 0.73], [128, 0.92], [158, 1], [188, 0.97], [218, 0.81], [248, 0.49], [268, 0.2], [278, 0]];
  const side = (since) => { const i = seen.findIndex(([a]) => a > since); const [[a, p], [b, q]] = [seen[i - 1], seen[i]]; return p + ((q - p) * (since - a)) / (b - a); };
  const start = JSON.parse(process.argv[3] ?? '{}');
  for (const [name, opening] of [['どちらも sin²', {}], ['排気だけ図形どおり', { exhaust: peripheral }], ['どちらも図形どおり', { intake: side, exhaust: peripheral }]]) show(`${process.argv[3] ?? '標準'} ${name}`, rotary({ start, opening }));
}
