// 回転数を保ったとき、1 サイクルの仕事がいちばん多い進角（2cB-09）。5° ずつ替えて、6 サイクル目を比べる。あわせて、400 ℃ の熱い所で、着火の進みがどこまで進むか（2cA-07）。
import { advance, initialState } from './model.mjs';
import { BACKFIRE, IDLE, KELVIN, make, runWith } from './engines.mjs';
const angles = [-10, -5, 0, 5, 10, 15, 20, 25];
for (const [rpm, throttle] of [[1000, 0.124], [1000, 1], [3000, 1], [6000, 1]]) for (const [name, options] of [['ガソリン', { supply: 'gasoline', spot: null }], ['水素・吸気管', { supply: 'port' }], ['水素・直噴', { supply: 'direct' }]]) {
  const works = angles.map((ahead) => runWith(IDLE, { ...options, hold: true }, 6, { rpm, throttle, advance: ahead }).rows.at(-1).work);
  console.log(`${rpm} rpm 絞り ${throttle} ${name}: ${angles[works.indexOf(Math.max(...works))]}° | ${works.map((work) => work.toFixed(1)).join(' ')} J`);
}
for (const [name, spec, changes] of [['アイドル', IDLE, {}], ['バックファイアを 400 ℃ に', BACKFIRE, { spot: 400 + KELVIN }]]) {
  const engine = make({ ...spec.engine, ...changes });
  let [state, most] = [initialState(engine, spec.start), 0];
  for (let i = 0; i < 48 * 60; i += 1) { state = advance(engine, state, ({ ready }) => { most = Math.max(most, ready); }).next; }
  console.log(`${name}: 60 サイクルの、進みの最大 ${(most * 100).toFixed(1)}%`);
}
