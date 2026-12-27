// 設計レビュー 2cA・2cB と、差分の再レビュー 2cR の再現例（設計書 付録 F.6・F.7）。
import { readFileSync } from 'node:fs';
import { advance, airOf, engineOf, initialState, rpmOf, volumeOf, volumeShareOf } from './model.mjs';
import { BACKFIRE, firesOf, KELVIN, make } from './engines.mjs';
const json = JSON.parse(readFileSync(new URL('../../src/samples/idle-1.json', import.meta.url), 'utf8'));
const mg = (kg, digits = 3) => (kg * 1e6).toFixed(digits);
console.log('--- 水素がちょうど 4%（2cA-01）: 900 ℃、90° から、流出だけ');
const hot = make({ ...BACKFIRE.engine, spot: 900 + KELVIN });
for (const fuel of [6.03e-7, 6.040571495008829e-7, 6.040571495008831e-7, 6.040571495008833e-7, 6.05e-7]) {
  const state = { cycle: 0, angle: 90, omega: 50 * Math.PI, time: 0, mass: 0.00020892168930629324, energy: 160.92939267707612, fuel, burned: 0, fired: false, burn: null, lit: 'none', ready: 0, controls: { throttle: 1, load: 12, advance: 5, spark: true } };
  const fire = advance(hot, state).events.find(({ kind }) => kind === 'backfire');
  console.log(`  水素 ${fuel} kg・割合 ${volumeShareOf(hot, state)}: ${fire === undefined ? '付かない' : `${fire.angle.toFixed(3)}° で付く`}`);
}
console.log('--- 直噴のキックと、吸気弁の閉じる角度（2cA-02）');
for (const close of [150, 180, 180.5, 220]) {
  const engine = engineOf({ ...json, intake: { ...json.intake, close } }, { supply: 'direct', spot: 400 + KELVIN });
  let state = initialState(engine, { from: 'kick', rpm: 1500, throttle: 1, advance: 5 });
  const pressure = (0.35 * state.energy) / volumeOf(engine, 180);
  let [injections, spark] = [0, undefined];
  for (let i = 0; i < 36; i += 1) { const { next, events } = advance(engine, state); injections += events.filter(({ kind }) => kind === 'injection').length; spark ??= events.find(({ kind }) => kind === 'spark'); state = next; }
  console.log(`  ${close}°: 初めの圧力 ${(pressure / 1e6).toFixed(3)} MPa、噴射 ${injections} 回、火花のときの水素 ${mg(spark.fuel)} mg`);
}
console.log('--- 直噴で、火花の前に逆転（2cA-04）: 900 ℃、100 rpm のキック');
{
  const engine = make({ supply: 'direct', spot: 900 + KELVIN });
  let state = initialState(engine, { from: 'kick', rpm: 100, throttle: 1, advance: 5 });
  const told = [];
  for (let i = 0; i < 9; i += 1) { const { next, events } = advance(engine, state); told.push(...events.map(({ kind, angle }) => `${kind} ${angle.toFixed(2)}°`)); state = next; }
  console.log(' ', told.join(' → '));
}
console.log('--- 180° の着火の進み（2cA-05）');
for (const spot of [400, 500]) {
  const engine = make({ ...BACKFIRE.engine, spot: spot + KELVIN });
  let state = initialState(engine, BACKFIRE.start);
  while (state.angle < 180) state = advance(engine, state).next;
  console.log(`  ${spot} ℃: ${(state.ready * 100).toFixed(1)}%`);
}
console.log('--- 成分の上限（2cA-06）: 範囲の端を組み合わせた 128 通り');
{
  let [sections, narrow, wide] = [0, 0, 0];
  for (const supply of ['port', 'direct']) for (const ratio of [4, 25]) for (const spot of [200, 900]) for (const rpm of [100, 6000]) for (const throttle of [0, 1]) for (const ahead of [-20, 60]) for (const spark of [true, false]) {
    const engine = make({ supply, spot: spot + KELVIN, ratio });
    let state = initialState(engine, { rpm, throttle, advance: ahead, spark });
    for (let i = 0; i < 144; i += 1) {
      const result = advance(engine, state);
      if (result.type !== 'moved') break;
      state = result.next; sections += 1;
      if (state.fuel > ((state.mass - state.burned) / 35.3) * (1 + 1e-9)) narrow += 1;
      if (35.3 * state.fuel + state.burned > state.mass * (1 + 1e-9)) wide += 1;
    }
  }
  console.log(`  ${sections} 区間のうち、差を取ってから比べると ${narrow}、全体の質量と比べると ${wide} が外れる`);
}
console.log('--- 吸気中に火が付いた後、火花のときに残る水素（2cB-03）。1 サイクル目');
for (const spot of [500, 530, 560, 600, 620, 650, 700]) {
  const engine = make({ ...BACKFIRE.engine, spot: spot + KELVIN });
  let [state, fires, spark, closed] = [initialState(engine, BACKFIRE.start), 0, undefined, undefined];
  for (let i = 0; i < 48; i += 1) {
    const { next, events } = advance(engine, state, (each) => { if (each.angle === 220) closed ??= each; });
    fires += firesOf({ events }).length; spark ??= events.find(({ kind }) => kind === 'spark'); state = next;
  }
  console.log(`  ${spot} ℃: 吸気中に ${fires} 回、閉じたときの空気 ${mg(airOf(engine, closed), 1)} mg・水素 ${(volumeShareOf(engine, closed) * 100).toFixed(1)}%、火花のとき ${mg(spark.fuel)} mg、理論混合気の ${(spark.share * 100).toFixed(1)}%、${rpmOf(state).toFixed(0)} rpm`);
}
console.log('--- 弁の角度ちょうどから、開く側へ動き出す（2cR-01）: 220°・速さ 0、燃えた後のガスだけ 300 mg、0.203 MPa');
{
  const engine = make({ ...BACKFIRE.engine, spot: 200 + KELVIN });
  for (const lit of ['none', 'returning', 'settled']) {
    const { next, returned, back } = advance(engine, { cycle: 0, angle: 220, omega: 0, time: 0, mass: 3e-4, energy: (202650 * volumeOf(engine, 220)) / 0.35, fuel: 0, burned: 3e-4, fired: false, burn: null, lit, ready: 0, controls: { throttle: 1, load: 0, advance: 5, spark: true } });
    console.log(`  印 ${lit}: 220° → ${next.angle}°、吸気側へ出た ${mg(back)} mg、うち returned ${mg(returned)} mg、次の印 ${next.lit}`);
  }
}
