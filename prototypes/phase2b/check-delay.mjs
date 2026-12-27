// 軽油の着火の遅れの式を、NACA Report 617（1938）の表 I の実測と比べる（付録 E.1）。
import { DELAYS } from './model.mjs';
const measured = [[739, 20, 7.0, 7.0], [739, 30, 5.0, 5.0], [739, 50, 4.0, 4.3], [844, 23, 1.8, 2.5], [897, 37, 1.2, 1.3], [953, 39, 1.0, 1.3]];
for (const [T, bar, low, high] of measured) console.log(`${T} K ${bar} bar 実測 ${low}〜${high} ms  Wolfer ${(DELAYS.wolfer(bar * 1e5, T) * 1e3).toFixed(2)}  Watson ${(DELAYS.watson(bar * 1e5, T) * 1e3).toFixed(2)}`);
