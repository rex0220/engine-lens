import { describe, expect, it } from 'vitest';
import { type Engine, finish, initialState, restoreState, type State } from '../src/engine';
import { MODELS } from '../src/samples';
import { decodeShare, encodeShare, MAX_LENGTH, readShare, writeShare } from '../src/share';
import { build, type Origin, settingsFrom, settingsOf } from '../src/share/experiment';
import { FIRST_LOOK, figuresFor, type Look } from '../src/share/look';
import { writeOwn } from '../src/share/own';
import { openSteps, openText, writtenOf } from '../src/ui/model/opened';
import { createPlayer, type Player } from '../src/ui/model/player';
import { extreme, full, KINDS, put, randomDefinition } from './definitions';
import { engineOf, type Json, picker, randomNumbers, SAMPLE_IDS, withState } from './helpers';
import { bits, opened, problem, read, start, swapped, valueOf } from './shared';

// 自分のエンジンの共有 URL（SHR-07・SHR-01・02・04・06、docs/architecture.md 11.7・11.9）。`own` の中の書き方は own.test.ts で確かめる。

const IDLE: Origin = { sample: 'idle-1', settings: settingsOf('idle-1') };
const settle = (player: Player): Player => {
  player.setAnimated(false);
  return player;
};
const textOf = (player: Player, origin: Origin = IDLE, look: Look = FIRST_LOOK): string => {
  const written = writtenOf({ ...origin, origin, player, look });
  if (!written.ok) throw new Error(written.why);
  return written.text;
};
/** いまの記録の URL を開き、同じ記録・エンジン・写した元になるかを見る。URL を返す */
function checkOwn(player: Player, origin: Origin = IDLE, look: Look = FIRST_LOOK): string {
  const written = writtenOf({ ...origin, origin, player, look });
  if (!written.ok) throw new Error(written.why);
  const { text, isShort } = written;
  const { record, oldest, engine } = player;
  const before = !isShort && record.position > oldest ? player.recordAt(record.position - 1) : null;
  const other = opened(text);
  expect(other.notice).toBeNull();
  expect(bits(other.player.record.state)).toBe(bits(record.state));
  expect(JSON.stringify(other.player.engine.definition)).toBe(JSON.stringify(engine.definition));
  expect([other.player.latest, other.origin, other.look, other.settings]).toEqual([before === null ? 0 : 1, origin, look, settingsFrom(engine.definition)]);
  if (before !== null) expect(bits(other.player.recordAt(0).state)).toBe(bits(before.state));
  if (!isShort) expect(textOf(other.player, other.origin!, other.look)).toBe(text);
  return text;
}
/** `own` のある URL の、初めの所 */
const ownStart = (json: Json, more = ''): string => `v=1&e=idle-1${more}&own=${writeOwn(engineOf(json).definition)}`;

describe('往復（SHR-07・SHR-01・04）', () => {
  it.each(KINDS)('でたらめな定義 %s を動かして、途中で操作しても、ビットまで同じに戻る', (kind) => {
    const random = randomNumbers(1200 + KINDS.indexOf(kind));
    const pick = picker(random);
    let records = 0;
    for (let i = 0; i < 6; i += 1) {
      const sample = SAMPLE_IDS[Math.floor(random() * SAMPLE_IDS.length)]!;
      const origin: Origin = { sample, settings: { ...settingsOf(sample), inertia: Number(pick(0.02, 1).toFixed(3)) } };
      const player = settle(createPlayer(engineOf(randomDefinition(kind, random))));
      const look: Look = { ...FIRST_LOOK, cylinder: player.engine.chambers.length - 1, figure: figuresFor(player.engine.chambers.length).at(-1)! };
      checkOwn(player, origin, look);
      for (let n = 0; n < 12; n += 1) {
        if (random() < 0.2) player.control({ load: pick(0, 20) });
        else player.step();
        if (player.halt !== null) break;
        checkOwn(player, origin, look);
        records += 1;
      }
    }
    expect(records).toBeGreaterThan(15);
  });

  it('項目の並び。`own` は `set` の次。写した元と違わなくても書く', () => {
    const player = createPlayer(engineOf(full('idle-1')));
    const own = writeOwn(player.engine.definition);
    expect(textOf(player)).toBe(`v=1&e=idle-1&own=${own}`);
    const origin: Origin = { sample: 'six-1', settings: { ...settingsOf('six-1'), inertia: 0.3, spark: false } };
    expect(textOf(player, origin, { ...FIRST_LOOK, tab: 'compare' })).toBe(`v=1&e=six-1&set=inertia:0.3,spark:0&own=${own}&tab=compare`);
    // JSON の項目の順を替えても、同じ URL
    const { start: from, ...rest } = full('idle-1');
    expect(textOf(createPlayer(engineOf({ start: from, ...rest })))).toBe(`v=1&e=idle-1&own=${own}`);
  });

  it('`own` の無い URL は、書き方も読み方も、いままでと同じ（SHR-05）', () => {
    const { sample, settings, engine } = build('kick-start-1');
    const shared = { sample, settings, engine, opening: { state: initialState(engine) }, look: FIRST_LOOK };
    expect([encodeShare(shared), encodeShare({ ...shared, isOwn: false })]).toEqual(['v=1&e=kick-start-1', 'v=1&e=kick-start-1']);
    expect(read('v=1&e=kick-start-1')).not.toHaveProperty('isOwn');
    expect(opened('v=1&e=kick-start-1').origin).toBeNull();
  });
});

describe('断るもの（SHR-02）', () => {
  const text = ownStart(full('idle-1'));

  it('`own` の読めないもの、場所の違い、重なり、写した元の誤り', () => {
    expect(problem(text)).toBe('ok');
    const own = valueOf(text, 'own');
    for (const [broken, why] of [
      ['v=1&e=idle-1&own=', 'unreadable'],
      ['v=1&e=idle-1&own=1', 'unreadable'],
      [`v=1&e=idle-1&own=${own}&own=${own}`, 'unreadable'],
      [`v=1&own=${own}`, 'unreadable'],
      [`v=2&e=idle-1&own=${own}`, 'newer'],
      [`v=1&e=idle-9&own=${own}`, 'unknown-sample'],
      [`v=1&e=idle-1&own=${own.replace('bore:70', 'bore:%37%30')}`, 'unreadable'],
      [`v=1&e=idle-1&set=inertia:0.3,own:1&own=${own}`, 'unreadable'],
    ] as const) expect([broken, problem(broken)]).toEqual([broken, why]);
  });

  it('検査を通らない値と、写した元の範囲の外は、`unfit`。`own` が無ければ、いままでどおり `out-of-range`', () => {
    expect(problem(text.replace('bore:70', 'bore:7000'))).toBe('unfit');
    expect(problem(text.replace('layout:1,', 'layout:4,').replace('shaft:0', 'shaft:0.5'))).toBe('unfit');
    expect(problem(text.replace('ratio:10', 'ratio:26'))).toBe('unfit');
    expect(problem(text.replace('e=idle-1&', 'e=idle-1&set=inertia:99&'))).toBe('unfit');
    expect(problem('v=1&e=idle-1&set=inertia:99')).toBe('out-of-range');
    // 初めの状態を作れないものは、15° の区間を進めてから分かる
    const never = extreme();
    const own = writeOwn(never);
    expect(problem(`v=1&e=idle-1&own=${own}`)).toBe('unfit');
  });

  it('エンジンと合わない `now` は、`impossible`。気筒の数や燃料が違えば、読めない', () => {
    const player = settle(createPlayer(engineOf(full('idle-1'))));
    player.step();
    const moved = textOf(player);
    const now = valueOf(moved, 'now');
    expect(problem(moved.replace(`now=${now}`, `now=${swapped(now, 4, '1000000000')}`))).toBe('impossible');
    for (const other of ['four-1', 'diesel-idle-1', 'rotary-1'] as const) expect([other, problem(moved.replace(/own=[^&]*/, `own=${writeOwn(engineOf(full(other)).definition)}`))]).not.toEqual([other, 'ok']);
  });

  it('1 字を書き換えても、例外が出ない（BLD-09）', () => {
    const random = randomNumbers(77);
    const player = settle(createPlayer(engineOf(full('knock-1'))));
    for (let i = 0; i < 30; i += 1) player.step();
    const source = textOf(player);
    const letters = [...'01-.,:&=e%aZ_ '];
    const seen = new Set<string>();
    for (let i = 0; i < 4000; i += 1) {
      const at = Math.floor(random() * source.length);
      seen.add(problem(source.slice(0, at) + letters[Math.floor(random() * letters.length)] + source.slice(at + 1)));
    }
    expect([...seen].sort()).toEqual(['impossible', 'newer', 'ok', 'unfit', 'unknown-sample', 'unreadable'].filter((each) => seen.has(each)));
    expect(['ok', 'unfit', 'unreadable', 'impossible'].every((each) => seen.has(each))).toBe(true);
  });
});

describe('180° で点火済みの状態（3bA-03・3bR-08、SHR-05）', () => {
  /** ちょうど `angle` に来た、いまの状態と、その気筒 */
  const reach = (engine: Engine, angle: number): State => {
    const player = settle(createPlayer(engine));
    for (let i = 0; i < 100; i += 1) {
      player.step();
      if (player.record.state.angle === angle) return player.record.state;
    }
    throw new Error('届かない');
  };
  const shared = (engine: Engine, state: State, isOwn: boolean, before?: State, origin: Origin = IDLE) => encodeShare({ ...origin, engine, opening: { state, before }, look: FIRST_LOOK, isOwn });

  it('自分のエンジンでは、どの気筒でも、`now` でも `last` でも断る', () => {
    for (const [id, count] of [['idle-1', 1], ['twin-1', 2], ['four-1', 4], ['six-1', 6]] as const) {
      const engine = engineOf(full(id));
      for (let i = 0; i < count; i += 1) {
        // 気筒 i が 180° にいる、クランクの角度
        const angle = (180 + engine.chambers[i]!.delay) % 720;
        const state = reach(engine, angle);
        expect(state.chambers[i]!.fired).toBe(false);
        const lit = withState(state, {}, { fired: true }, i);
        // いままでの検査は通る。`own` の URL でだけ断る
        expect([id, i, restoreState(engine, lit) !== null, shared(engine, state, true) !== null, shared(engine, lit, true)]).toEqual([id, i, true, true, null]);
        const good = shared(engine, state, true)!;
        const now = valueOf(good, 'now');
        const fields = now.split(',');
        const [from, to] = [valueOf(shared(engine, state, false)!.replace(/^v=1&e=[^&]*/, 'v=1&e=idle-1'), 'now'), valueOf(shared(engine, lit, false)!.replace(/^v=1&e=[^&]*/, 'v=1&e=idle-1'), 'now')];
        expect(now).toBe(from);
        expect(fields.filter((each, k) => each !== to.split(',')[k])).toHaveLength(1);
        const bad = good.replace(`now=${now}`, `now=${to}`);
        expect([id, i, problem(good), problem(bad)]).toEqual([id, i, 'ok', 'impossible']);
        // 直前の記録としても断る
        const player = settle(createPlayer(engine, { opening: { state } }));
        player.step();
        const { state: next } = player.record;
        const text = shared(engine, next, true, state)!;
        const last = `last=${valueOf(shared(engine, next, false, lit)!, 'last')}`;
        expect([problem(text), problem(text.replace(/last=[^&]*/, last)), shared(engine, next, true, lit)]).toEqual(['ok', 'impossible', null]);
      }
    }
  });

  it('公開済みの、点火済みでも開く実験では、いままでどおり開く', () => {
    const open = MODELS.single.concat(MODELS.multi).filter((id) => id !== 'knock-1' && id !== 'belt-1');
    expect(open.length).toBeGreaterThanOrEqual(7);
    for (const sample of open) {
      const { settings, engine } = build(sample);
      const state = sample === 'kick-start-1' ? initialState(engine) : reach(engine, 180);
      const text = shared(engine, withState(state, {}, { fired: true }), false, undefined, { sample, settings });
      expect([sample, text !== null && problem(text)]).toEqual([sample, 'ok']);
    }
  });

  it('ロータリーの 180° は、まだ吸気の途中なので、点火済みでも断らない。270° では断る', () => {
    const engine = engineOf(full('rotary-1'));
    const player = settle(createPlayer(engine));
    const at = (angle: number): State => {
      while (player.record.state.angle !== angle) player.step();
      return player.record.state;
    };
    expect(shared(engine, withState(at(180), {}, { fired: true }), true)).not.toBeNull();
    expect(shared(engine, withState(at(270), {}, { fired: true }), true)).toBeNull();
  });
});

describe('長さ（SHR-06、3bA-08）', () => {
  /** いちばん長い名前と ID の 6 気筒を、`count` 区間動かしたもの */
  const longest = (letter: string): Player => {
    const six = full('six-1');
    const ids = (n: number): string => letter.repeat(19) + n;
    const player = settle(createPlayer(engineOf({ ...six, name: letter.repeat(100), cylinders: six.cylinders.map((each: Json, i: number) => ({ ...each, id: ids(i + 1) })) })));
    for (let i = 0; i < 50; i += 1) player.step();
    return player;
  };
  const written = (player: Player, sample: Origin = IDLE) => writtenOf({ ...sample, origin: sample, player, look: FIRST_LOOK });

  it('そのまま収まる、直前の記録を省いて収まる、省いても超える', () => {
    const plain = written(settle(createPlayer(engineOf(full('six-1')))));
    expect(plain).toMatchObject({ ok: true, isShort: false });
    const ascii = written(longest('a'));
    expect(ascii).toMatchObject({ ok: true, isShort: false });
    const kana = written(longest('あ'));
    expect(kana).toMatchObject({ ok: true, isShort: true });
    if (!kana.ok) throw new Error();
    expect(kana.text.length).toBeLessThanOrEqual(MAX_LENGTH);
    expect(kana.text).not.toContain('&last=');
    const { player, notice } = opened(kana.text);
    expect([player.latest, notice, bits(player.record.state)]).toEqual([0, null, bits(longest('あ').record.state)]);
    expect(written(longest('🏍'))).toEqual({ ok: false, why: 'long' });
    // 始めの状態なら、長い名前でも書ける
    const first = longest('🏍');
    first.reset();
    expect(written(first)).toMatchObject({ ok: true, isShort: false });
  });

  it('ちょうど 2,000 文字まで書き、1 文字でも超えれば省く', () => {
    const player = longest('い');
    const { engine, record } = player;
    const opening = { state: record.state, before: player.recordAt(record.position - 1).state };
    /** 名前だけを替えて書く。3 バイトの文字 1 つで 4 文字、1 バイトの文字で 1〜2 文字延びる */
    const named = (name: string, given = opening) => writeShare({ ...IDLE, engine: { ...engine, definition: { ...engine.definition, name } }, opening: given, look: FIRST_LOOK, isOwn: true });
    const wholes: number[] = [];
    const shorts = new Set<boolean>();
    const shortest = named('あ');
    if (!shortest.ok) throw new Error();
    const most = 1 + Math.floor((MAX_LENGTH - shortest.text.length) / 4);
    expect([shortest.isShort, most > 1, most < 99]).toEqual([false, true, true]);
    for (const count of [most - 1, most, most + 1]) {
      for (const more of ['', 'a', 'aa']) {
        const each = named('あ'.repeat(count) + more);
        if (!each.ok) throw new Error();
        shorts.add(each.isShort);
        if (each.isShort) expect(each).toEqual({ ...named('あ'.repeat(count) + more, { ...opening, before: undefined as never }), isShort: true });
        else wholes.push(each.text.length);
      }
    }
    // 4 で割った余りが 1 の長さは、base64url には無い
    expect([[...shorts].sort(), Math.max(...wholes) > MAX_LENGTH - 2, Math.max(...wholes) <= MAX_LENGTH]).toEqual([[false, true], true, true]);
  });

  it('2,000 文字を超える URL は、読まない', () => {
    const text = ownStart(full('idle-1'));
    expect(problem(text + ' '.repeat(MAX_LENGTH + 1 - text.length))).toBe('unreadable');
  });

  it('範囲を超えた状態は、長さでなく、`impossible`', () => {
    const engine = engineOf(full('idle-1'));
    const state = withState(initialState(engine), { time: 1e300 });
    expect(writeShare({ ...IDLE, engine, opening: { state }, look: FIRST_LOOK, isOwn: true })).toEqual({ ok: false, why: 'impossible' });
  });
});

describe('区切って開く（AD-66）', () => {
  const count = (text: string): number => {
    const steps = readShare(text);
    for (let n = 0; ; n += 1) if (steps.next().done === true) return n;
  };
  it('公開済みの実験は、1 回で終わる。自分のエンジンは、写した元と、エンジンの、2 番から後の気筒の区間の数だけ区切る', () => {
    for (const id of ['idle-1', 'six-1', 'rotary-1'] as const) expect([id, count(start(id))]).toEqual([id, 0]);
    expect(count(ownStart(full('idle-1')))).toBe(0);
    expect(count(ownStart(full('six-1')))).toBe(120);
    expect(count(ownStart(full('six-1')).replace('e=idle-1', 'e=rotary-1'))).toBe(192);
  });

  it('区切って進めても、続けて開いても、同じ。何度でも、始めから開き直せる', () => {
    const player = settle(createPlayer(engineOf(full('four-1'))));
    for (let i = 0; i < 9; i += 1) player.step();
    const text = textOf(player);
    const [one, other] = [openSteps(text), openSteps(text)];
    for (let i = 0; i < 40; i += 1) one.next();
    for (let i = 0; i < 20; i += 1) other.next();
    const seen = [finish(one), finish(other), openText(text)].map((each) => (typeof each === 'string' ? each : bits(each.player.record.state)));
    expect(new Set(seen)).toEqual(new Set([bits(player.record.state)]));
    expect(decodeShare(text)).toMatchObject({ ok: true, shared: { isOwn: true } });
  });

  it('`put` で壊した定義も、例外を出さずに断る', () => {
    for (const [path, value] of [[['cylinders', 0, 'bore'], 0], [['start', 'rpm'], 0], [['crankshaft', 'inertia'], 1e9]] as const) {
      const own = writeOwn(put(full('idle-1'), path, value));
      expect(problem(`v=1&e=idle-1&own=${own}`)).toBe('unfit');
    }
  });
});
