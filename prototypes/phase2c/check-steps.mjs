// 刻みの細かさと時間（ENG-04・05）。使い方: … check-steps.mjs [0〜3]。火の付く角度を、許す誤差 1e-13・刻みの長さ 1/4 の答えと比べる。
import { check, count, tolerance } from './model.mjs';
import { BACKFIRE, firesOf, IDLE, runWith } from './engines.mjs';
const measure = (spec, changes, cycles) => { const { rows, worst, state } = runWith(spec, changes, cycles); return { angles: rows.flatMap((row, i) => firesOf(row).map(({ angle }) => i * 720 + angle)), omega: state.omega, worst }; };
for (const [name, spec, changes, cycles] of [['アイドル', IDLE, {}, 10], ['直噴', IDLE, { supply: 'direct' }, 10], ['バックファイア', BACKFIRE, {}, 6], ['900℃', BACKFIRE, { spot: 1173.15 }, 6]].filter((_, i) => process.argv[2] === undefined || i === Number(process.argv[2]))) for (const by of ['pair', 'stage', 'found']) {
  if (spec === IDLE && by !== 'found') continue;
  check.by = by; [tolerance.value, tolerance.length] = [1e-10, 1]; count.pairs = 0;
  const began = performance.now(); const usual = measure(spec, changes, cycles); const took = performance.now() - began; const pairs = count.pairs / (cycles * 48);
  check.by = 'found'; [tolerance.value, tolerance.length] = [1e-13, 0.25]; const fine = measure(spec, changes, cycles);
  console.log(name, { pair: '組の初めだけ', stage: '刻みの途中でも', found: '瞬間を探す' }[by], '火', usual.angles.length, fine.angles.length, '角度の差の最大', Math.max(0, ...usual.angles.map((angle, i) => Math.abs(angle - fine.angles[i]))).toExponential(1), '速さの差', Math.abs(usual.omega / fine.omega - 1).toExponential(1), '収支', usual.worst.toExponential(1), '1 区間', pairs.toFixed(0), '組', (took / (cycles * 48)).toFixed(2), 'ms');
}
