import { describe, expect, it } from 'vitest';
import { type Controls, createSession, initialState, type State, withControls } from '../src/engine';
import { type SampleId } from '../src/samples';
import { decodeShare, encodeShare, MAX_LENGTH, type Shared } from '../src/share';
import { build, type Build, BUILD_RANGES, differing, sampleEngine, SETTING_KEYS, type Settings, settingsOf, STANDARD } from '../src/share/experiment';
import { figuresFor, FIRST_LOOK, TABS, WAVES } from '../src/share/look';
import { TEXTS, tellStory } from '../src/text';
import { createComparer } from '../src/ui/model/compare';
import { openStart, openText, type Opened, textOf } from '../src/ui/model/opened';
import { createPlayer, type Player } from '../src/ui/model/player';
import { createRecent } from '../src/ui/model/recent';
import { createTeller } from '../src/ui/model/teller';
import { move, picker, randomNumbers, SINGLES, withState } from './helpers';

const start = (sample: SampleId): string => `v=1&e=${sample}`;
const built = (sample: SampleId, changes: Partial<Settings> = {}): Build => build(sample, { ...settingsOf(sample), ...changes });
const written = (shared: Partial<Shared> & Pick<Shared, 'engine' | 'opening'>): string => {
  const text = encodeShare({ sample: 'idle-1', settings: STANDARD, look: FIRST_LOOK, ...shared });
  if (text === null) throw new Error('URL にできない');
  return text;
};
const read = (text: string): Shared => {
  const result = decodeShare(text);
  if (!result.ok) throw new Error(`${result.problem}: ${text}`);
  return result.shared;
};
const problem = (text: string): string => {
  const result = decodeShare(text);
  return result.ok ? 'ok' : result.problem;
};
const opened = (text: string): Opened => {
  const result = openText(text);
  if (typeof result === 'string') throw new Error(`${result}: ${text}`);
  return result;
};
/** `,` でつないだ値の、`index` 番目を書き換える。 */
const swapped = (list: string, index: number, value: string): string => list.split(',').map((each, i) => (i === index ? value : each)).join();
/** 状態の数を、ビットまで比べられる文字にする。`JSON` では、-0 と 0 が同じになる */
const bits = (state: State): string => JSON.stringify(state, (_, value: unknown) => (Object.is(value, -0) ? '-0' : value));

/** 記録 `position` の URL を開き、同じ記録になるかを見る。 */
function checkRecord(player: Player, sample: SampleId, settings: Settings = settingsOf(sample)): void {
  const text = textOf({ sample, settings, player, look: FIRST_LOOK });
  if (text === null) throw new Error('URL にできない');
  const { record, oldest } = player;
  const { player: other, settings: read, notice, look } = opened(text);
  const before = record.position > oldest ? player.recordAt(record.position - 1) : null;
  const same =
    notice === null &&
    bits(other.record.state) === bits(record.state) &&
    JSON.stringify([other.record.events, other.latest, other.engine.definition, look]) === JSON.stringify([record.events, before === null ? 0 : 1, player.engine.definition, FIRST_LOOK]) &&
    differing(read, settings).length === 0 &&
    (before === null || (other.record.cause.type === record.cause.type && bits(other.recordAt(0).state) === bits(before.state))) &&
    textOf({ sample, settings: read, player: other, look }) === text; // 読んだ URL を書き直すと、一字ずつ同じ
  if (!same) throw new Error(`違う: ${text}`);
}

describe('共有 URL の往復（SHR-01・SHR-04）', () => {
  it.each(SINGLES)('%s のすべての記録が、直前の記録とできごとも含めて、ビットまで同じに戻る', (id) => {
    const player = createPlayer(sampleEngine(id));
    checkRecord(player, id);
    let count = 0;
    for (; count < 260; count += 1) {
      player.step();
      if (player.halt !== null) break;
      checkRecord(player, id);
    }
    expect(count).toBeGreaterThan(id === 'light-flywheel-1' ? 25 : 250);
  });

  it.each([1, 2, 3])('種 %d: でたらめに組み替え、途中で操作しても、往復して同じ', (seed) => {
    const random = randomNumbers(900 + seed);
    const pick = picker(random);
    let records = 0;
    for (let i = 0; i < 12; i += 1) {
      const sample = SINGLES[Math.floor(random() * SINGLES.length)]!;
      const changes = Object.fromEntries(Object.entries(BUILD_RANGES).filter(() => random() < 0.5).map(([key, { min, max }]) => [key, pick(min, max)]));
      const { settings, engine } = built(sample, { ...changes, ...(random() < 0.5 ? { from: random() < 0.5 ? 'kick' : 'running', throttle: random(), advance: pick(-20, 60), spark: random() < 0.8 } : {}) });
      const player = createPlayer(engine);
      for (let n = 0; n < 40; n += 1) {
        if (random() < 0.15) player.control([{ throttle: random() }, { load: pick(0, 20) }, { advance: pick(-20, 60) }, { spark: random() < 0.5 }][Math.floor(random() * 4)] as Partial<Controls>);
        else player.step();
        checkRecord(player, sample, settings);
        records += 1;
      }
    }
    expect(records).toBe(480);
  });

  it('同じ値からは、いつも同じ文字ができる。省けるものは書かない', () => {
    const idle = sampleEngine('idle-1');
    const opening = { state: initialState(idle) };
    expect(written({ engine: idle, opening })).toBe('v=1&e=idle-1');
    const changes: Settings = { layout: '1', inertia: 0.02, ratio: 9.5, mass: 0.5, weight: 0.25, shaft: 0.75, from: 'kick', rpm: 1500, throttle: 1, load: 1e-7, advance: -5, spark: false };
    const { settings, engine } = built('idle-1', changes);
    const set = 'set=inertia:0.02,ratio:9.5,mass:0.5,weight:0.25,shaft:0.75,from:kick,rpm:1500,throttle:1,load:1e-7,advance:-5,spark:0';
    expect(written({ settings, engine, opening: { state: initialState(engine) }, look: { figure: 'pv', wave: 'speed', tab: 'compare', cylinder: 0 } })).toBe(`v=1&e=idle-1&${set}&fig=pv&wave=speed&tab=compare`);
    expect(read(`v=1&e=idle-1&${set}`).settings).toEqual(changes);
    // 見本と違うものだけを書く
    const kick = built('kick-start-1', { from: 'running' });
    expect(written({ ...kick, opening: { state: initialState(kick.engine) } })).toBe('v=1&e=kick-start-1&set=from:running');
  });

  it('状態は、決まった順の 15 個。燃えていなければ、2 つは空', () => {
    const idle = sampleEngine('idle-1');
    const { chambers: [content] } = initialState(idle);
    const state = (burn: State['chambers'][0]['burn']): State => withState(initialState(idle), { cycle: 12, angle: 345, omega: 0, time: 34.5, cycleEnergy: 56.7, controls: { throttle: 0.25, load: 3, advance: -4, spark: false } }, { fuel: 1e-7, fired: true, burn });
    const [mass, energy] = [content.mass, content.energy];
    expect(written({ engine: idle, opening: { state: state({ age: 0.0009, duration: 0.008 }), before: state(null) } })).toBe(
      `v=1&e=idle-1&now=12,345,0,34.5,56.7,${mass},${energy},1e-7,1,0.0009,0.008,0.25,3,-4,0&last=12,345,0,34.5,56.7,${mass},${energy},1e-7,1,,,0.25,3,-4,0`,
    );
  });

  it('操作を変えて元に戻した記録も開ける。値は初めの状態と同じでも、`now` を書く', () => {
    const player = createPlayer(sampleEngine('idle-1'));
    player.control({ load: 3 });
    player.control({ load: 0 });
    expect(player.record.state).toEqual(initialState(player.engine));
    const text = textOf({ sample: 'idle-1', settings: STANDARD, player: player, look: FIRST_LOOK })!;
    expect(text).toMatch(/^v=1&e=idle-1&now=[^&]+&last=[^&]+$/);
    const { player: other, notice } = opened(text);
    expect([notice, other.latest, other.record.cause]).toEqual([null, 1, { type: 'control', changes: { load: 0 } }]);
    checkRecord(player, 'idle-1');
  });

  it('URL を開いて 1 つ戻ったところの URL には、直前の記録が無い。知らせを出さずに開き、戻れない（SHR-04、1T-04）', () => {
    const player = createPlayer(sampleEngine('idle-1'));
    player.step();
    player.step();
    const { player: other } = opened(textOf({ sample: 'idle-1', settings: STANDARD, player: player, look: FIRST_LOOK })!);
    other.stepBack();
    expect([other.record.state.angle, other.record.position, other.oldest]).toEqual([15, 0, 0]);
    const text = textOf({ sample: 'idle-1', settings: STANDARD, player: other, look: FIRST_LOOK })!;
    expect(text).toMatch(/^v=1&e=idle-1&now=[^&]+$/);
    const { player: again, notice } = opened(text);
    const before = again.record;
    again.stepBack();
    expect([notice, before.state, again.record === before]).toEqual([null, other.record.state, true]);
  });

  it('残っている、いちばん古い記録の URL には、直前の記録が無い', () => {
    const player = createPlayer(sampleEngine('idle-1'), { limit: 5 });
    for (let i = 0; i < 20; i += 1) player.step();
    player.seek(player.oldest);
    expect(player.oldest).toBe(16);
    expect(textOf({ sample: 'idle-1', settings: STANDARD, player: player, look: FIRST_LOOK })).toMatch(/^v=1&e=idle-1&now=[^&]+$/);
    checkRecord(player, 'idle-1');
  });

  it('見え方のすべての組が、往復して同じ（SHR-03）', () => {
    const { settings, engine, opening } = read(start('early-spark-1'));
    for (const figure of figuresFor(1)) for (const wave of WAVES) for (const tab of TABS) {
      const look = { figure, wave, tab, cylinder: 0 };
      const text = written({ sample: 'early-spark-1', settings, engine, opening, look });
      expect(read(text).look).toEqual(look);
      expect(text.split('&')).toHaveLength(2 + Number(figure !== 'section') + Number(wave !== 'torque') + Number(tab !== 'values'));
    }
  });

  it('時刻かサイクルが上限を超えた状態は、URL にしない（1C-07）', () => {
    const idle = sampleEngine('idle-1');
    const at = withState(initialState(idle), { time: 1e6 });
    expect(encodeShare({ sample: 'idle-1', settings: STANDARD, engine: idle, opening: { state: at }, look: FIRST_LOOK })).not.toBeNull();
    expect(encodeShare({ sample: 'idle-1', settings: STANDARD, engine: idle, opening: { state: move(idle, at).next, before: at }, look: FIRST_LOOK })).toBeNull();
    const far = withState(initialState(idle), { cycle: -1e9 - 1 });
    expect(encodeShare({ sample: 'idle-1', settings: STANDARD, engine: idle, opening: { state: withState(far, { cycle: -1e9 }), before: far }, look: FIRST_LOOK })).toBeNull();
  });

  it('書ける、いちばん長い URL でも、読める長さに収まる', () => {
    // 桁の多い数だけで作る。負の指数の付く数が、いちばん長い
    const long = 1.2345678901234568e-7;
    const { settings, engine } = built('early-spark-1', { inertia: 0.012345678901234568, ratio: 12.345678901234567, mass: 0.12345678901234568, weight: long, shaft: long, from: 'running', rpm: 1234.5678901234567, throttle: long, load: long, advance: -long, spark: false });
    const [content] = initialState(engine).chambers;
    const state = withState(initialState(engine), { cycle: -123456789, angle: 123.45678901234568, omega: 0, time: 123456.78901234567, cycleEnergy: long }, { mass: content.mass * 1.0000000001, energy: content.energy * 1.0000000001, fuel: long, burn: { age: long, duration: 0.012345678901234567 } });
    const text = written({ sample: 'early-spark-1', settings, engine, opening: { state: withControls(state, { throttle: 2 * long }), before: state }, look: { figure: 'section', wave: 'temperature', tab: 'vibration', cylinder: 0 } });
    expect(text.length).toBeGreaterThan(700);
    expect(text.length * 1.5).toBeLessThan(MAX_LENGTH);
    expect(problem(text)).toBe('ok');
  });
});

describe('他人の作った URL の検査（SHR-02）', () => {
  const player = createPlayer(sampleEngine('light-flywheel-1'));
  for (let i = 0; i < 5; i += 1) player.step();
  const FULL = textOf({ sample: 'light-flywheel-1', settings: settingsOf('light-flywheel-1'), player, look: { figure: 'wave', wave: 'pressure', tab: 'vibration', cylinder: 0 } })!;
  const [NOW, LAST] = [/now=([^&]+)/.exec(FULL)![1]!, /last=([^&]+)/.exec(FULL)![1]!];
  const HEAD = start('light-flywheel-1');
  /** いまの状態の、`index` 番目を書き換えたもの */
  const now = (index: number, value: string): string => `${HEAD}&now=${swapped(NOW, index, value)}`;
  const idle = (rest: string): string => `v=1&e=idle-1&${rest}`;

  it('鍵の順と `set` の順は、問わない', () => {
    const text = `${idle('set=inertia:0.02,ratio:9.5')}&now=${NOW}&last=${LAST}&fig=wave`;
    const expected = JSON.stringify(read(text));
    expect(JSON.stringify(read(text.split('&').reverse().join('&')))).toBe(expected);
    expect(JSON.stringify(read(text.replace('inertia:0.02,ratio:9.5', 'ratio:9.5,inertia:0.02')))).toBe(expected);
  });

  it.each<[string, string, string]>([
    ['何も無い', '', 'unreadable'],
    ['ほかのページの目印', 'top', 'unreadable'],
    ['長すぎる', `v=2&x=${'1'.repeat(MAX_LENGTH - 5)}`, 'unreadable'],
    ['読める、いちばん長いもの', `v=2&x=${'1'.repeat(MAX_LENGTH - 6)}`, 'newer'],
    ['版が無い', 'e=idle-1', 'unreadable'],
    ['版が空', 'v=&e=idle-1', 'unreadable'],
    ['版が 0', 'v=0&e=idle-1', 'unreadable'],
    ['版の書き方が違う', 'v=01&e=idle-1', 'unreadable'],
    ['新しい版。知らない鍵があってもよい', 'v=2&engine=v8', 'newer'],
    ['版が重なる', 'v=1&v=1&e=idle-1', 'unreadable'],
    ['新しい版でも、鍵が重なれば読まない', 'v=2&v=1&e=idle-1', 'unreadable'],
    ['知らない鍵', idle('x=1'), 'unreadable'],
    ['知らない鍵。名前がオブジェクトの持ち物', idle('constructor=1'), 'unreadable'],
    ['`=` が無い', idle('fig'), 'unreadable'],
    ['新しい版なら、書き方が違ってもよい', 'v=2&fig', 'newer'],
    ['鍵が空', idle('=wave'), 'unreadable'],
    ['終わりに `&`', 'v=1&e=idle-1&', 'unreadable'],
    ['`%` の付いた文字', 'v=1&e=idle%2D1', 'unknown-sample'],
    ['`%` の付いた `set`', idle('set=inertia%3A0.02'), 'unreadable'],
    ['見本が無い', 'v=1', 'unreadable'],
    ['知らない見本', 'v=1&e=idle-9', 'unknown-sample'],
    ['見本の ID が、オブジェクトの持ち物', 'v=1&e=toString', 'unknown-sample'],
    ['`set` が空', idle('set='), 'unreadable'],
    ['`set` の名前が違う', idle('set=bore:60'), 'unreadable'],
    ['`set` の名前が、オブジェクトの持ち物', idle('set=toString:1'), 'unreadable'],
    ['`set` の名前が重なる', idle('set=ratio:9.5,ratio:9.6'), 'unreadable'],
    ['`set` に値が無い', idle('set=ratio'), 'unreadable'],
    ['`set` の値が多い', idle('set=ratio:9.5:1'), 'unreadable'],
    ['`set` の終わりに `,`', idle('set=ratio:9.5,'), 'unreadable'],
    ['見本と同じ値', idle('set=inertia:0.05'), 'unreadable'],
    ['見本と同じ始め方', idle('set=from:running'), 'unreadable'],
    ['始め方が違う', idle('set=from:push'), 'unreadable'],
    ['点火が、0 でも 1 でもない', idle('set=spark:false'), 'unreadable'],
    ['見本と同じ点火', idle('set=spark:1'), 'unreadable'],
    ['組み替えの値が範囲の外', idle('set=inertia:0'), 'out-of-range'],
    ['操作の初めの値が範囲の外', idle('set=throttle:1.5'), 'out-of-range'],
    ['質量の合計が、エンジンでは動かせるが、組み替えの範囲の外（6.3）', idle('set=mass:0.005'), 'out-of-range'],
    ['`last` だけがある', `${HEAD}&last=${LAST}`, 'unreadable'],
    ['直前の記録がありえない', `${HEAD}&now=${NOW}&last=${swapped(LAST, 5, '1e+300')}`, 'impossible'],
    ['直前の記録が読めない', `${HEAD}&now=${NOW}&last=${swapped(LAST, 0, '')}`, 'unreadable'],
    ['初めの見え方の図', idle('fig=section'), 'unreadable'],
    ['初めの見え方の波形', idle('wave=torque'), 'unreadable'],
    ['初めの見え方の欄', idle('tab=values'), 'unreadable'],
    ['知らない図', idle('fig=map'), 'unreadable'],
    ['見え方が空', idle('tab='), 'unreadable'],
    ['状態の数が足りない', now(14, '').slice(0, -1), 'unreadable'],
    ['状態の数が多い', `${now(14, '1')},1`, 'unreadable'],
    ['角度が目盛りの外（1A-03）', now(1, '74.9999995'), 'impossible'],
    ['サイクルが大きすぎる（1A-01）', now(0, '9007199254740992'), 'impossible'],
    ['時刻が大きすぎる（1A-01）', now(3, '1000000000000000'), 'impossible'],
    ['`cycleEnergy` が小さすぎる（1A-02）', now(4, '5e-324'), 'impossible'],
    ['質量が大きすぎる（1A-02）', now(5, '1e+308'), 'impossible'],
    ['中身が、すべて燃料（1E-01）', idle('now=0,360,100,1,270,0.001,720,0.001,1,0,0.0001,0.124,0,10,1'), 'impossible'],
    ['絞りが範囲の外', now(11, '2'), 'impossible'],
    ['点火を済ませたかが、0 でも 1 でもない', now(8, 'true'), 'unreadable'],
    ['点火の入り切りが、0 でも 1 でもない', now(14, '2'), 'unreadable'],
    ['燃焼の経過だけがある', now(9, '0'), 'unreadable'],
    ['燃える時間だけがある', now(10, '0.01'), 'unreadable'],
  ])('断る: %s', (_, text, expected) => {
    expect(problem(FULL)).toBe('ok');
    expect(problem(text)).toBe(expected);
  });

  it('`now` を省けるのに書いてあれば、断る（1R-07）', () => {
    const player = createPlayer(sampleEngine('idle-1'));
    player.control({ load: 3 });
    player.control({ load: 0 });
    const text = textOf({ sample: 'idle-1', settings: STANDARD, player: player, look: FIRST_LOOK })!;
    expect(problem(text)).toBe('ok');
    expect(problem(text.replace(/&last=.*/, ''))).toBe('unreadable');
  });

  it.each(['', ' 1', '1.0', '+1', '-0', '01', '1e3', '0x10', '1_0', '１', 'NaN', 'Infinity', '-Infinity', '.5', '5.', 'null', '0.1000000000000000055'])('数の書き方 `%s` を、どこにあっても断る', (wrong) => {
    for (const index of [0, 1, 2, 3, 4, 5, 6, 7, 11, 12, 13]) expect(problem(now(index, wrong)), String(index)).toBe('unreadable');
    const burning = swapped(swapped(NOW, 9, '0'), 10, '0.01');
    expect(problem(`${HEAD}&now=${burning}`)).toBe('ok');
    if (wrong !== '') for (const index of [9, 10]) expect(problem(`${HEAD}&now=${swapped(burning, index, wrong)}`), String(index)).toBe('unreadable');
    for (const key of SETTING_KEYS) expect(problem(idle(`set=${key}:${wrong}`)), key).toBe('unreadable');
  });

  it('だめなところが 2 つあれば、順の早いほうを答える', () => {
    expect(problem('v=2&v=2')).toBe('unreadable');
    expect(problem('v=1&e=none&set=inertia:0')).toBe('unknown-sample');
    expect(problem(`${idle('set=inertia:0')}&now=1`)).toBe('out-of-range');
    expect(problem(`${now(5, '1e+308')}&last=1`)).toBe('unreadable');
    expect(problem(`${now(5, '1e+308')}&fig=map`)).toBe('impossible');
  });

  it('途中で切れた URL は、鍵の切れ目のほかは、すべて断る。例外は出さない', () => {
    const cuts = Array.from({ length: FULL.length }, (_, end) => FULL.slice(0, end)).filter((text) => problem(text) === 'ok');
    const isWhole = (text: string): boolean => FULL[text.length] === '&';
    // 状態の終わりの `spark` は 1 文字、鍵と鍵の間で切れば読める。ほかに読めるものは無い
    expect(cuts.every(isWhole)).toBe(true);
    expect(cuts.map((text) => text.split('&').length)).toEqual([2, 3, 4, 5, 6]);
  });

  it.each([1, 2, 3])('種 %d: でたらめに書き換えても、例外が出ない。読めたものは、書き直すと同じになる', (seed) => {
    const random = randomNumbers(40 + seed);
    const letters = `${FULL}0123456789.,:=&-+e%`;
    const seen = new Map<string, number>();
    for (let i = 0; i < 1500; i += 1) {
      const at = Math.floor(random() * FULL.length);
      const letter = letters[Math.floor(random() * letters.length)]!;
      const text = FULL.slice(0, at) + (random() < 0.7 ? letter : '') + FULL.slice(at + (random() < 0.7 ? 1 : 0));
      const result = decodeShare(text);
      const answer = result.ok ? 'ok' : result.problem;
      seen.set(answer, (seen.get(answer) ?? 0) + 1);
      if (result.ok && encodeShare(result.shared)?.split('&').sort().join() !== text.split('&').sort().join()) throw new Error(text);
    }
    for (const kind of ['ok', 'unreadable', 'impossible', 'newer', 'unknown-sample']) expect(seen.get(kind) ?? 0, kind).toBeGreaterThan(0);
  });
});

describe('開いた画面（SHR-03・SHR-04、STP-10）', () => {
  it('短い URL は、その実験の初めを開く', () => {
    for (const id of SINGLES) {
      const { sample, player, look, notice } = opened(start(id));
      expect([sample, player.record, player.latest, player.motion, look, notice]).toEqual([id, createSession(sampleEngine(id)).current, 0, 'still', FIRST_LOOK, null]);
    }
    expect([openStart().sample, openStart().player.record, openStart().look, openStart().notice]).toEqual(['idle-1', createSession(sampleEngine('idle-1')).current, FIRST_LOOK, null]);
  });

  it('直前の記録がつながらなければ、いまの状態だけで開いて、そう知らせる', () => {
    const player = createPlayer(sampleEngine('idle-1'));
    for (let i = 0; i < 6; i += 1) player.step();
    const text = textOf({ sample: 'idle-1', settings: STANDARD, player: player, look: FIRST_LOOK })!;
    const { player: other, notice } = opened(text.replace(/(&last=0),75,/, '$1,60,'));
    expect([notice, other.latest, other.record.cause, other.droppedBefore]).toEqual([{ kind: 'dropped' }, 0, { type: 'opened' }, true]);
    expect(bits(other.record.state)).toBe(bits(player.record.state));
    // 開いた記録から URL を作ると、直前の記録は入らない
    expect(textOf({ sample: 'idle-1', settings: STANDARD, player: other, look: FIRST_LOOK })).toBe(text.replace(/&last=.*/, ''));
  });

  it.each([1, 2])('種 %d: 検査を通る、でたらめな状態を開いて動かしても、解説と「前と後」が壊れない', (seed) => {
    const random = randomNumbers(70 + seed);
    const pick = picker(random);
    let tried = 0;
    for (let i = 0; i < 150; i += 1) {
      const sample = SINGLES[Math.floor(random() * SINGLES.length)]!;
      const { settings, engine } = built(sample, { inertia: pick(0.001, 10), ratio: pick(4, 25) });
      const isStill = random() < 0.4;
      const angle = isStill ? random() * 719.99 : 15 * Math.floor(random() * 48);
      const temperature = pick(50, 20_000);
      const mass = (pick(1, 1e9) * engine.chambers[0].shapeAt(angle).volume) / (engine.gas.constant * temperature);
      const duration = pick(1e-4, 0.1);
      const state = withState(initialState(engine), {
        cycle: Math.round(pick(-1e9, 1e9)), angle, omega: isStill ? 0 : (random() < 0.5 ? -1 : 1) * pick(1e-9, 2000), time: pick(1e-9, 1e6), cycleEnergy: pick(1e-12, 1e6),
        controls: { throttle: random(), load: pick(0.1, 1000), advance: pick(-20, 60), spark: random() < 0.9 },
      }, { mass, energy: mass * engine.gas.heatAtVolume * temperature, fuel: mass * engine.fuel.share * random(), fired: random() < 0.5, burn: random() < 0.5 ? null : { age: duration * random() * 0.999, duration } });
      const text = encodeShare({ sample, settings, engine, opening: { state }, look: FIRST_LOOK });
      if (text === null) continue;
      tried += 1;
      const { player } = opened(text);
      const recent = createRecent(player);
      const [teller, comparer] = [createTeller(player, recent), createComparer(player, settings)];
      for (let n = 0; n < 6; n += 1) {
        const texts = Object.values(TEXTS).map((words) => Object.values(tellStory(teller.story!, words)).flat().join(' '));
        const { average, highestPressure, strongestShake, zero } = comparer.outcome;
        const said = `${texts.join(' ')} ${[average.degrees, average.rpm, highestPressure, strongestShake, zero?.angle].join(' ')}`;
        if (/NaN|undefined|Infinity/.test(said)) throw new Error(`${text}\n${said}`);
        player.step();
      }
    }
    expect(tried).toBeGreaterThan(60);
  });
});
