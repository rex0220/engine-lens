import { describe, expect, it } from 'vitest';
import { type ControlChanges, type Engine, initialState, inspect, isDiesel, type State, trace } from '../src/engine';
import type { SampleId } from '../src/samples';
import { decodeShare, encodeShare, MAX_LENGTH } from '../src/share';
import { controlKeysOf, sampleEngine, type Settings, settingsOf } from '../src/share/experiment';
import { TABS, WAVES } from '../src/share/look';
import { TEXTS, tellStory } from '../src/text';
import { createComparer } from '../src/ui/model/compare';
import { openText, textOf } from '../src/ui/model/opened';
import { createPlayer, type Player } from '../src/ui/model/player';
import { createRecent } from '../src/ui/model/recent';
import { createTeller } from '../src/ui/model/teller';
import { IGNITED, picker, PLAIN, randomNumbers, run, withState } from './helpers';
import { bits, built, checkRecord, opened, problem, rangesFor, read, start, swapped, valueOf, written } from './shared';

// 自然着火を計算する実験の共有 URL（SHR-01〜06、docs/architecture.md 7.7・7.9）。ほかの実験と同じ決まりは share.test.ts で確かめる。

/** 値の場所。`REFERENCE` はガソリンだけ、`FROM` と `WAITED` は軽油だけ */
const [ANGLE, TIME, FUEL, FIRED, AGE, DURATION, PROGRESS, REFERENCE, FROM, WAITED] = [1, 3, 7, 8, 9, 10, 11, 12, 12, 13];
/** 1 つの状態の値の数 */
const countFor = (sample: SampleId): number => (isDiesel(sampleEngine(sample)) ? 18 : 17);
/** 途中の角度の状態だけを書いた URL。直前の記録は無い */
function textAt(sample: SampleId, changes: Partial<Settings>, state: State | number, given = built(sample, changes)): string {
  const { settings, engine } = given;
  return written({ sample, settings, engine, opening: { state: typeof state === 'number' ? stateAt(engine, state) : state } });
}
const stateAt = (engine: Engine, angle: number): State => run(engine, initialState(engine), (state) => state.cycle === 0 && state.angle === angle).state;
/** `now` の、いくつかの場所を書き換える */
const edited = (text: string, changes: Readonly<Record<number, string>>): string =>
  text.replace(valueOf(text, 'now'), Object.entries(changes).reduce((list, [index, value]) => swapped(list, Number(index), value), valueOf(text, 'now')));
const moved = (sample: SampleId, changes: Partial<Settings>, count: number): Player => {
  const player = createPlayer(built(sample, changes).engine);
  for (let i = 0; i < count; i += 1) player.step();
  return player;
};

describe('自然着火のある記録の、共有 URL の往復（SHR-01・04・06）', () => {
  it('状態は、ガソリンが 17 個、軽油が 18 個。そのときに無い値は空', () => {
    const numbersOf = (state: State): readonly (number | boolean)[] => {
      const { cycle, angle, omega, time, cycleEnergy, chambers: [{ mass, energy }] } = state;
      return [cycle, angle, omega, time, cycleEnergy, mass, energy];
    };
    const knock = sampleEngine('knock-1');
    const burning = withState(stateAt(knock, 360), {}, { fuel: 1e-7, burn: { age: 0.001, duration: 0.005 }, autoignition: { progress: 0.25, reference: 390.5, injected: null } });
    expect(valueOf(textAt('knock-1', {}, burning), 'now')).toBe(`${numbersOf(burning).join()},1e-7,1,0.001,0.005,0.25,390.5,1,16,14,1`);
    const before = withState(stateAt(knock, 345), {}, { fuel: 1e-7, autoignition: { progress: 0.125, reference: null, injected: null } });
    expect(valueOf(textAt('knock-1', {}, before), 'now')).toBe(`${numbersOf(before).join()},1e-7,0,,,0.125,,1,16,14,1`);

    const idle = sampleEngine('diesel-idle-1');
    const waiting = withState(stateAt(sampleEngine('diesel-cold-1'), 360), {}, { fuel: 1e-7, autoignition: { progress: 0.25, reference: null, injected: { angle: 350.5, age: 0.0005 } } });
    expect(valueOf(textAt('diesel-cold-1', {}, waiting), 'now')).toBe(`${numbersOf(waiting).join()},1e-7,1,,,0.25,350.5,0.0005,0.3,0,10,1`);
    const lit = withState(stateAt(idle, 360), {}, { fuel: 1e-7, burn: { age: 0.001, duration: 0.005 } });
    expect(valueOf(textAt('diesel-idle-1', {}, lit), 'now')).toBe(`${numbersOf(lit).join()},1e-7,1,0.001,0.005,1,,,0.3,0,10,1`);
  });

  it('組み替えの値と操作は、決まった順に、見本と違うものだけを書く', () => {
    for (const [sample, set] of [
      ['knock-1', 'inertia:0.1,ratio:12,octane:95.5,mass:0.5,rpm:1500,throttle:0.5,load:12,advance:20,spark:0'],
      ['diesel-idle-1', 'inertia:0.1,ratio:17,wall:27,mass:0.5,rpm:900,amount:1,load:2,advance:15.5,injection:0'],
      ['diesel-cold-1', 'ratio:18,wall:0,from:running,amount:0.5,advance:-5'],
    ] as const) {
      const text = `${start(sample)}&set=${set}`;
      const shared = read(text);
      expect(encodeShare(shared)).toBe(text);
      const given = Object.fromEntries(set.split(',').map((item) => item.split(':')).map(([key, value]) => [key, key === 'from' ? value : key === 'spark' || key === 'injection' ? value === '1' : Number(value)]));
      expect(shared.settings).toEqual({ ...settingsOf(sample), ...given });
      // 操作の初めの値は、そのまま、いまの操作の値になる
      const { controls } = shared.opening.state;
      expect(controls).toEqual(Object.fromEntries(controlKeysOf(controls).map((key) => [key, shared.settings[key]])));
    }
  });

  it.each<[string, SampleId, Partial<Settings>, number]>([
    ['ノッキングする所', 'knock-1', {}, 25],
    ['ノッキングが、区間をまたぐ', 'knock-1', { advance: 17 }, 24],
    ['火花より前に、自然に火が付く', 'knock-1', { ratio: 25, octane: 80, advance: -20 }, 24],
    ['噴いて、同じ区間で付く', 'diesel-idle-1', {}, 23],
    ['冷えた始動で、付かない', 'diesel-cold-1', {}, 22],
    ['圧縮比 18 の始動', 'diesel-cold-1', { ratio: 18 }, 24],
    ['待つ間に逆転して、逆向きに回りながら付く（2bR-03）', 'diesel-cold-1', { ratio: 18, rpm: 274, advance: 60 }, 20],
    ['待つ間に逆転して、180° に戻る（2bR-02）', 'diesel-cold-1', { ratio: 10, rpm: 200, advance: 60 }, 12],
  ])('%s: その前後 30 件の記録が、ビットまで同じに戻る', (_, sample, changes, near) => {
    const { settings } = built(sample, changes);
    const player = createPlayer(built(sample, changes).engine);
    const kinds = new Set<string>();
    for (let i = 0; i < near + 15; i += 1) {
      player.step();
      if (player.halt !== null) break;
      for (const { kind } of player.record.events) kinds.add(kind);
      if (i >= near - 15) checkRecord(player, sample, settings);
    }
    expect(['knock', 'ignition', 'injection', 'reversed'].some((kind) => kinds.has(kind))).toBe(true);
  });

  it.each([1, 2, 3, 4])('種 %d: でたらめに組み替え、途中で操作しても、往復して同じ。長さは 2,000 文字に届かず、直前の記録が必ず入る', (seed) => {
    const random = randomNumbers(300 + seed);
    const pick = picker(random);
    const kinds = new Set<string>();
    let longest = 0;
    // 初めの 3 つは、組み替えない
    for (let i = 0; i < 18; i += 1) {
      const sample = IGNITED[i % IGNITED.length]!;
      const isGasoline = sample === 'knock-1';
      const toggle = isGasoline ? 'spark' : 'injection';
      const amount = isGasoline ? 'throttle' : 'amount';
      const changes = i < IGNITED.length ? {} : Object.fromEntries(rangesFor(sample).filter(() => random() < 0.3).map(([key, { min, max }]) => [key, pick(min, max)]));
      const { settings, engine } = built(sample, { ...changes, ...(i >= IGNITED.length && random() < 0.5 ? { [amount]: random(), advance: pick(-20, 60) } : {}) });
      const player = createPlayer(engine);
      for (let n = 0; n < 60 && player.halt === null; n += 1) {
        if (random() < 0.1) player.control([{ [amount]: random() }, { load: pick(0, 20) }, { advance: pick(-20, 60) }, { [toggle]: random() < 0.6 }][Math.floor(random() * 4)] as ControlChanges);
        else player.step();
        for (const { kind } of player.record.events) kinds.add(kind);
        const text = checkRecord(player, sample, settings, { figure: 'section', wave: 'temperature', tab: 'vibration', cylinder: 0 });
        expect(text.includes('&last=')).toBe(player.record.position > 0);
        for (const key of ['now', 'last']) if (text.includes(`&${key}=`)) expect(valueOf(text, key).split(',')).toHaveLength(countFor(sample));
        longest = Math.max(longest, text.length);
      }
    }
    for (const kind of ['knock', 'ignition', 'injection']) expect(kinds).toContain(kind);
    expect(longest).toBeGreaterThan(500);
    expect(longest).toBeLessThan(900);
  });

  it('どの数も、いちばん長い書き方だったとしても、2,000 文字に収まる（SHR-06）', () => {
    const LONGEST = '-1.2345678901234567e-100'; // `String()` の書く、いちばん長い形。指数は 3 桁まで
    expect(String(Number(LONGEST))).toBe(LONGEST);
    for (const sample of IGNITED) {
      const values = Array.from({ length: countFor(sample) }, () => LONGEST).join();
      const set = Object.keys(settingsOf(sample)).map((key) => `${key}:${LONGEST}`).join();
      const longest = `${start(sample)}&set=${set}&now=${values}&last=${values}&fig=section&wave=temperature&tab=vibration&cyl=1`;
      expect(longest.length, sample).toBeLessThan(MAX_LENGTH);
    }
  });
});

describe('自然着火のある、他人の作った URL の検査（SHR-02）', () => {
  const knock = textOf({ ...opened(start('knock-1')), player: moved('knock-1', {}, 24) })!;
  const idle = textOf({ ...opened(start('diesel-idle-1')), player: moved('diesel-idle-1', {}, 24) })!;
  const plain = textOf({ ...opened(start('idle-1')), player: moved('idle-1', {}, 24) })!;

  it('値の数が、燃料に合わなければ、読めない URL とする。直前の記録も同じ', () => {
    for (const [sample, own] of [['knock-1', knock], ['diesel-idle-1', idle], ['diesel-cold-1', idle], ['idle-1', plain]] as const) {
      for (const each of [knock, idle, plain]) {
        const [now, last] = [valueOf(each, 'now'), valueOf(each, 'last')];
        const fits = now.split(',').length === valueOf(own, 'now').split(',').length;
        expect([sample, problem(`${start(sample)}&now=${now}`) !== 'unreadable']).toEqual([sample, fits]);
        expect([sample, problem(`${start(sample)}&now=${valueOf(own, 'now')}&last=${last}`) !== 'unreadable']).toEqual([sample, fits]);
      }
    }
    for (const text of [knock, idle]) {
      expect(problem(text)).toBe('ok');
      const parts = valueOf(text, 'now').split(',');
      for (const list of [parts.slice(0, -1), [...parts, '1'], [...parts.slice(0, PROGRESS), ...parts.slice(PROGRESS + 1)], [...parts.slice(0, PROGRESS), '', ...parts.slice(PROGRESS)]]) {
        expect(problem(`${text.split('&now=')[0]}&now=${list.join()}`)).toBe('unreadable');
      }
    }
  });

  it('その実験に無い値と、ほかの燃料の操作を、読めない URL とする。ある値は、範囲も調べる', () => {
    const items = ['octane:90.5', 'wall:50', 'amount:0.5', 'injection:0', 'throttle:0.5', 'spark:0', 'layout:4'];
    const ownOf = (sample: SampleId): readonly string[] =>
      sample === 'knock-1' ? ['octane:90.5', 'throttle:0.5', 'spark:0'] : isDiesel(sampleEngine(sample)) ? ['wall:50', 'amount:0.5', 'injection:0'] : ['throttle:0.5', 'spark:0'];
    for (const sample of [...IGNITED, 'balancer-1'] as const) for (const item of items) {
      expect([sample, item, problem(`${start(sample)}&set=${item}`)]).toEqual([sample, item, ownOf(sample).includes(item) ? 'ok' : 'unreadable']);
    }
    for (const sample of PLAIN) for (const item of items.slice(0, 4)) expect([sample, item, problem(`${start(sample)}&set=${item}`)]).toEqual([sample, item, 'unreadable']);
    for (const [sample, item, expected] of [
      ['knock-1', 'octane:90', 'unreadable'], // 見本と同じ値
      ['knock-1', 'octane:79.9', 'out-of-range'],
      ['knock-1', 'octane:100.1', 'out-of-range'],
      ['knock-1', 'octane:', 'unreadable'],
      ['diesel-idle-1', 'wall:147', 'unreadable'],
      ['diesel-idle-1', 'wall:250.1', 'out-of-range'],
      ['diesel-idle-1', 'wall:-1', 'out-of-range'],
      ['diesel-idle-1', 'amount:1.1', 'out-of-range'],
      ['diesel-idle-1', 'injection:1', 'unreadable'],
      ['diesel-idle-1', 'injection:2', 'unreadable'],
      ['diesel-idle-1', 'injection:false', 'unreadable'],
    ] as const) expect([sample, item, problem(`${start(sample)}&set=${item}`)]).toEqual([sample, item, expected]);
  });

  it.each(['', '1.0', '+1', '-0', '1e3', 'NaN', 'Infinity'])('数の書き方 `%s` を、足した値のどこにあっても断る。まとめて書く値は、片方だけ空でも断る', (wrong) => {
    const burning = textAt('knock-1', {}, 360);
    const waiting = textAt('diesel-cold-1', {}, 360);
    expect([burning, waiting].map(problem)).toEqual(['ok', 'ok']);
    expect(problem(edited(burning, { [PROGRESS]: wrong }))).toBe('unreadable');
    if (wrong !== '') expect(problem(edited(burning, { [REFERENCE]: wrong }))).toBe('unreadable');
    for (const place of [PROGRESS, FROM, WAITED]) expect(problem(edited(waiting, { [place]: wrong })), String(place)).toBe('unreadable');
    for (const wrongToggle of ['2', 'true', '']) expect(problem(edited(waiting, { 17: wrongToggle }))).toBe('unreadable');
  });

  /** 設計書 7.3 の表の行ごとの、エンジンが作った状態と、1 か所だけ変えたもの。どれも、直前の記録の無い URL */
  type Row = readonly [name: string, text: () => string, changes: Readonly<Record<string, Readonly<Record<number, string>>>>];
  const flame = { [AGE]: '0.001', [DURATION]: '0.005' };
  const none = { [AGE]: '', [DURATION]: '' };
  const injected = { [FROM]: '350', [WAITED]: '0.001' };
  const calm = { [FROM]: '', [WAITED]: '' };
  const rows: readonly Row[] = [
    ['ガソリン、点火の前', () => textAt('knock-1', {}, 345), { '進みが 1': { [PROGRESS]: '1' }, '進みが負': { [PROGRESS]: '-1e-9' }, '混合気の温度がある': { [REFERENCE]: '400' }, '進みがあるのに、前の炎が残っている': flame }],
    ['ガソリン、炎が広がっている', () => textAt('knock-1', {}, 360), { '点火していない': { [FIRED]: '0' }, '燃えていない': none, '混合気の温度が無い': { [REFERENCE]: '' }, '混合気が熱すぎる': { [REFERENCE]: '9000' }, '混合気が冷たすぎる': { [REFERENCE]: '15' }, '進みが 1': { [PROGRESS]: '1' } }],
    ['ガソリン、一気に燃えている', () => textAt('knock-1', { advance: 17 }, 375), { '燃える時間が 0.1 ミリ秒でない': { [DURATION]: '0.000101' }, '点火していない': { [FIRED]: '0' }, '進みが 1 でない': { [PROGRESS]: '0.999' }, '混合気の温度がある': { [REFERENCE]: '400' } }],
    ['ガソリン、燃え終わった', () => textAt('knock-1', {}, 390), { '進みが 1 を超える': { [PROGRESS]: '1.000000000001' }, '混合気の温度がある': { [REFERENCE]: '400' } }],
    ['ガソリン、前の回の燃焼が残っている', () => edited(textAt('knock-1', {}, 195), { ...flame, [PROGRESS]: '0' }), { '進みがある': { [PROGRESS]: '0.1' }, '混合気の温度がある': { [REFERENCE]: '400' }, '点火したのに、混合気の温度が無い': { [FIRED]: '1' } }],
    ['ガソリン、ちょうど 180°', () => textAt('knock-1', {}, 180), { '点火してある': { [FIRED]: '1' }, '進みがある': { [PROGRESS]: '0.01' } }],
    ['軽油、まだ噴いていない', () => textAt('diesel-cold-1', { ratio: 18 }, 345), { '進みがある': { [PROGRESS]: '0.1' }, '噴いたことになっている': injected, '噴いていないのに、燃えている': { ...flame, [FIRED]: '1' } }],
    ['軽油、着火待ち', () => textAt('diesel-cold-1', { ratio: 18 }, 360), {
      '噴いていない': { [FIRED]: '0' }, '燃えている': flame, '進みが 1': { [PROGRESS]: '1' }, '燃料が 0': { [FUEL]: '0' },
      '噴いた角度が早すぎる': { [FROM]: '299.999' }, '噴いた角度が遅すぎる': { [FROM]: '380.001' }, '時間が負': { [WAITED]: '-1e-9' }, '時間が、状態の時刻より長い': { [TIME]: '0.0001' },
      '時間が 0 なのに、進みがある': { [FROM]: '360', [WAITED]: '0' }, '時間が 0 なのに、角度が違う': { [PROGRESS]: '0', [WAITED]: '0' }, '排気弁が開いた後': { [ANGLE]: '510' }, 'ちょうど 180°': { [ANGLE]: '180' },
    }],
    ['軽油、燃えている', () => textAt('diesel-cold-1', { ratio: 18 }, 375), { '進みが 1 でない': { [PROGRESS]: '0.999' }, '噴いていない': { [FIRED]: '0' }, '噴いた角度がまだある': injected }],
    ['軽油、燃え終わった', () => textAt('diesel-cold-1', { ratio: 18 }, 555), { '噴いた角度がまだある': injected, '噴いていない': { [FIRED]: '0' } }],
    ['軽油、付かなかった', () => textAt('diesel-cold-1', {}, 555), { '進みが負': { [PROGRESS]: '-0.1' }, '噴いた角度がまだある': injected, '燃えている': flame, '噴いていない': { [FIRED]: '0' } }],
    ['軽油、前の回の燃焼が残っている', () => edited(textAt('diesel-cold-1', { ratio: 18 }, 195), { ...flame, [PROGRESS]: '0' }), { '進みがある': { [PROGRESS]: '0.1' }, '噴いた角度がある': injected }],
    ['軽油、ちょうど 180°', () => textAt('diesel-idle-1', {}, 180), { '噴いてある': { [FIRED]: '1' }, '進みがある': { [PROGRESS]: '0.01' }, '噴いて待っている': { [FIRED]: '1', ...injected } }],
  ];
  it.each(rows)('%s: そのままなら開き、1 か所だけ変えると、ありえない状態として断る（2bA-06・2bR-04）', (_, make, changes) => {
    const text = make();
    expect(text).not.toContain('&last=');
    expect(problem(text)).toBe('ok');
    expect(textOf(opened(text))).toBe(text);
    for (const [name, change] of Object.entries(changes)) expect(problem(edited(text, change)), name).toBe('impossible');
    // 直前の記録に書いてあっても、同じ
    const [name, change] = Object.entries(changes)[0]!;
    expect(problem(`${text}&last=${valueOf(edited(text, change), 'now')}`), name).toBe('impossible');
  });

  it('着火待ちの燃料が 0 でないか、噴いた角度が無いと、待っているとは読まない', () => {
    // 同じ値でも、噴いた角度と時間を消せば「付かなかった」になる。180° を過ぎていれば、ありうる
    expect(problem(edited(textAt('diesel-cold-1', { ratio: 18 }, 360), calm))).toBe('ok');
  });

  it.each([1, 2, 3])('種 %d: でたらめに書き換えても、例外が出ない。読めたものは、書き直すと同じになり、動かしても解説が壊れない', (seed) => {
    const random = randomNumbers(500 + seed);
    const seen = new Map<string, number>();
    for (let i = 0; i < 1200; i += 1) {
      const full = [knock, idle][i % 2]!;
      const letters = `${full}0123456789.,:=&-+e%`;
      const at = Math.floor(random() * full.length);
      const text = full.slice(0, at) + (random() < 0.7 ? letters[Math.floor(random() * letters.length)]! : '') + full.slice(at + (random() < 0.7 ? 1 : 0));
      const result = decodeShare(text);
      const answer = result.ok ? 'ok' : result.problem;
      seen.set(answer, (seen.get(answer) ?? 0) + 1);
      if (!result.ok) continue;
      if (encodeShare(result.shared)?.split('&').sort().join() !== text.split('&').sort().join()) throw new Error(text);
      if (i % 5 !== 0) continue;
      const { player, settings } = openText(text) as Exclude<ReturnType<typeof openText>, string>;
      const recent = createRecent(player);
      const [teller, comparer] = [createTeller(player, recent), createComparer(player, settings)];
      for (let n = 0; n < 4; n += 1) {
        const said = `${Object.values(TEXTS).flatMap((words) => Object.values(tellStory(teller.story!, words)).flat()).join(' ')} ${JSON.stringify(comparer.outcome)}`;
        if (/NaN|undefined|Infinity/.test(said)) throw new Error(`${text}\n${said}`);
        player.step();
      }
    }
    for (const kind of ['ok', 'unreadable', 'impossible']) expect(seen.get(kind) ?? 0, kind).toBeGreaterThan(20);
  });
});

describe('自然着火の途中を開いた画面（SHR-03・SHR-04、2bA-04）', () => {
  it('始動・圧縮比 18 の 375° の URL を開くと、解説と「前と後」に、付くまでの角度と時間が出る。1 件戻れる', () => {
    const player = moved('diesel-cold-1', { ratio: 18 }, 13);
    expect(player.record.state.angle).toBe(375);
    const { settings } = built('diesel-cold-1', { ratio: 18 });
    const text = checkRecord(player, 'diesel-cold-1', settings);
    const { player: other, notice } = opened(text);
    expect([notice, other.latest]).toEqual([null, 1]);
    const story = Object.values(tellStory(createTeller(other, createRecent(other)).story!, TEXTS.ja)).flat().join(' ');
    expect(story).toContain('12.9°');
    expect(story).toContain('3.42 ms');
    const { delay } = createComparer(other, settings).outcome;
    expect(delay).toEqual(createComparer(player, settings).outcome.delay);
    expect([delay!.kind, (delay as { angle: number }).angle.toFixed(1)]).toEqual(['lit', '362.9']);
    other.stepBack();
    expect([other.record.position, other.record.state.angle, other.record.state.chambers[0].autoignition!.injected!.angle]).toEqual([0, 360, 350]);
    expect(bits(other.record.state)).toBe(bits(player.recordAt(12).state));
    // 戻って進めても、ビットまで同じ
    other.step();
    expect(bits(other.record.state)).toBe(bits(player.record.state));
  });

  it('燃え始めの濃さがちょうど 1% の URL を開いて進めても、「燃焼中」が途中で消えない（2bS-01）', () => {
    // Codex の再レビューの例。345° から始まり、346° で点火する
    const { engine, record } = opened('v=1&e=knock-1&now=0,345,173.01513825379456,0.034200318632969406,3169.2396354609155,0.0002109278215131711,140.59681230722086,1.3434893090010898e-7,0,,,0.018215689887931798,,1,16,14,1').player;
    const { points, next } = trace(engine, record.state)!;
    const lit = [...points, ...trace(engine, next)!.points].filter(({ state }) => state.chambers[0].burn !== null).map(({ state }) => inspect(engine, state));
    expect([lit.length > 10, new Set(lit.map(({ burning }) => burning))]).toEqual([true, new Set([true])]);
    expect(lit.at(-1)!.autoignition!.progress).toBeGreaterThan(0.1); // 直す前は、止まって 0.08 だった
  });

  it('直前の記録の、待っている間の値が違えば、いまの状態だけを開いて知らせる（AD-22）', () => {
    const text = checkRecord(moved('diesel-cold-1', {}, 13), 'diesel-cold-1'); // 圧縮比 10。360° でも 375° でも、火を待っている
    const last = valueOf(text, 'last');
    for (const [name, list] of Object.entries({
      噴いた角度: swapped(last, FROM, '349'), 時間: swapped(last, WAITED, '0.0001'), 進み: swapped(last, PROGRESS, '0.01'), 待っていない: swapped(swapped(last, FROM, ''), WAITED, ''),
    })) {
      const { player, notice } = opened(text.replace(`last=${last}`, `last=${list}`));
      expect([name, notice, player.latest]).toEqual([name, { kind: 'dropped' }, 0]);
    }
  });

  it('見え方のすべての組が、往復して同じ（SHR-03）', () => {
    for (const sample of IGNITED) {
      const { settings, engine, opening } = read(start(sample));
      for (const figure of ['section', 'wave', 'pv'] as const) for (const wave of WAVES) for (const tab of TABS) {
        const look = { figure, wave, tab, cylinder: 0 };
        expect(read(written({ sample, settings, engine, opening, look })).look).toEqual(look);
      }
    }
  });
});
