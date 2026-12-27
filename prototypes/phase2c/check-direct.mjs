// 直噴でも、吸気の間に火が付くことがあるか。火花を切ると、燃えなかった水素が残る。あわせて、900 ℃ の刻みの差がどの火で出るか。
import { check, tolerance } from './model.mjs';
import { BACKFIRE, firesOf, KELVIN, runWith } from './engines.mjs';
for (const spot of [600, 700, 900]) for (const spark of [true, false]) {
  const { rows, halt } = runWith(BACKFIRE, { supply: 'direct', spot: spot + KELVIN }, 6, { spark });
  console.log(`直噴 ${spot} ℃ 火花 ${spark ? '入' : '切'}: 火`, rows.map((row) => firesOf(row).map(({ angle }) => angle.toFixed(0)).join('/') || '-').join(' '), '戻る mg', rows.map(({ returned }) => (returned * 1e6).toFixed(1)).join(' '), halt ?? '');
}
const fires = () => runWith(BACKFIRE, { spot: 900 + KELVIN }, 5).rows.flatMap((row, i) => firesOf(row).map(({ angle, share }) => [i + 1, angle, share]));
const usual = fires(); [tolerance.value, tolerance.length] = [1e-13, 0.25]; const fine = fires();
console.log('900 ℃ の差', usual.map(([cycle, angle, share], i) => [cycle, angle.toFixed(1), (share * 100).toFixed(1), Math.abs(angle - fine[i][1])]).filter((each) => each[3] > 1e-4).map((each) => `${each[0]} 回目 ${each[1]}° ${each[2]}% ${each[3].toExponential(1)}°`).join(' / '));
