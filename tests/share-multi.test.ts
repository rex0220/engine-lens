import { describe, expect, it } from 'vitest';
import { type Controls, cylinderAngle, initialState, mapCylinders, type State, withControls } from '../src/engine';
import { MODELS, type SampleId } from '../src/samples';
import { decodeShare, encodeShare, MAX_LENGTH } from '../src/share';
import { canDivide, sampleEngine, SETTING_KEYS, type Settings, settingsOf } from '../src/share/experiment';
import { LAYOUT_IDS, type LayoutId, PISTON_LAYOUTS, ROTARY } from '../src/share/layout';
import { figuresFor, FIRST_LOOK, type Look, TABS, WAVES } from '../src/share/look';
import { TEXTS, tellStory } from '../src/text';
import { createComparer } from '../src/ui/model/compare';
import { textOf } from '../src/ui/model/opened';
import { createPlayer, type Player } from '../src/ui/model/player';
import { createRecent } from '../src/ui/model/recent';
import { createTeller } from '../src/ui/model/teller';
import { CYCLE, MULTI, picker, PLAIN, randomNumbers, SHARED_IDS, withState } from './helpers';
import { bits, built, checkRecord, opened, problem, rangesFor, read, start, swapped, valueOf, written } from './shared';

// 2 気筒以上の共有 URL（SHR-01〜06、docs/architecture.md 6.7・6.9）。1 気筒と同じ決まりは share.test.ts で確かめる。

/** 1 つの状態の値の数。全体が 5、操作が 4、気筒ごとに 6 */
const countOf = (cylinders: number): number => 9 + 6 * cylinders;
const [MASS, ENERGY, FIRED, AGE, DURATION] = [0, 1, 3, 4, 5];
/** 気筒 `cylinder`（0 から数える）の、`part` 番目の値の場所 */
const placeOf = (cylinder: number, part: number): number => 5 + 6 * cylinder + part;
const divided = (layout: LayoutId, changes: Partial<Settings> = {}) => built('idle-1', { layout, ...changes });
const lookAt = (index: number, cylinders: number): Look => {
  const figures = figuresFor(cylinders);
  return { figure: figures[index % figures.length]!, wave: WAVES[index % WAVES.length]!, tab: TABS[(index >> 1) % TABS.length]!, cylinder: index % cylinders };
};
const moved = (sample: SampleId, count: number): Player => {
  const player = createPlayer(sampleEngine(sample));
  for (let i = 0; i < count; i += 1) player.step();
  return player;
};

describe('2 気筒以上の、共有 URL の往復（SHR-01・04・06）', () => {
  it.each(MULTI)('並び %s: すべての記録が、見え方も含めて、ビットまで同じに戻る。どれも 2,000 文字以内で、直前の記録が入る', (layout) => {
    const { engine, settings } = divided(layout);
    const player = createPlayer(engine);
    expect(checkRecord(player, 'idle-1', settings)).toBe(`v=1&e=idle-1&set=layout:${layout}`);
    const lengths: number[] = [];
    for (let i = 1; i <= 200; i += 1) {
      player.step();
      const text = checkRecord(player, 'idle-1', settings, lookAt(i, engine.chambers.length));
      for (const key of ['now', 'last']) expect(valueOf(text, key).split(',')).toHaveLength(countOf(engine.chambers.length));
      lengths.push(text.length);
    }
    expect(Math.max(...lengths)).toBeLessThan(1450);
  });

  it.each([1, 2, 3])('種 %d: でたらめに組み替え、途中で操作しても、往復して同じ', (seed) => {
    const random = randomNumbers(1900 + seed);
    const pick = picker(random);
    const seen = new Set<string>();
    for (let i = 0; i < 8; i += 1) {
      const sample = MODELS.multi[Math.floor(random() * MODELS.multi.length)]!;
      const layout = PISTON_LAYOUTS[Math.floor(random() * PISTON_LAYOUTS.length)]!;
      const ranges = rangesFor(sample).filter(([key]) => key !== 'shaft'); // 2 気筒以上では使えない
      const changes = Object.fromEntries(ranges.filter(() => random() < 0.5).map(([key, { min, max }]) => [key, pick(min, max)]));
      const { settings, engine } = built(sample, { ...changes, layout, throttle: random(), advance: pick(-20, 60) });
      const player = createPlayer(engine);
      for (let n = 0; n < 24; n += 1) {
        if (random() < 0.15) player.control([{ throttle: random() }, { load: pick(0, 20) }, { advance: pick(-20, 60) }, { spark: random() < 0.5 }][Math.floor(random() * 4)] as Partial<Controls>);
        else player.step();
        checkRecord(player, sample, settings, lookAt(Math.floor(random() * 100), engine.chambers.length));
      }
      seen.add(layout);
    }
    expect(seen.size).toBeGreaterThan(2);
  });

  it('決まった順に書く。`layout` は `set` のいちばん前、`cyl` は 1 から数えて、いちばん後ろ。省けるものは書かない', () => {
    for (const id of MODELS.multi) expect(textOf({ ...opened(start(id)) })).toBe(start(id));
    const { settings, engine } = built('six-1', { layout: '2-180', inertia: 0.02, weight: 0.25, rpm: 1500, load: 2 });
    const opening = { state: initialState(engine) };
    const set = 'set=layout:2-180,inertia:0.02,weight:0.25,rpm:1500,load:2';
    expect(written({ sample: 'six-1', settings, engine, opening, look: { figure: 'row', wave: 'speed', tab: 'compare', cylinder: 1 } })).toBe(`v=1&e=six-1&${set}&fig=row&wave=speed&tab=compare&cyl=2`);
    expect(written({ sample: 'six-1', settings, engine, opening })).toBe(`v=1&e=six-1&${set}`);
    expect(read(`v=1&e=six-1&${set}`).settings).toEqual(settings);
    // 多気筒の実験を、1 気筒に組み替えたもの。`shaft` と `from` も、1 気筒なら書ける
    const single = built('four-1', { layout: '1', shaft: 0.5, from: 'kick' });
    const text = written({ sample: 'four-1', settings: single.settings, engine: single.engine, opening: { state: initialState(single.engine) } });
    expect(text).toBe('v=1&e=four-1&set=layout:1,shaft:0.5,from:kick');
    expect(read(text).engine.definition).toEqual(single.engine.definition);
  });

  it('状態は、全体の 5 個、1 番から順の気筒の 6 個ずつ、操作の 4 個。燃えていない気筒は、2 つが空', () => {
    const { settings, engine } = divided('2-360');
    const first = initialState(engine);
    const whole = withState(first, { cycle: 12, angle: 345, omega: 0, time: 34.5, cycleEnergy: 56.7, controls: { throttle: 0.25, load: 3, advance: -4, spark: false } }, { fuel: 1e-7, fired: true, burn: { age: 0.0009, duration: 0.008 } });
    const state = withState(whole, {}, { fuel: 2e-7, fired: false, burn: null }, 1);
    const [one, two] = first.chambers.map(({ mass, energy }) => `${mass},${energy}`);
    expect(one).not.toBe(two);
    expect(written({ settings, engine, opening: { state } })).toBe(`v=1&e=idle-1&set=layout:2-360&now=12,345,0,34.5,56.7,${one},1e-7,1,0.0009,0.008,${two},2e-7,0,,,0.25,3,-4,0`);
  });

  it('見え方のすべての組が、往復して同じ（SHR-03）', () => {
    const { settings, engine, opening } = read(start('four-1'));
    for (const figure of figuresFor(4)) for (const wave of WAVES) for (const tab of TABS) for (const cylinder of [0, 1, 2, 3]) {
      const look = { figure, wave, tab, cylinder };
      const text = written({ sample: 'four-1', settings, engine, opening, look });
      expect(read(text).look).toEqual(look);
      expect(text.split('&')).toHaveLength(2 + Number(figure !== 'section') + Number(wave !== 'torque') + Number(tab !== 'values') + Number(cylinder !== 0));
    }
  });
});

describe('長すぎる URL では、直前の記録を省く（SHR-04・06、2aR-05）', () => {
  // すべての気筒が燃えていて、どの数も桁が多い状態。圧力の低いガスは、質量もエネルギーも小さく、文字が長い
  const tiny = 1.2345678901234567e-100;
  const { settings, engine } = divided('6', { inertia: 0.012345678901234568, ratio: 12.345678901234567, mass: 0.12345678901234568, weight: tiny, rpm: 1234.5678901234567, throttle: 3 * tiny, load: tiny, advance: -tiny, spark: false });
  const angle = 123.45678901234568;
  const at = (time: number): State => ({
    cycle: -999999999, angle, omega: 0, time, cycleEnergy: 1.2345678901234568e-11,
    chambers: mapCylinders(engine.chambers, ({ delay, shapeAt }) => {
      const mass = (2.345678901234567 * shapeAt(cylinderAngle(angle, delay, CYCLE)).volume) / (engine.gas.constant * 314.1592653589793);
      return { mass, energy: mass * engine.gas.heatAtVolume * 314.1592653589793, fuel: tiny, fired: true, burn: { age: tiny, duration: 0.0001234567890123456 }, autoignition: null, hydrogen: null };
    }),
    controls: { throttle: tiny, load: tiny, advance: -tiny, spark: false },
  });
  const LONG = 123456.78901234567;
  const LOOK: Look = { figure: 'row', wave: 'temperature', tab: 'vibration', cylinder: 5 };
  const textAt = (time: number, look = LOOK, hasBefore = true): string => {
    const before = at(time);
    return written({ settings, engine, look, opening: { state: withControls(before, { throttle: 2 * tiny }), before: hasBefore ? before : undefined } });
  };
  /** `last` を省かなかったときの長さ。`now` とは操作の値だけが違い、長さは同じ */
  const wholeLength = (time: number, look = LOOK): number => {
    const text = textAt(time, look, false);
    return text.length + '&last='.length + valueOf(text, 'now').length;
  };

  it('2,000 文字を超えるなら `last` を書かない。いまの状態・定義・見え方は、ビットまで同じに開ける', () => {
    expect(wholeLength(LONG)).toBeGreaterThan(MAX_LENGTH);
    const text = textAt(LONG);
    expect(text).toBe(textAt(LONG, LOOK, false));
    expect(text).not.toContain('last=');
    expect(text.length).toBeLessThan(1400);

    const { player, settings: seen, look, notice } = opened(text);
    expect([bits(player.record.state), player.engine.definition, seen, look, notice]).toEqual([bits(withControls(at(LONG), { throttle: 2 * tiny })), engine.definition, settings, LOOK, null]);
    // 戻れず、直前の収支も出さない
    const { record } = player;
    player.stepBack();
    expect([player.record === record, player.latest, player.droppedBefore]).toEqual([true, 0, false]);
    expect(createRecent(player).at(player.finished, 0).near).toEqual([]);
    expect(createTeller(player, createRecent(player)).story!.headline.kind).toBe('opened');
    expect(textOf({ sample: 'idle-1', settings: seen, player, look })).toBe(text);
  });

  it('ちょうど 2,000 文字なら省かない。1 文字長ければ省く', () => {
    // 時刻の桁と、波形の名前で、長さを替える
    const cases = Array.from({ length: 12 }, (_, digits) => Number(LONG.toFixed(digits))).flatMap((time) => WAVES.map((wave): [number, Look] => [time, { ...LOOK, wave }]));
    const [exact, above] = [MAX_LENGTH, MAX_LENGTH + 1].map((length) => cases.find((each) => wholeLength(...each) === length)!);
    const text = textAt(...exact!);
    expect([text.length, text.includes('&last='), problem(text), opened(text).player.latest]).toEqual([MAX_LENGTH, true, 'ok', 1]);
    expect(textAt(...above!)).not.toContain('&last=');
  });
});

describe('2 気筒以上の、他人の作った URL の検査（SHR-02）', () => {
  const FULL = textOf({ sample: 'four-1', settings: settingsOf('four-1'), player: moved('four-1', 30), look: { figure: 'row', wave: 'pressure', tab: 'vibration', cylinder: 2 } })!;
  const [NOW, LAST] = [valueOf(FULL, 'now'), valueOf(FULL, 'last')];
  const HEAD = start('four-1');
  const now = (index: number, value: string): string => `${HEAD}&now=${swapped(NOW, index, value)}`;
  const parts = NOW.split(',');
  const SINGLE = textOf({ sample: 'idle-1', settings: settingsOf('idle-1'), player: moved('idle-1', 30), look: FIRST_LOOK })!;

  it('気筒の数と、状態の値の数が合わなければ断る', () => {
    expect(problem(FULL)).toBe('ok');
    expect(parts).toHaveLength(33);
    // 自然着火を計算する実験の個数は、share-ignition.test.ts で調べる
    for (const id of PLAIN) {
      const count = countOf(sampleEngine(id).chambers.length);
      for (const [text, cylinders] of [[NOW, 4], [valueOf(SINGLE, 'now'), 1]] as const) {
        const answer = problem(`${start(id)}&now=${text}`);
        expect(answer === 'unreadable', `${id} に ${cylinders} 気筒`).toBe(count !== countOf(cylinders));
      }
    }
    // 気筒 1 つぶん、値 1 つぶんの過不足
    for (const list of [[...parts.slice(0, 5), ...parts.slice(11)], [...parts.slice(0, 11), ...parts.slice(5)], parts.slice(0, -1), [...parts, '1']]) {
      expect(problem(`${HEAD}&now=${list.join()}`)).toBe('unreadable');
      expect(problem(`${HEAD}&now=${NOW}&last=${list.join()}`)).toBe('unreadable');
    }
  });

  it.each<[string, string, string]>([
    ['1 番は、書かずに省く', `${HEAD}&cyl=1`, 'unreadable'],
    ['0 番', `${HEAD}&cyl=0`, 'unreadable'],
    ['気筒の数より大きい', `${HEAD}&cyl=5`, 'unreadable'],
    ['いちばん後ろの気筒', `${HEAD}&cyl=4`, 'ok'],
    ['番号の書き方が違う', `${HEAD}&cyl=02`, 'unreadable'],
    ['番号が整数でない', `${HEAD}&cyl=1.5`, 'unreadable'],
    ['番号が空', `${HEAD}&cyl=`, 'unreadable'],
    ['番号が負', `${HEAD}&cyl=-1`, 'unreadable'],
    ['1 気筒で、気筒を選んでいる', 'v=1&e=idle-1&cyl=2', 'unreadable'],
    ['1 気筒の、並びの図', 'v=1&e=idle-1&fig=row', 'unreadable'],
    ['2 気筒に替えたものの、並びの図と 2 番', 'v=1&e=idle-1&set=layout:2-180&fig=row&cyl=2', 'ok'],
    ['1 気筒に替えたものの、並びの図', `${HEAD}&set=layout:1&fig=row`, 'unreadable'],
    ['1 気筒に替えたもので、気筒を選んでいる', `${HEAD}&set=layout:1&cyl=2`, 'unreadable'],
    ['見本と同じ並び', `${HEAD}&set=layout:4`, 'unreadable'],
    ['知らない並び', `${HEAD}&set=layout:3`, 'unreadable'],
    ['並びの名前が、オブジェクトの持ち物', `${HEAD}&set=layout:toString`, 'unreadable'],
    ['並びが空', `${HEAD}&set=layout:`, 'unreadable'],
    ['2 気筒以上の、バランサー軸', `${HEAD}&set=shaft:0.5`, 'out-of-range'],
    ['2 気筒以上の、キックでの始動', `${HEAD}&set=from:kick`, 'out-of-range'],
    ['質量の合計が、組み替えの範囲の外（6.3）', `${HEAD}&set=mass:0.005`, 'out-of-range'],
  ])('%s', (_, text, expected) => expect(problem(text)).toBe(expected));

  it('並びを組み替えられない実験の `layout` は断る（UI-14）', () => {
    for (const id of SHARED_IDS) for (const layout of LAYOUT_IDS) {
      // ロータリーは、まだ URL にしない（設計書 10.10 の 4 で開けるようにする）
      const isOk = canDivide(id) && layout !== settingsOf(id).layout && layout !== ROTARY;
      expect([id, layout, problem(`${start(id)}&set=layout:${layout}`)]).toEqual([id, layout, isOk ? 'ok' : 'unreadable']);
    }
  });

  it.each(['', '1.0', '+1', '-0', '1e3', 'NaN', 'Infinity'])('数の書き方 `%s` を、どの気筒の値でも断る', (wrong) => {
    parts.forEach((part, index) => {
      if (part !== '' || wrong !== '') expect(problem(now(index, wrong)), String(index)).toBe('unreadable');
    });
    for (const key of SETTING_KEYS) expect(problem(`${HEAD}&set=${key}:${wrong}`), key).toBe('unreadable');
  });

  it('どの気筒の、ありえない中身も断る。直前の記録の中身も調べる', () => {
    for (const cylinder of [0, 1, 2, 3]) {
      for (const part of [MASS, ENERGY]) {
        const place = placeOf(cylinder, part);
        expect(problem(now(place, '1e+300')), String(place)).toBe('impossible');
        expect(problem(`${HEAD}&now=${NOW}&last=${swapped(LAST, place, '1e+300')}`), String(place)).toBe('impossible');
      }
      expect(problem(now(placeOf(cylinder, FIRED), '2'))).toBe('unreadable');
      const calm = swapped(swapped(NOW, placeOf(cylinder, AGE), ''), placeOf(cylinder, DURATION), '');
      const withBurn = (age: string, duration: string): string => `${HEAD}&now=${swapped(swapped(calm, placeOf(cylinder, AGE), age), placeOf(cylinder, DURATION), duration)}`;
      expect([withBurn('0', '0.01'), withBurn('0', ''), withBurn('', '0.01'), withBurn('0.02', '0.01')].map(problem)).toEqual(['ok', 'unreadable', 'unreadable', 'impossible']);
    }
  });

  it('どの気筒でも、直前の記録がつながらなければ、いまの状態だけで開いて、そう知らせる', () => {
    expect(opened(FULL).notice).toBeNull();
    for (const cylinder of [0, 1, 2, 3]) for (const part of [MASS, ENERGY]) {
      const place = placeOf(cylinder, part);
      const text = FULL.replace(LAST, swapped(LAST, place, String(Number(LAST.split(',')[place]) * 1.001)));
      const { notice, player, look } = opened(text);
      expect([notice, player.latest, look.cylinder]).toEqual([{ kind: 'dropped' }, 0, 2]);
      expect(bits(player.record.state)).toBe(bits(opened(FULL).player.record.state));
    }
  });

  it.each([1, 2, 3])('種 %d: でたらめに書き換えても、例外が出ない。読めたものは、書き直すと同じになる', (seed) => {
    const random = randomNumbers(140 + seed);
    const letters = `${FULL}0123456789.,:=&-+e%`;
    const seen = new Map<string, number>();
    for (let i = 0; i < 700; i += 1) {
      const at = Math.floor(random() * FULL.length);
      const text = FULL.slice(0, at) + (random() < 0.7 ? letters[Math.floor(random() * letters.length)]! : '') + FULL.slice(at + (random() < 0.7 ? 1 : 0));
      const result = decodeShare(text);
      const answer = result.ok ? 'ok' : result.problem;
      seen.set(answer, (seen.get(answer) ?? 0) + 1);
      if (result.ok && encodeShare(result.shared)?.split('&').sort().join() !== text.split('&').sort().join()) throw new Error(text);
    }
    for (const kind of ['ok', 'unreadable', 'impossible']) expect(seen.get(kind) ?? 0, kind).toBeGreaterThan(0);
  });
});

describe('初めの状態の、最後の桁の違い（6.7、ENG-02）', () => {
  /** 別の CPU の初めの状態の代わり。2 番の気筒のエネルギーの、最後の桁だけが違う */
  const apart = (state: State): State => withState(state, {}, { energy: state.chambers[1]!.energy * (1 + 2 ** -52) }, 1);

  it('別の CPU で作った、初めから 1 つ進めた URL を開き、1 つ戻って作った URL も、どちらの CPU でも開ける', () => {
    const { settings, engine } = built('six-1');
    const first = apart(initialState(engine));
    expect(bits(first)).not.toBe(bits(initialState(engine)));
    const player = createPlayer(engine, { opening: { state: first } });
    player.step();
    const { player: other } = opened(textOf({ sample: 'six-1', settings, player, look: FIRST_LOOK })!);
    other.stepBack();
    // こちらの初めの状態と違うので、`now` を書く
    const text = textOf({ sample: 'six-1', settings, player: other, look: FIRST_LOOK })!;
    expect(text).toBe(`${start('six-1')}&now=${valueOf(text, 'now')}`);
    expect(bits(opened(text).player.record.state)).toBe(bits(first));
    // 向こうの初めの状態とは同じ。省けるはずの `now` でも、断らない
    const own = written({ sample: 'six-1', settings, engine, opening: { state: initialState(engine), before: first } });
    const there = opened(own.replace(/&last=.*/, ''));
    expect([own.includes('&now='), there.player.record.cause, bits(there.player.record.state)]).toEqual([true, { type: 'initial' }, bits(initialState(engine))]);
  });
});

describe('2 気筒以上の、開いた画面（SHR-03・04）', () => {
  it('短い URL は、その実験の初めを、1 番の気筒で開く', () => {
    for (const id of MODELS.multi) {
      const { sample, player, look, notice } = opened(start(id));
      expect([sample, bits(player.record.state), player.record.cause, player.latest, look, notice]).toEqual([id, bits(initialState(sampleEngine(id))), { type: 'initial' }, 0, FIRST_LOOK, null]);
    }
  });

  it.each([1, 2])('種 %d: 検査を通る、でたらめな状態を開いて動かしても、どの気筒の解説も「前と後」も壊れない', (seed) => {
    const random = randomNumbers(170 + seed);
    const pick = picker(random);
    let tried = 0;
    for (let i = 0; i < 40; i += 1) {
      const layout = MULTI[i % MULTI.length]!;
      const { settings, engine } = divided(layout, { inertia: pick(0.001, 10), ratio: pick(4, 25) });
      const isStill = random() < 0.4;
      const angle = isStill ? random() * 719.99 : 15 * Math.floor(random() * 48);
      const chambers = mapCylinders(engine.chambers, ({ delay, shapeAt }) => {
        const temperature = pick(50, 20_000);
        const mass = (pick(1, 1e9) * shapeAt(cylinderAngle(angle, delay, CYCLE)).volume) / (engine.gas.constant * temperature);
        const duration = pick(1e-4, 0.1);
        return { mass, energy: mass * engine.gas.heatAtVolume * temperature, fuel: mass * engine.fuel.share * random(), fired: random() < 0.5, burn: random() < 0.5 ? null : { age: duration * random() * 0.999, duration }, autoignition: null, hydrogen: null };
      });
      const state: State = {
        cycle: Math.round(pick(-1e9, 1e9)), angle, omega: isStill ? 0 : (random() < 0.5 ? -1 : 1) * pick(1e-9, 2000), time: pick(1e-9, 1e6), cycleEnergy: pick(1e-12, 1e6), chambers,
        controls: { throttle: random(), load: pick(0.1, 1000), advance: pick(-20, 60), spark: random() < 0.9 },
      };
      const text = encodeShare({ sample: 'idle-1', settings, engine, opening: { state }, look: { ...FIRST_LOOK, cylinder: i % engine.chambers.length } });
      if (text === null) continue;
      tried += 1;
      const { player, look } = opened(text);
      const recent = createRecent(player);
      const [teller, comparer] = [createTeller(player, recent, look.cylinder), createComparer(player, settings)];
      for (let n = 0; n < 4; n += 1) {
        teller.see((look.cylinder + n) % engine.chambers.length);
        const texts = Object.values(TEXTS).map((words) => Object.values(tellStory(teller.story!, words)).flat().join(' '));
        const { average, highestPressure, strongestShake, zero, swing, couples } = comparer.outcome;
        const said = `${texts.join(' ')} ${[average.degrees, average.rpm, highestPressure, strongestShake, zero?.angle, swing, couples?.first, couples?.second].join(' ')}`;
        if (/NaN|undefined|Infinity/.test(said)) throw new Error(`${text}\n${said}`);
        player.step();
      }
    }
    expect(tried).toBeGreaterThan(20);
  });
});
