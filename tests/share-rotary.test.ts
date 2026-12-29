import { describe, expect, it } from 'vitest';
import { type ControlChanges, cylinderAngle, initialState, mapCylinders, type State } from '../src/engine';
import { decodeShare, encodeShare, MAX_LENGTH } from '../src/share';
import { BUILD_RANGES, canDivide, rangeFor, sampleEngine, type Settings, settingsOf, weightsFor } from '../src/share/experiment';
import { type LayoutId, PISTON_LAYOUTS, ROTARY as LAYOUT } from '../src/share/layout';
import { figuresFor, FIRST_LOOK, type Look, TABS, WAVES } from '../src/share/look';
import { LANGUAGES, type Language, tellStory, textFor } from '../src/text';
import { createComparer } from '../src/ui/model/compare';
import { textOf } from '../src/ui/model/opened';
import { createPlayer, type Player } from '../src/ui/model/player';
import { createRecent } from '../src/ui/model/recent';
import { createTeller } from '../src/ui/model/teller';
import { PISTONS, picker, randomNumbers, ROTARY, SAMPLE_IDS, withState } from './helpers';
import { bits, built, checkRecord, opened, problem, rangesFor, read, start, swapped, valueOf, written } from './shared';

// ロータリーの共有 URL（SHR-01〜06、docs/architecture.md 10.7・10.9）。2 気筒以上と同じ決まりは share-multi.test.ts、並びの組み替えそのものは rotary-rebuild.test.ts で確かめる。

const PERIOD = 1080;
const ROOMS = 3;
/** 1 つの状態の値の数。全体が 5、部屋ごとに 6、操作が 4 */
const COUNT = 5 + 6 * ROOMS + 4;
const [CYCLE_AT, ANGLE, OMEGA, START_ENERGY] = [0, 1, 2, 4];
const [MASS, ENERGY, FIRED, AGE, DURATION] = [0, 1, 3, 4, 5];
/** 部屋 `room`（0 から数える）の、`part` 番目の値の場所 */
const placeOf = (room: number, part: number): number => 5 + 6 * room + part;
/** 並びを替えられる、ピストンの実験 */
const DIVIDED = PISTONS.filter(canDivide);
const lookAt = (index: number, rooms: number): Look => {
  const figures = figuresFor(rooms);
  return { figure: figures[index % figures.length]!, wave: WAVES[(index >> 1) % WAVES.length]!, tab: TABS[(index >> 2) % TABS.length]!, cylinder: index % rooms };
};
const moved = (count: number, changes: Partial<Settings> = {}): Player => {
  const player = createPlayer(built(ROTARY, changes).engine);
  for (let i = 0; i < count; i += 1) player.step();
  return player;
};
const textAt = (count: number, look = FIRST_LOOK, changes: Partial<Settings> = {}): string => textOf({ sample: ROTARY, settings: built(ROTARY, changes).settings, player: moved(count, changes), look })!;
const withoutLast = (text: string): string => text.replace(/&last=[^&]*/, '');
const HEAD = start(ROTARY);
/** どの部屋の、どの言語の解説も、「前と後」も、数が壊れていないか */
function expectSound(player: Player, settings: Settings, name: string): void {
  const recent = createRecent(player);
  const teller = createTeller(player, recent, 0);
  for (let room = 0; room < player.engine.chambers.length; room += 1) {
    teller.see(room);
    const said = (Object.keys(LANGUAGES) as Language[]).map((language) => Object.values(tellStory(teller.story!, textFor(language, player.engine))).flat().join(' ')).join(' ');
    if (/NaN|undefined|Infinity/.test(said)) throw new Error(`${name}\n${said}`);
  }
  const outcome = JSON.stringify(createComparer(player, settings).outcome, (_, value: unknown) => (typeof value === 'number' && !Number.isFinite(value) ? 'NaN' : value));
  if (outcome.includes('NaN')) throw new Error(`${name}\n${outcome}`);
}

describe('ロータリーの、共有 URL の往復（SHR-01・03・04・06、10.7）', () => {
  it('実験の名前だけの URL は、その初めを A 室で開く。並びだけを替えた URL は、質量とおもりが、もとの実験の値のまま', () => {
    const { sample, player, look, notice } = opened(HEAD);
    expect([sample, bits(player.record.state), player.latest, look, notice]).toEqual([ROTARY, bits(initialState(sampleEngine(ROTARY))), 0, FIRST_LOOK, null]);
    expect(textAt(0)).toBe(HEAD);
    for (const id of DIVIDED) {
      const text = `${start(id)}&set=layout:rotary`;
      const { settings, player: { engine } } = opened(text);
      const { mass, weight } = settingsOf(id);
      expect([id, settings, engine.rotor?.mass, engine.rotor?.counterweight, engine.chambers.length]).toEqual([id, { ...settingsOf(id), layout: LAYOUT }, mass, weight, ROOMS]);
      expect(textOf(opened(text))).toBe(text);
      // 画面で替えると、置き換えた質量とおもりも書く。どの実験から替えても、`rotary-1` と同じエンジンになる
      const swappedText = textOf(opened(`${text},mass:0.84,weight:1`))!;
      expect([swappedText, opened(swappedText).player.engine.definition]).toEqual([`${start(id)}&set=layout:rotary,mass:0.84,weight:1`, { ...sampleEngine(ROTARY).definition, start: engine.definition.start }]);
    }
    expect(settingsOf(ROTARY)).toMatchObject(weightsFor(LAYOUT));
  });

  it('状態は、全体の 5 個、A 室から順の部屋の 6 個ずつ、操作の 4 個で、27 個。燃えていない部屋は、2 つが空', () => {
    const { engine } = built(ROTARY);
    const text = textAt(37); // 555°。A 室だけが燃えている
    const { cycle, angle, omega, time, cycleEnergy, chambers } = moved(37).record.state;
    expect([angle, chambers.map(({ burn }) => burn !== null)]).toEqual([555, [true, false, false]]);
    const rooms = chambers.flatMap(({ mass, energy, fuel, fired, burn }) => [mass, energy, fuel, Number(fired), burn?.age ?? '', burn?.duration ?? '']);
    expect(valueOf(text, 'now')).toBe([cycle, angle, omega, time, cycleEnergy, ...rooms, 0.124, 0, 10, 1].join());
    for (const key of ['now', 'last']) expect(valueOf(text, key).split(',')).toHaveLength(COUNT);
    expect([COUNT, engine.period]).toEqual([27, PERIOD]);
  });

  it.each<[string, Partial<Settings>, number]>([
    ['見本のまま', {}, 160],
    ['圧縮比 4、おもり 0%', { ratio: 4, weight: 0 }, 80],
    ['圧縮比 14', { ratio: 14, inertia: 0.2, throttle: 1, load: 9 }, 80],
    ['逆転して止まる', { inertia: 0.005 }, 500],
  ])('%s: 進めた記録と、操作した記録が、どの部屋・どの図を選んでいても、ビットまで同じに戻る', (_, changes, count) => {
    const { settings, engine } = built(ROTARY, changes);
    const player = createPlayer(engine);
    checkRecord(player, ROTARY, settings);
    const kinds = new Set<string>();
    const lengths: number[] = [];
    for (let i = 1; i <= count; i += 1) {
      if (i % 37 === 0) player.control([{ throttle: 0.31 }, { load: 0.7 }, { advance: 21 }][((i / 37) | 0) % 3]!);
      else player.step();
      if (player.halt !== null) break;
      for (const { kind } of player.record.events) kinds.add(kind);
      lengths.push(checkRecord(player, ROTARY, settings, lookAt(i, ROOMS)).length);
    }
    expect(kinds.has('stopped')).toBe(changes.inertia === 0.005);
    if (kinds.has('stopped')) expect(kinds).toContain('reversed');
    else expect(player.record.state.cycle).toBeGreaterThan(0);
    expect(Math.max(...lengths)).toBeLessThan(900);
  });

  it.each([1, 2, 3])('種 %d: 並びをまたいで、でたらめに組み替え、途中で操作しても、往復して同じ。直前の記録が必ず入る（SHR-06）', (seed) => {
    const random = randomNumbers(2300 + seed);
    const pick = picker(random);
    const from = [ROTARY, ...DIVIDED];
    let longest = 0;
    let rotors = 0;
    for (let i = 0; i < 10; i += 1) {
      const sample = i % 2 === 0 ? ROTARY : from[Math.floor(random() * from.length)]!;
      const layout: LayoutId = i % 3 === 2 ? PISTON_LAYOUTS[Math.floor(random() * PISTON_LAYOUTS.length)]! : LAYOUT;
      const keys = rangesFor(sample).filter(([key]) => key !== 'shaft').map(([key]) => key as keyof typeof BUILD_RANGES);
      const changes = Object.fromEntries(keys.filter(() => random() < 0.6).map((key) => [key, pick(rangeFor(key, layout).min, rangeFor(key, layout).max)]));
      const { settings, engine } = built(sample, { ...changes, layout, throttle: random(), load: pick(0, 12), advance: pick(-20, 60), spark: random() < 0.8 });
      const player = createPlayer(engine);
      rotors += Number(engine.rotor !== null);
      for (let n = 0; n < 24; n += 1) {
        if (random() < 0.15) player.control([{ throttle: random() }, { load: pick(0, 12) }, { advance: pick(-20, 60) }, { spark: random() < 0.6 }][Math.floor(random() * 4)] as ControlChanges);
        else player.step();
        const text = checkRecord(player, sample, settings, lookAt(Math.floor(random() * 100), engine.chambers.length));
        expect(text.includes('&last=')).toBe(player.record.position > 0);
        if (engine.rotor !== null) longest = Math.max(longest, text.length);
        if (player.halt !== null) break;
      }
    }
    expect(rotors).toBeGreaterThan(5);
    expect(longest).toBeGreaterThan(700); // 絞り・負荷・進角の桁が多いもの（付録 H.8）
    expect(longest).toBeLessThan(1200);
  });

  it('どの数も、いちばん長い書き方だったとしても、2,000 文字に収まる（SHR-06）', () => {
    const LONGEST = '-1.2345678901234567e-100'; // `String()` の書く、いちばん長い形。指数は 3 桁まで
    const values = Array.from({ length: COUNT }, () => LONGEST).join();
    const set = Object.keys(settingsOf('twin-1')).map((key) => `${key}:${LONGEST}`).join();
    expect(`${start('twin-1')}&set=${set}&now=${values}&last=${values}&fig=section&wave=temperature&tab=vibration&cyl=3`.length).toBeLessThan(MAX_LENGTH);
  });

  it('見え方のすべての組が、往復して同じ（SHR-03）', () => {
    const { settings, engine, opening } = read(textAt(30));
    for (const figure of figuresFor(ROOMS)) for (const wave of WAVES) for (const tab of TABS) for (const cylinder of [0, 1, 2]) {
      const look = { figure, wave, tab, cylinder };
      expect(read(written({ sample: ROTARY, settings, engine, opening, look })).look).toEqual(look);
    }
    expect(figuresFor(ROOMS)).toContain('row');
  });

  it('途中を開いて進めると、開かずに進めたものと、ビットまで同じ', () => {
    for (const count of [1, 12, 36, 61, 73]) {
      const [player, { player: other }] = [moved(count), opened(textAt(count))];
      for (let i = 0; i < 5; i += 1) {
        for (const each of [player, other]) each.step();
        expect([count, bits(other.record.state), other.record.events]).toEqual([count, bits(player.record.state), player.record.events]);
      }
    }
  });

  it('別の CPU の初めの状態から作った URL も、1 つ戻って作った URL も、開ける（6.7、ENG-02）', () => {
    const { settings, engine } = built(ROTARY);
    const first = withState(initialState(engine), {}, { energy: initialState(engine).chambers[2]!.energy * (1 + 2 ** -52) }, 2);
    const player = createPlayer(engine, { opening: { state: first } });
    player.step();
    const { player: other, notice } = opened(textOf({ sample: ROTARY, settings, player, look: FIRST_LOOK })!);
    other.stepBack();
    const text = textOf({ sample: ROTARY, settings, player: other, look: FIRST_LOOK })!;
    expect([notice, text, bits(opened(text).player.record.state)]).toEqual([null, `${HEAD}&now=${valueOf(text, 'now')}`, bits(first)]);
  });
});

describe('ロータリーの、他人の作った URL の検査（SHR-02、10.7・10.9）', () => {
  it.each<[string, string, string]>([
    ['見本と同じ並び', `${HEAD}&set=layout:rotary`, 'unreadable'],
    ['ピストンの並び', `${HEAD}&set=layout:2-360`, 'ok'],
    ['並びの名前の、大文字', `${start('idle-1')}&set=layout:Rotary`, 'unreadable'],
    ['並びを替えられない実験', `${start('kick-start-1')}&set=layout:rotary`, 'unreadable'],
    ['いちばん高い圧縮比', `${HEAD}&set=ratio:14`, 'ok'],
    ['いちばん高い圧縮比を、少しだけ越える', `${HEAD}&set=ratio:14.000000000000002`, 'out-of-range'],
    ['圧縮比 15', `${HEAD}&set=ratio:15`, 'out-of-range'],
    ['ピストンから替えて、圧縮比 15', `${start('idle-1')}&set=layout:rotary,ratio:15`, 'out-of-range'],
    ['ピストンに替えれば、圧縮比 15 も書ける', `${HEAD}&set=layout:1,ratio:15`, 'ok'],
    ['いちばん低い圧縮比', `${HEAD}&set=ratio:4`, 'ok'],
    ['圧縮比 3.9', `${HEAD}&set=ratio:3.9`, 'out-of-range'],
    ['バランサー軸', `${HEAD}&set=shaft:0.5`, 'out-of-range'],
    ['キックでの始動', `${HEAD}&set=from:kick`, 'out-of-range'],
    ['ピストンから替えて、キックでの始動', `${start('four-1')}&set=layout:rotary,from:kick`, 'out-of-range'],
    ['ローターの質量が、範囲の外', `${HEAD}&set=mass:0.005`, 'out-of-range'],
    ['ローターの質量が、範囲の端', `${HEAD}&set=mass:5`, 'ok'],
    ['見本と同じ質量', `${HEAD}&set=mass:0.84`, 'unreadable'],
    ['オクタン価', `${HEAD}&set=octane:90`, 'unreadable'],
    ['ベルトのずれ', `${HEAD}&set=slip:1`, 'unreadable'],
    ['偏心量', `${HEAD}&set=eccentricity:9`, 'unreadable'],
    ['C 室', `${HEAD}&cyl=3`, 'ok'],
    ['4 つ目の部屋', `${HEAD}&cyl=4`, 'unreadable'],
    ['部屋の文字', `${HEAD}&cyl=B`, 'unreadable'],
    ['行程の一覧', `${HEAD}&fig=row`, 'ok'],
    ['1 気筒に替えた、行程の一覧', `${HEAD}&set=layout:1&fig=row`, 'unreadable'],
    ['知らないロータリー', 'v=1&e=rotary-2', 'unknown-sample'],
  ])('%s', (_, text, expected) => expect(problem(text)).toBe(expected));

  it('値の数が、部屋 3 つぶんでなければ断る。ほかの実験の状態と取り違えない', () => {
    const NOW = valueOf(textAt(37), 'now');
    const parts = NOW.split(',');
    for (const list of [[...parts.slice(0, 5), ...parts.slice(11)], [...parts.slice(0, 11), ...parts.slice(5)], parts.slice(0, -1), [...parts, '1']]) {
      expect(problem(`${HEAD}&now=${list.join()}`)).toBe('unreadable');
      expect(problem(`${HEAD}&now=${NOW}&last=${list.join()}`)).toBe('unreadable');
    }
    for (const id of SAMPLE_IDS) expect([id, problem(`${start(id)}&now=${NOW}`) === 'unreadable']).toEqual([id, id !== ROTARY]);
    // 状態だけなら、並びを替えたものでも同じ
    expect(['idle-1&set=layout:rotary', 'rotary-1&set=layout:2-360'].map((each) => problem(`v=1&e=${each}&now=${NOW}`))).toEqual(['ok', 'unreadable']);
  });

  it('角度は 0 以上 1,080 未満。ピストンでは、720° から先を断る（10.3）', () => {
    const player = moved(0);
    while (player.record.state.angle !== 1065) player.step();
    const text = withoutLast(textOf({ sample: ROTARY, settings: settingsOf(ROTARY), player, look: FIRST_LOOK })!);
    const NOW = valueOf(text, 'now');
    const at = (angle: string, head = HEAD, now = NOW): string => problem(`${head}&now=${swapped(now, ANGLE, angle)}`);
    expect(['1065', '1080', '1095', '-15', '1079.9999'].map((angle) => at(angle))).toEqual(['ok', 'impossible', 'impossible', 'impossible', 'impossible']); // 目盛りにないところは、止まっているときだけ
    expect(problem(`${HEAD}&now=${swapped(swapped(NOW, ANGLE, '1079.9999'), OMEGA, '0')}`)).toBe('ok');
    const four = createPlayer(sampleEngine('four-1'));
    for (let i = 0; i < 47; i += 1) four.step();
    const other = valueOf(textOf({ sample: 'four-1', settings: settingsOf('four-1'), player: four, look: FIRST_LOOK })!, 'now');
    expect(['705', '720', '735'].map((angle) => at(angle, start('four-1'), other))).toEqual(['ok', 'impossible', 'impossible']);
  });

  it('どの部屋でも、ありえない中身を断り、つながらない直前の記録は捨てて知らせる（AD-22）', () => {
    const text = textAt(37);
    const [NOW, LAST] = [valueOf(text, 'now'), valueOf(text, 'last')];
    for (const room of [0, 1, 2]) for (const part of [MASS, ENERGY]) {
      const place = placeOf(room, part);
      expect([place, problem(`${HEAD}&now=${swapped(NOW, place, '1e+300')}`), problem(`${HEAD}&now=${NOW}&last=${swapped(LAST, place, '1e+300')}`)]).toEqual([place, 'impossible', 'impossible']);
      const { notice, player } = opened(text.replace(LAST, swapped(LAST, place, String(Number(LAST.split(',')[place]) * 1.001))));
      expect([place, notice, player.latest, bits(player.record.state)]).toEqual([place, { kind: 'dropped' }, 0, bits(moved(37).record.state)]);
    }
    for (const list of [swapped(LAST, CYCLE_AT, '3'), swapped(LAST, ANGLE, '525'), swapped(LAST, OMEGA, '200')]) expect(opened(text.replace(LAST, list)).notice).toEqual({ kind: 'dropped' });
  });

  it('圧縮の始まりで点火済みと書いた URL は、直前の記録が無くても断る。通すと、次の点火が消える（3aC-01）', () => {
    for (const [room, count] of [18, 42, 66].entries()) {
      const text = withoutLast(textAt(count));
      const now = valueOf(text, 'now');
      const place = placeOf(room, FIRED);
      expect([room, now.split(',')[place], problem(text), problem(text.replace(now, swapped(now, place, '1')))]).toEqual([room, '0', 'ok', 'impossible']);
    }
  });

  it('点火の手前で「燃え始めた直後」と書いた URL は、直前の記録が無くても断る。サイクルの始まりの勢いを書き換えたものも（3aS-01・02）', () => {
    const edited = (text: string, ...changes: readonly (readonly [number, string])[]): string => {
      const now = valueOf(text, 'now');
      return problem(text.replace(now, changes.reduce((list, [place, value]) => swapped(list, place, value), now)));
    };
    for (const [room, count] of [35, 59, 83].entries()) {
      const text = withoutLast(textAt(count));
      const [age, duration] = [placeOf(room, AGE), placeOf(room, DURATION)];
      const values = valueOf(text, 'now').split(',');
      expect([room, values[age], values[duration], problem(text)]).toEqual([room, '', '', 'ok']);
      for (const [a, d] of [['0', '0.006'], ['0', '0.1'], ['0.000001', '0.006']] as const) expect([room, a, d, edited(text, [age, a], [duration, d])]).toEqual([room, a, d, 'impossible']);
    }
    const text = withoutLast(textAt(72));
    expect([problem(text), edited(text, [START_ENERGY, '1'])]).toEqual(['ok', 'impossible']);
  });

  it('燃えたまま逆転して、圧縮の始まりを通った記録も、往復して同じ（3aS-01）', () => {
    const { settings, engine } = built(ROTARY, { inertia: 0.001, rpm: 1727, throttle: 1, advance: 60 });
    const player = createPlayer(engine);
    let left = 0;
    for (let i = 0; i < 40; i += 1) {
      player.step();
      checkRecord(player, ROTARY, settings);
      left += player.record.state.chambers.filter(({ burn, fired }) => burn !== null && !fired).length;
    }
    expect(left).toBeGreaterThan(5);
  });

  it.each([1, 2, 3])('種 %d: でたらめに書き換えても、例外が出ない。読めたものは、書き直すと同じになり、動かしても解説が壊れない', (seed) => {
    const random = randomNumbers(2400 + seed);
    const seen = new Map<string, number>();
    const texts = [textAt(37, { ...FIRST_LOOK, cylinder: 2 }), withoutLast(textAt(61, { figure: 'row', wave: 'speed', tab: 'compare', cylinder: 1 }, { ratio: 8 })), textAt(13).replace(HEAD, `${start('twin-1')}&set=layout:rotary,mass:0.84,weight:1`)];
    for (let i = 0; i < 900; i += 1) {
      const full = texts[i % texts.length]!;
      const letters = `${full}0123456789.,:=&-+e%`;
      const at = Math.floor(random() * full.length);
      const text = full.slice(0, at) + (random() < 0.7 ? letters[Math.floor(random() * letters.length)]! : '') + full.slice(at + (random() < 0.7 ? 1 : 0));
      const result = decodeShare(text);
      const answer = result.ok ? 'ok' : result.problem;
      seen.set(answer, (seen.get(answer) ?? 0) + 1);
      if (!result.ok) continue;
      if (encodeShare(result.shared)?.split('&').sort().join() !== text.split('&').sort().join()) throw new Error(text);
      if (i % 9 !== 0) continue;
      const { player, settings } = opened(text);
      for (let n = 0; n < 3; n += 1) {
        expectSound(player, settings, text);
        player.step();
      }
    }
    for (const kind of ['ok', 'unreadable', 'impossible']) expect(seen.get(kind) ?? 0, kind).toBeGreaterThan(8);
  });

  it.each([1, 2])('種 %d: 検査を通る、でたらめな状態を開いて動かしても、どの部屋の解説も「前と後」も壊れない', (seed) => {
    const random = randomNumbers(2500 + seed);
    const pick = picker(random);
    let [tried, burning] = [0, 0];
    // 燃え方の検査（10.3）で断られるものが多いので、通るものが 20 個になるまで作る
    for (let i = 0; i < 400 && tried < 20; i += 1) {
      const { settings, engine } = built(ROTARY, { inertia: pick(0.001, 10), ratio: pick(4, 14), weight: random() });
      const isStill = random() < 0.4;
      const angle = isStill ? random() * 1079.99 : 15 * Math.floor(random() * 72);
      const chambers = mapCylinders(engine.chambers, ({ delay, shapeAt }) => {
        const temperature = pick(50, 20_000);
        const mass = (pick(1, 1e9) * shapeAt(cylinderAngle(angle, delay, PERIOD)).volume) / (engine.gas.constant * temperature);
        const duration = pick(0.000683, 0.0574); // 点火の速さで作れる範囲（10.3）
        return { mass, energy: mass * engine.gas.heatAtVolume * temperature, fuel: mass * engine.fuel.share * random(), fired: random() < 0.5, burn: random() < 0.5 ? null : { age: duration * random() * 0.999, duration }, autoignition: null, hydrogen: null };
      });
      const state: State = {
        cycle: Math.round(pick(-1e9, 1e9)), angle, omega: isStill ? 0 : (random() < 0.5 ? -1 : 1) * pick(1e-9, 2000), time: pick(0.06, 1e6), cycleEnergy: pick(1e-12, 1e6), chambers,
        controls: { throttle: random(), load: pick(0.1, 1000), advance: pick(-20, 60), spark: random() < 0.9 },
      };
      const text = encodeShare({ sample: ROTARY, settings, engine, opening: { state }, look: { ...FIRST_LOOK, cylinder: i % ROOMS } });
      if (text === null) continue;
      tried += 1;
      burning += chambers.filter(({ burn }) => burn !== null).length;
      const { player } = opened(text);
      for (let n = 0; n < 3; n += 1) {
        expectSound(player, settings, text);
        player.step();
      }
    }
    expect(tried).toBe(20);
    expect(burning).toBeGreaterThan(10);
  });
});
