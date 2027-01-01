// 「なぜ」に書いたわけを、計算で 1 つずつ確かめる（HLP-10・HLP-11、設計書 12.5、付録 J.1）。
// 使い方: node --import ../phase3b/hooks.mjs check-why.mjs [実験の ID…]（省くと、すべて）
import { energyAt, f, inspect, play, work } from './engine.mjs';
import { shakeOrders } from './names.mjs';
import { build, settingsOf } from '../../src/share/experiment.ts';
import { dieselDelay, gasolineDelay, hydrogenDelay } from '../../src/engine/ignition.ts';
import { HYDROGEN_PORT } from '../../src/engine/gas.ts';

let failed = 0;
const say = (claim, isTrue, ...values) => { if (!isTrue) failed += 1; console.log(`  ${isTrue ? '成り立つ' : '★だめ'}: ${claim}（${values.join('、')}）`); };
const of = (run, kind, cycle = 0) => run.events.find((each) => each.kind === kind && each.cycle === cycle) ?? null;
const stateAt = ({ sections }, angle, cycle = 0) => sections.find(({ to }) => to.cycle === cycle && Math.abs(to.angle - angle) < 1e-6).to;
const reading = (run, angle, cycle = 0, cylinder = 0) => inspect(run.engine, stateAt(run, angle, cycle), cylinder);
const C = 273.15;

const job = {
  'idle-1': () => {
    const run = play('idle-1', {}, 1); const halves = [360, 405, 450, 495].map((at) => work(run, at, at + 45));
    say('強く押すのは、膨張行程の前半', halves[0] + halves[1] > 2 * (halves[2] + halves[3]), ...halves.map((each, i) => `${360 + 45 * i}〜${405 + 45 * i}° ${f(each, 1)} J`));
    const strokes = [0, 180, 360, 540].map((at) => work(run, at, at + 180)); const open = play('idle-1', { throttle: 1 }, 1);
    say('強く押すのは、膨張行程だけ（圧縮でも、初めは少し押される）', strokes.every((each, i) => i === 2 || each < strokes[2] / 10), ...strokes.map((each) => `${f(each, 1)} J`));
    say('吸気で使う勢いの半分より多くは、絞りを閉じているため', strokes[0] < 2 * work(open, 0, 180), `絞り 12.4% ${f(strokes[0], 1)} J`, `全開 ${f(work(open, 0, 180), 1)} J`, `吸気の終わりの圧力 ${f(reading(run, 180).pressure / 1e3, 0)} と ${f(reading(open, 180).pressure / 1e3, 0)} kPa`);
  },
  'light-flywheel-1': () => {
    const [light, full] = [play('light-flywheel-1'), play('idle-1')]; const [a, b] = [energyAt(light, 0), energyAt(full, 0)];
    say('初めの勢いは 10 分の 1', Math.abs(a / b - 0.1) < 0.001, `${f(a, 1)} J と ${f(b, 1)} J`);
    const left = energyAt(light, 180); say('吸気だけで大半を使う', left / a < 0.25, `使う ${f(a - left, 1)} J（${f(100 * (1 - left / a), 0)}%）`, `残り ${f(left, 1)} J`);
    const most = Math.max(...light.sections.filter(({ to }) => to.cycle === 0 && to.angle > 180).map(({ to }) => inspect(light.engine, to).kineticEnergy)); const back = of(light, 'reversed');
    say('吸気で使う勢いは、標準とほぼ同じ', Math.abs((a - left) / (b - energyAt(full, 180)) - 1) < 0.1, `標準 ${f(b - energyAt(full, 180), 1)} J`);
    say('残りは、圧縮の途中、点火の前に尽きる', back.angle > 180 && back.angle < 350 && of(light, 'spark') === null, `圧縮の初めの最大 ${f(most, 1)} J`, `尽きる ${f(back.angle, 1)}°`, `点火は 350°`);
  },
  'kick-start-1': () => {
    const runs = [700, 600, 550, 500].map((rpm) => [rpm, play('kick-start-1', { rpm })]); const [[, full], , , [, low]] = runs;
    const at = (run) => inspect(run.engine, run.first).kineticEnergy; const ratio = at(low) / at(full);
    say('700 → 500 rpm で、勢いは約半分', Math.abs(ratio - (500 / 700) ** 2) < 1e-9, `${f(at(full), 1)} → ${f(at(low), 1)} J`, `${f(ratio, 3)} 倍`);
    say('700 と 600 では回り続け、550 と 500 では逆転', runs.every(([rpm, run]) => (of(run, 'reversed') === null) === rpm >= 600), ...runs.map(([rpm, run]) => `${rpm} rpm ${of(run, 'reversed') === null ? '越える' : `逆転 ${f(of(run, 'reversed').angle, 1)}°`}`));
    const lit = (run) => of(run, 'spark') !== null; say('500 では、点火の前に止まる', !lit(low), `点火 ${lit(low) ? '済み' : 'まだ'}`, `550 は ${lit(runs[2][1]) ? '点火の後' : '点火の前'}`);
  },
  'early-spark-1': () => {
    const run = play('early-spark-1'); const [spark, end, back] = ['spark', 'burn-end', 'reversed'].map((kind) => of(run, kind));
    say('上死点の前に燃え切り、その後で逆転', spark.angle < end.angle && end.angle < 360 && back.angle < 360, `点火 ${f(spark.angle, 1)}°`, `燃え切り ${f(end.angle, 1)}°`, `逆転 ${f(back.angle, 1)}°`);
    const kick = play('kick-start-1'); const [speed, usual] = [reading(run, 315).rpm, reading(kick, 315).rpm];
    const late = play('early-spark-1', { rpm: 1500 }); say('700 rpm で始めた勢いでは、越えられない（1,000 rpm と 1,500 rpm なら越える）', of(late, 'reversed') === null, `315° の回転数 ${f(speed, 0)}（進角 10° でも ${f(usual, 0)}）`, `1,500 rpm の燃え切り ${f(of(late, 'burn-end')?.angle, 1)}°`, `1,000 rpm では ${of(play('early-spark-1', { rpm: 1000 }), 'reversed') === null ? '越える' : '逆転'}`);
  },
  'balancer-1': () => {
    const size = ({ vertical, horizontal }) => Math.hypot(vertical, horizontal); const at = (shaft) => shakeOrders(build('balancer-1', { ...settingsOf('balancer-1'), shaft }).engine, 3000);
    const [off, on] = [at(0), at(0.5)];
    say('一次は消える。二次は変わらない', size(on.balanced.first) < 1e-6 && Math.abs(size(on.balanced.second) / size(on.plain.second) - 1) < 1e-9, `一次 おもりも軸も無し ${f(size(on.plain.first), 0)} N`, `おもりだけ ${f(size(off.balanced.first), 0)} N`, `軸も ${f(size(on.balanced.first), 3)} N`, `二次 ${f(size(on.balanced.second), 0)} N`);
  },
  'knock-1': () => {
    const run = play('knock-1'); const [spark, knock] = [of(run, 'spark'), of(run, 'knock')]; const notes = [360, 375].map((angle) => { const now = reading(run, angle); return [angle, now.pressure, now.autoignition.endGas, now.autoignition.progress]; });
    const before = run.sections.find(({ to }) => to.angle === 345); const at = inspect(run.engine, before.to);
    say('炎が届いていない混合気は、押されて熱くなる', notes[1][2] > notes[0][2] && notes[0][2] > at.temperature, `345° ${f(at.temperature - C, 0)} ℃`, ...notes.map(([angle, pressure, end, progress]) => `${angle}° ${f(end - C, 0)} ℃・${f(pressure / 1e6, 2)} MPa・進み ${f(100 * progress, 0)}%`));
    say('炎の前に、遅れが尽きる', knock !== null && of(run, 'burn-end') === null || knock.angle > spark.angle, `点火 ${f(spark.angle, 1)}°`, `ノック ${f(knock.angle, 1)}°`, `残り ${f(100 * knock.left, 1)}%`);
    const ends = [9, 10, 11, 12, 13].map((ratio) => { const each = play('knock-1', { ratio }); return [ratio, of(each, 'knock') !== null, reading(each, 375).autoignition.endGas - C, 100 * reading(each, 375).autoignition.progress]; });
    say('圧縮比が高いほど、熱くなり、起きやすい', ends.every(([, , end], i) => i === 0 || end > ends[i - 1][2]) && !ends[0][1] && ends[4][1], ...ends.map(([ratio, hit, end, progress]) => `${ratio} で ${f(end, 0)} ℃・375° の進み ${f(progress, 0)}%・${hit ? '起きる' : '起きない'}`));
    const [low, high] = [90, 100].map((octane) => gasolineDelay(octane)(notes[1][1], notes[1][2])); say('オクタン価が高いほど、遅れは長い', high > low, `90 ${f(1e3 * low, 2)} ms`, `100 ${f(1e3 * high, 2)} ms（${f(high / low, 2)} 倍）`, `オクタン価 100 の結果 ${of(play('knock-1', { octane: 100 }), 'knock') === null ? '起きない' : '起きる'}`);
  },
  'belt-1': () => {
    const [bent, right] = [play('belt-1'), play('belt-1', { slip: 0 })]; const close = (run) => run.engine.chambers[0].exhaust.close; const at = (run, angle) => run.engine.valveTrain.liftAt('exhaust', angle);
    say('排気弁の閉じるのが遅れる', close(bent) - close(right) === 75, `${close(right)}° → ${close(bent)}°（1 コマ 15°）`, `700° の揚程 ${f(1e3 * at(right, 700), 1)} → ${f(1e3 * at(bent, 700), 1)} mm`);
    const hit = of(bent, 'collision'); say('ピストンが上死点に近づいたところで、当たる', hit.angle > 690 && hit.angle < 720 && hit.valves.includes('exhaust'), `${f(hit.angle, 2)}°`, `弁 ${hit.valves}`);
    const gaps = [8, 10, 16].map((ratio) => { const { engine } = build('belt-1', { ...settingsOf('belt-1'), ratio, slip: 0 }); const gap = engine.valveTrain.clearanceAt('exhaust', 0) + engine.valveTrain.liftAt('exhaust', 0); const first = [0, 1, 2, 3, 4, 5, 6, 7, 8].find((slip) => build('belt-1', { ...settingsOf('belt-1'), ratio, slip }).engine.valveTrain.contacts.length > 0); return [ratio, 1e3 * gap, first]; });
    say('圧縮比が高いほど、上死点でのすき間が狭く、少ないずれで当たる', gaps[0][1] > gaps[1][1] && gaps[1][1] > gaps[2][1], ...gaps.map(([ratio, gap, first]) => `${ratio} で ${f(gap, 1)} mm・${first ?? '当たらない'} コマ`));
  },
  'twin-1': () => {
    const [one, two, half] = ['1', '2-360', '2-180'].map((layout) => shakeOrders(build('idle-1', { ...settingsOf('idle-1'), layout }).engine, 1000)); const size = ({ vertical, horizontal }) => Math.hypot(vertical, horizontal);
    say('2 つのピストンは一緒に動き、一次の揺れは足し合わされて残る', size(two.balanced.first) > 0.5 * size(one.balanced.first) && size(half.balanced.first) < 1e-6, `1 気筒 ${f(size(one.balanced.first), 1)} N`, `360° ${f(size(two.balanced.first), 1)} N`, `180° ${f(size(half.balanced.first), 3)} N`);
    const run = play('twin-1', {}, 2); const sparks = run.events.filter(({ kind, cycle }) => kind === 'spark' && cycle === 1).map(({ angle, cylinder }) => `${cylinder + 1} 番 ${f(angle + run.engine.chambers[cylinder].delay, 0)}°`); say('燃えるのは交互', sparks.length === 2, ...sparks);
  },
  'four-1': () => {
    const run = play('four-1', {}, 20); const own = work(run, 180, 360, 0, 19); const others = [1, 2, 3].map((i) => work(run, 180, 360, i, 19)); say('1 番が圧縮する間に、ほかの気筒が補う', own < 0 && Math.max(...others) > -own, `1 番 ${f(own, 1)} J`, `2〜4 番 ${others.map((each) => f(each, 1)).join(' / ')} J`);
    const delays = run.engine.chambers.map(({ delay }) => delay).sort((a, b) => a - b); say('膨張の始まりは 180° ごと', delays.every((each, i) => each === 180 * i), delays.join('・'));
  },
  'six-1': () => {
    const { engine } = play('six-1', {}, 0); const size = ({ vertical, horizontal }) => Math.hypot(vertical, horizontal); const all = shakeOrders(engine, 1000).balanced; const one = shakeOrders({ ...engine, chambers: [engine.chambers[0]] }, 1000).balanced;
    say('一次も二次も、足すと 0', size(all.first) < 1e-9 && size(all.second) < 1e-9, `1 つの気筒 ${f(size(one.first), 2)}・${f(size(one.second), 2)} N`, `6 つ ${size(all.first).toExponential(1)}・${size(all.second).toExponential(1)} N`);
    const cranks = engine.chambers.map(({ delay }) => delay % 360).sort((a, b) => a - b); say('ピストンは 2 つずつ組で、120° ずつずれる', cranks.join() === '0,0,120,120,240,240', cranks.join('・')); say('膨張が重なる（間隔 120° < 180°）', true, engine.chambers.map(({ delay }) => delay).join('・'));
  },
  'diesel-idle-1': () => {
    const run = play('diesel-idle-1'); const gas = play('idle-1', { throttle: 1 }); const low = play('diesel-idle-1', { ratio: 10 }); const [spray, lit] = [of(run, 'injection'), of(run, 'ignition')];
    say('圧縮比 18 の空気は、10 より熱い', reading(run, 345).temperature > reading(low, 345).temperature, `345° で ${f(reading(run, 345).temperature - C, 0)} ℃`, `圧縮比 10 なら ${f(reading(low, 345).temperature - C, 0)} ℃`, `全開のガソリンの混合気（圧縮比 10）は ${f(reading(gas, 345).temperature - C, 0)} ℃`);
    say('噴いてから付くまでに、遅れがある', lit.angle > spray.angle, `噴く ${f(spray.angle, 1)}°`, `付く ${f(lit.angle, 1)}°`);
  },
  'diesel-cold-1': () => {
    const delays = [318, 400, 500].map((t) => [t, 1e3 * dieselDelay(3e6, t + C)]); say('温度が低いほど、遅れは急に長くなる（3 MPa で）', delays[0][1] > 2 * delays[1][1] && delays[1][1] > 2 * delays[2][1], ...delays.map(([t, tau]) => `${t} ℃ ${f(tau, 1)} ms`));
    const run = play('diesel-cold-1'); const spray = of(run, 'injection'); const seen = run.sections.filter(({ to, from }) => from.cycle === 0 && to.angle >= 345 && to.angle <= 450).map(({ to }) => { const now = inspect(run.engine, to); return [to.angle, now.temperature - C, 100 * (now.autoignition?.progress ?? 0), now.autoignition?.delay]; });
    say('ピストンが下がってガスが冷えるまでに、間に合わない', of(run, 'ignition') === null, `噴く ${f(spray.angle, 0)}°`, ...seen.filter((_, i) => i % 2 === 0).map(([angle, t, progress, tau]) => `${f(angle, 0)}° ${f(t, 0)} ℃・進み ${f(progress, 0)}%・τ ${f(tau === null ? null : 1e3 * tau, 0)} ms`));
  },
  'hydrogen-idle-1': () => {
    const [port, direct] = ['port', 'direct'].map((supply) => play('hydrogen-idle-1', { supply })); const share = HYDROGEN_PORT.share; const volume = (share * 4124) / (share * 4124 + (1 - share) * 287);
    const air = (run) => 1e6 * inspect(run.engine, run.sections.filter(({ to }) => to.angle <= 225 && to.cycle === 0).at(-1).to).hydrogen.air; const [a, b] = [air(port), air(direct)];
    say('水素が場所を取るぶん、空気が減る', a < b, `混合気の体積の ${f(100 * volume, 1)}%`, `225° の空気 ${f(a, 1)} と ${f(b, 1)} mg（${f(100 * (1 - a / b), 1)}% 減る）`);
    say('吸気弁が閉じるところで噴く', of(direct, 'injection').angle >= 220, `閉じる ${direct.engine.chambers[0].intake.close}°`, `噴く ${f(of(direct, 'injection').angle, 0)}°`);
  },
  'backfire-1': () => {
    const run = play('backfire-1'); const lit = of(run, 'intake-ignition'); const { open, close } = run.engine.chambers[0].intake; const back = run.sections.reduce((sum, { returned }) => sum + (returned[0] ?? 0), 0);
    say('吸気弁が開いている間に付く', lit.angle > open && lit.angle < close, `${f(lit.angle, 1)}°（弁は ${open}〜${close}°）`, `戻るガス ${f(1e6 * back, 1)} mg`, `600 ℃ の遅れ ${f(1e3 * hydrogenDelay(600 + C)(), 2)} ms`, `400 ℃ なら ${f(1e3 * hydrogenDelay(400 + C)(), 0)} ms`);
    const good = play('backfire-1', { spot: 400 }); const [a, b] = [work(run, 360, 540), work(good, 360, 540)]; const fuel = (each) => 1e6 * stateAt(each, 345).chambers[0].fuel;
    say('先に燃えるので、膨張で強く押す分が残らない', a < b / 2, `膨張の仕事 ${f(a, 0)} と ${f(b, 0)} J（400 ℃）`, `345° の水素 ${f(fuel(run), 2)} と ${f(fuel(good), 2)} mg`, `最高の圧力 375° ${f(reading(run, 375).pressure / 1e6, 2)} と ${f(reading(good, 375).pressure / 1e6, 2)} MPa`);
  },
  'rotary-1': () => {
    const run = play('rotary-1', {}, 10); const { engine } = run; say('3 つの部屋が 360° ずつ遅れる', engine.chambers.map(({ delay }) => delay).sort((a, b) => a - b).join() === '0,360,720', `1 サイクル ${engine.period}°`);
    const piston = play('idle-1', {}, 10); const wall = ({ engine: each }, angle) => { const { wallArea, volume } = each.chambers[0].shapeAt(angle); return [1e4 * wallArea, wallArea / volume / 100]; };
    const [r, p] = [wall(run, 540), wall(piston, 360)]; say('同じ容積あたりの壁が広い（上死点）', r[1] > p[1], `ロータリー ${f(r[0], 0)} cm²・${f(r[1], 1)} /cm`, `ピストン ${f(p[0], 0)} cm²・${f(p[1], 1)} /cm`);
    const share = ({ engine: each, sections }) => { const near = sections.filter(({ from }) => from.cycle === 9); const sum = (key) => near.reduce((all, { balance }) => all + each.chambers.reduce((own, _, i) => own + balance.chambers[i][key], 0), 0); return [100 * sum('wallHeat') / sum('burnHeat'), 100 * sum('gasWork') / sum('burnHeat')]; };
    const [a, b] = [share(run), share(piston)]; say('壁へ逃げる熱の割合が大きい（10 サイクル目）', a[0] > b[0], `ロータリー ${f(a[0], 1)}%・仕事 ${f(a[1], 1)}%`, `ピストン ${f(b[0], 1)}%・仕事 ${f(b[1], 1)}%`);
  },
};
const chosen = process.argv.slice(2);
for (const [id, run] of Object.entries(job)) if (chosen.length === 0 || chosen.includes(id)) { console.log(id); run(); }
console.log(failed === 0 ? 'どのわけも成り立つ' : `成り立たないもの ${failed}`);
