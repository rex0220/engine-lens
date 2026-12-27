// 水素が 4% を越えるのを見落とさないか（ENG-04、2cA-01）。でたらめな 100 条件を 2 サイクルずつ進め、1 区間ごとに、同じ始まりから、許す誤差 1e-13・刻みの長さ 1/8 の答えと比べる。使い方: … check-fine.mjs <種>
import { advance, initialState, tolerance } from './model.mjs';
import { firesOf, KELVIN, make } from './engines.mjs';
let seed = Number(process.argv[2] ?? 1) * 104729;
const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
const between = (a, b) => a + (b - a) * random();
let [sections, fires, differ, failed, widest] = [0, 0, 0, 0, 0];
for (let n = 0; n < 100; n += 1) {
  const supply = random() < 0.6 ? 'port' : 'direct';
  const engine = make({ supply, spot: between(450, 900) + KELVIN, inertia: 10 ** between(-1.5, -0.3), ratio: between(4, 25), friction: between(0.2, 2) });
  let state = initialState(engine, { rpm: 10 ** between(2, 3.78), throttle: random() < 0.3 ? 1 : random() ** 2, load: random() < 0.6 ? 0 : between(0, 30), advance: between(-20, 60), spark: random() < 0.6, from: random() < 0.3 ? 'kick' : 'running' });
  for (let i = 0; i < 96; i += 1) {
    [tolerance.value, tolerance.length] = [1e-10, 1];
    const usual = advance(engine, state);
    if (usual.type !== 'moved') break;
    // 吸気弁の開いている所だけ。止まる間際（30 rpm 未満）は、細かい刻みでは 1 区間が長くかかるので除く
    if ((state.angle >= 690 || state.angle <= 285) && Math.abs(state.omega) > Math.PI) {
      [tolerance.value, tolerance.length] = [1e-13, 1 / 8];
      const fine = advance(engine, state);
      if (fine.type !== 'moved') failed += 1;
      else {
        const [a, b] = [usual, fine].map((each) => firesOf(each).map(({ angle }) => angle));
        sections += 1; fires += a.length;
        if (a.length !== b.length) differ += 1; else widest = Math.max(widest, ...a.map((angle, k) => Math.abs(angle - b[k])));
      }
    }
    state = usual.next;
  }
}
console.log(`種 ${process.argv[2] ?? 1}: ${sections} 区間、火 ${fires} 回、回数の違う区間 ${differ}、比べられなかった区間 ${failed}、角度の差の最大 ${widest.toExponential(1)}°`);
