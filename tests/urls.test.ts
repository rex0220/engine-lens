import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { initialState, type State } from '../src/engine';
import { isOpenAt } from '../src/engine/ignition';
import { collisionOf } from '../src/explain';
import { SAMPLE_IDS } from '../src/samples';
import { decodeShare } from '../src/share';
import { build, rangeFor, settingsFrom, settingsOf, STANDARD } from '../src/share/experiment';
import { LAYOUT_IDS, PISTON_LAYOUTS } from '../src/share/layout';
import { TEXTS, tellStory } from '../src/text';
import { openText, textOf } from '../src/ui/model/opened';
import { createRecent } from '../src/ui/model/recent';
import { createTeller } from '../src/ui/model/teller';
import { BELT, CYCLE, HYDROGEN, IGNITED, isBalanced, move, ROTARY } from './helpers';

// 別の CPU で作った共有 URL を開く（TST-04、SHR-01・SHR-04、docs/architecture.md 5.15・6.9・7.9・8.9・9.9・10.9・11.9）。
// 一覧は scripts/write-urls.mjs が作る。公開した後は書き直さない。ここが通らなくなったら、公開した URL も開けなくなっている。

/** 1 行: `#` の後ろの文字、直前の記録からの進み方、その区間のできごと。気筒の番号（1 から数える）は、v1.1.0 から書いてある */
interface Line {
  readonly text: string;
  readonly cause: string;
  readonly events: readonly { readonly kind: string; readonly angle: number; readonly cylinder: number | null }[];
}
interface List {
  readonly cpu: string;
  readonly head: string;
  readonly lines: readonly Line[];
}
function listOf(cpu: string, version = ''): List {
  const [head = '', ...lines] = readFileSync(fileURLToPath(new URL(`urls/${version}${cpu}.txt`, import.meta.url)), 'utf8').trimEnd().split('\n');
  const eventOf = (written: string): Line['events'][number] => {
    const [kind = '', angle, cylinder] = written.split('@');
    const isWhole = kind === 'reversed' || kind === 'stopped';
    return { kind, angle: Number(angle), cylinder: isWhole ? null : Number(cylinder ?? 1) - 1 };
  };
  const lineOf = (line: string): Line => {
    const [text = '', cause = '', events = ''] = line.split('\t');
    return { text, cause, events: events === '' ? [] : events.split(',').map(eventOf) };
  };
  return { cpu, head, lines: lines.map(lineOf) };
}
const USUAL_KINDS = ['bottom-dead-center', 'burn-end', 'exhaust-close', 'exhaust-open', 'intake-close', 'intake-open', 'reversed', 'spark', 'stopped', 'top-dead-center'];
/** 1 気筒の状態の値は 15 個。気筒が 1 つ増えるごとに 6 個増える。自然着火を計算する実験では、ガソリンが 17 個、軽油が 18 個。水素は 18 個。ベルトのずれは 15 個のまま。ロータリーは、2 気筒以上と同じ数え方で 27 個。
 * `apart` は、2 つの CPU の値の差（割合）の上限。水素は、火が何度も付くうちに、最後の桁の丸めの差が、残った燃料のような小さい量で 1.5e-8 まで広がる。
 * 開くときに許す差（1e-6）よりは小さい（docs/architecture.md 付録 F.11）。
 * `bare` は、直前の記録（`last`）の無い行の数。公開済みの実験だけの一覧には無い */
const LISTS = [
  { version: 'v1.0.0', arm64: listOf('arm64'), x64: listOf('x64'), least: 300, values: 9000, compared: 2500, controls: 50, apart: 1e-9, bare: 0, kinds: USUAL_KINDS },
  { version: 'v1.1.0', arm64: listOf('arm64', 'v1.1.0-'), x64: listOf('x64', 'v1.1.0-'), least: 200, values: 9000, compared: 2500, controls: 50, apart: 1e-9, bare: 0, kinds: USUAL_KINDS },
  { version: 'v1.2.0', arm64: listOf('arm64', 'v1.2.0-'), x64: listOf('x64', 'v1.2.0-'), least: 200, values: 8000, compared: 2500, controls: 40, apart: 1e-9, bare: 0, kinds: [...USUAL_KINDS, 'ignition', 'injection', 'knock'].sort() },
  { version: 'v1.3.0', arm64: listOf('arm64', 'v1.3.0-'), x64: listOf('x64', 'v1.3.0-'), least: 200, values: 8000, compared: 2500, controls: 25, apart: 1e-7, bare: 0, kinds: [...USUAL_KINDS, 'injection', 'intake-ignition'].sort() },
  { version: 'v1.4.0', arm64: listOf('arm64', 'v1.4.0-'), x64: listOf('x64', 'v1.4.0-'), least: 250, values: 8000, compared: 2300, controls: 60, apart: 1e-9, bare: 0, kinds: [...USUAL_KINDS, 'collision'].sort() },
  { version: 'v1.5.0', arm64: listOf('arm64', 'v1.5.0-'), x64: listOf('x64', 'v1.5.0-'), least: 350, values: 20_000, compared: 7000, controls: 90, apart: 1e-9, bare: 0, kinds: USUAL_KINDS },
  { version: 'v1.6.0', arm64: listOf('arm64', 'v1.6.0-'), x64: listOf('x64', 'v1.6.0-'), least: 450, values: 10_000, compared: 7000, controls: 40, apart: 1e-9, bare: 74, kinds: [...USUAL_KINDS, 'ignition', 'injection', 'knock', 'intake-ignition', 'collision'].sort() },
] as const;
/** URL に書く順の値。そのときに無いものは -1 */
const numbersOf = ({ cycle, angle, omega, time, cycleEnergy, chambers, controls }: State): readonly number[] => [
  cycle, angle, omega, time, cycleEnergy,
  ...chambers.flatMap(({ mass, energy, fuel, fired, burn, autoignition, hydrogen }) => [
    mass, energy, fuel, Number(fired), burn?.age ?? -1, burn?.duration ?? -1,
    ...(autoignition === null ? [] : [autoignition.progress]),
    ...(autoignition === null || hydrogen !== null ? [] : 'amount' in controls ? [autoignition.injected?.angle ?? -1, autoignition.injected?.age ?? -1] : [autoignition.reference ?? -1]),
    ...(hydrogen === null ? [] : [hydrogen.burned, ['none', 'returning', 'settled'].indexOf(hydrogen.lit)]),
  ]),
];
/** URL に書いてある状態の値。燃えていないときの 2 つのように、無い値は空。後ろの 4 つは、操作 */
const valuesIn = (text: string, name: 'now' | 'last'): readonly number[] => new RegExp(`&${name}=([^&]*)`).exec(text)![1]!.split(',').slice(0, -4).map((value) => (value === '' ? -1 : Number(value)));
const apartOf = (one: number, other: number): number => (one === other ? 0 : Math.abs(one - other) / Math.max(Math.abs(one), Math.abs(other)));

describe.each(LISTS)('$version の、別の CPU で作った共有 URL（TST-04）', ({ version, arm64, x64, least, values, ...others }) => {
  it.each([arm64, x64])('$cpu で作ったものを、すべて開ける。直前の記録・できごと・収支も使える', ({ cpu, head, lines }) => {
    expect(head).toMatch(new RegExp(`^# ${cpu}（`));
    expect(lines.length).toBeGreaterThan(least);
    let bare = 0;
    for (const { text, cause, events } of lines) {
      const opened = openText(text);
      if (typeof opened === 'string') throw new Error(`${opened}: ${text}`);
      const { player, notice, look } = opened;
      const { record } = player;
      expect(textOf(opened)).toBe(text);
      // 直前の記録が無いもの。始めの状態と、名前が長くて省いたもの（v1.6.0 から。11.7）
      if (!text.includes('&last=')) {
        const isInitial = cause === 'initial';
        expect([text, notice, player.latest, record.position, record.cause.type, record.events]).toEqual([text, null, 0, 0, isInitial ? 'initial' : 'opened', []]);
        expect(numbersOf(record.state), text).toEqual(isInitial ? numbersOf(initialState(player.engine)) : valuesIn(text, 'now'));
        bare += 1;
        continue;
      }
      expect([text, notice, player.latest, record.position, record.cause.type, record.events.map(({ kind, cylinder }) => [kind, cylinder])]).toEqual([text, null, 1, 1, cause, events.map(({ kind, cylinder }) => [kind, cylinder])]);
      for (const [i, { angle }] of record.events.entries()) expect(Math.abs(angle - events[i]!.angle), text).toBeLessThan(1e-6);

      // 解説が出て、区間なら収支が合う
      const recent = createRecent(player);
      const { near } = recent.at(1, look.cylinder);
      expect([text, near.length, near.every(({ balance }) => isBalanced(balance))]).toEqual([text, cause === 'section' ? 1 : 0, true]);
      const story = createTeller(player, recent, look.cylinder).story!;
      for (const words of Object.values(TEXTS)) expect(Object.values(tellStory(story, words)).flat().join(' '), text).not.toMatch(/NaN|undefined|Infinity/);

      player.stepBack();
      expect([text, player.record.position, player.latest]).toEqual([text, 0, 1]);
      // 書いてある値を、ビットまで同じに読んでいる
      expect(numbersOf(player.record.state), text).toEqual(valuesIn(text, 'last'));
    }
    expect(bare).toBe(others.bare);
  });

  it.each([arm64, x64])('$cpu で作った直前の記録から計算し直すと、できごとが同じで、値の差は割合で 1e-12 以下（TST-05、SHR-05）', ({ lines }) => {
    // 公開したときの計算のまま変わっていないことの見張り。1 気筒がビットまで同じかは、同じ CPU で比べる scripts/check-v1.mjs で調べる
    let compared = 0;
    for (const { text, cause, events } of lines) {
      if (cause !== 'section' || !text.includes('&last=')) continue;
      const decoded = decodeShare(text);
      if (!decoded.ok) throw new Error(`${decoded.problem}: ${text}`);
      const { engine, opening: { before, state } } = decoded.shared;
      const moved = move(engine, before!);
      expect(moved.events.map(({ kind, cylinder }) => [kind, cylinder]), text).toEqual(events.map(({ kind, cylinder }) => [kind, cylinder]));
      const expected = [...numbersOf(state), ...events.map(({ angle }) => angle)];
      [...numbersOf(moved.next), ...moved.events.map(({ angle }) => angle)].forEach((value, i) => {
        const apart = apartOf(value, expected[i]!);
        if (apart > 1e-12) throw new Error(`${i} 番目が ${expected[i]} でなく ${value}（割合で ${apart}）: ${text}`);
        compared += 1;
      });
    }
    expect(compared).toBeGreaterThan(others.compared);
  });

  it('できごとの種類と、操作の記録が、ひととおり入っている', () => {
    for (const { lines } of [arm64, x64]) {
      expect(new Set(lines.flatMap(({ events }) => events.map(({ kind }) => kind)))).toEqual(new Set(others.kinds));
      expect(lines.filter(({ cause }) => cause === 'control').length).toBeGreaterThan(others.controls);
    }
  });

  it('2 つの一覧は、本当に別の CPU のもの。行の数とできごとは同じで、文字が違う行があり、値の差はごく小さい（ENG-02）', () => {
    const shape = ({ lines }: List): unknown => lines.map(({ text, cause, events }) => [text.replace(/&(?:now|last)=[^&]*/g, ''), cause, events.map(({ kind, cylinder }) => [kind, cylinder])]);
    expect(shape(x64)).toEqual(shape(arm64));
    expect(arm64.lines.filter(({ text }, i) => text !== x64.lines[i]!.text).length).toBeGreaterThan(50);
    const numbers = ({ lines }: List): readonly number[] => lines.flatMap(({ text }) => [...text.matchAll(/&(?:now|last)=([^&]*)/g)].flatMap(([, list]) => list!.split(',').map(Number)));
    const other = numbers(x64);
    const apart = numbers(arm64).map((value, i) => apartOf(value, other[i]!));
    expect(apart.length).toBeGreaterThan(values);
    expect(Math.max(...apart), version).toBeLessThan(others.apart);
  });
});

it('v1.1.0 の一覧に、すべての並び、すべての気筒のできごと、並びの図と、選んだ気筒がある（TST-04、SHR-03）', () => {
  const { arm64: { lines } } = LISTS[1];
  const looks = lines.map(({ text }) => decodeShare(text)).map((result) => (result.ok ? ([result.shared.settings.layout, result.shared.look] as const) : null));
  expect(new Set(looks.map((each) => each?.[0]))).toEqual(new Set(PISTON_LAYOUTS));
  expect(new Set(looks.map((each) => each?.[1].cylinder))).toEqual(new Set([0, 1, 2, 3, 4, 5]));
  expect(looks.some((each) => each?.[1].figure === 'row')).toBe(true);
  expect(new Set(lines.flatMap(({ events }) => events.map(({ cylinder }) => cylinder)))).toEqual(new Set([null, 0, 1, 2, 3, 4, 5]));
});

it('v1.2.0 の一覧に、3 つの実験と、自然着火のすべてのようすがある（TST-04）', () => {
  const { arm64: { lines } } = LISTS[2];
  const seen = new Set<string>();
  const cases = new Set<string>();
  for (const { text, events } of lines) {
    const result = decodeShare(text);
    if (!result.ok) throw new Error(`${result.problem}: ${text}`);
    const { sample, opening: { state: { omega, controls, chambers: [{ fired, burn, autoignition }] } } } = result.shared;
    seen.add(sample);
    const { progress, reference, injected } = autoignition!;
    const fuel = 'amount' in controls ? '軽油' : 'ガソリン';
    cases.add(`${fuel}: ${[fired ? '済み' : 'まだ', burn === null ? '炎なし' : '炎あり', progress === 0 ? '0' : progress === 1 ? '1' : '途中', ...(reference === null ? [] : ['混合気']), ...(injected === null ? [] : ['火を待つ', ...(omega < 0 ? ['逆向き'] : [])])].join('・')}`);
    for (const { kind } of events) cases.add(`${fuel}: ${kind}`);
  }
  expect(seen).toEqual(new Set(IGNITED));
  for (const each of [
    'ガソリン: まだ・炎なし・途中', 'ガソリン: 済み・炎あり・途中・混合気', 'ガソリン: 済み・炎あり・1', 'ガソリン: 済み・炎なし・1', 'ガソリン: 済み・炎なし・途中', 'ガソリン: knock', 'ガソリン: ignition',
    '軽油: まだ・炎なし・0', '軽油: 済み・炎なし・途中・火を待つ', '軽油: 済み・炎なし・途中・火を待つ・逆向き', '軽油: 済み・炎あり・1', '軽油: 済み・炎なし・1', '軽油: 済み・炎なし・途中', '軽油: ignition',
  ]) expect(cases).toContain(each);
});

it('v1.3.0 の一覧に、2 つの実験と、入れ方と、水素のすべてのようすがある（TST-04、8.9）', () => {
  const { arm64: { lines } } = LISTS[3];
  const seen = new Set<string>();
  const cases = new Set<string>();
  for (const { text, events } of lines) {
    const result = decodeShare(text);
    if (!result.ok) throw new Error(`${result.problem}: ${text}`);
    const { sample, settings: { supply }, engine, opening: { state: { angle, omega, chambers: [{ burn, autoignition, hydrogen }] } } } = result.shared;
    seen.add(sample);
    cases.add(`${supply}: ${[isOpenAt(engine.chambers[0].intake, angle, CYCLE) ? '開' : '閉', burn === null ? '炎なし' : '炎あり', autoignition!.progress === 0 ? '0' : '途中', hydrogen!.lit, ...(omega < 0 ? ['逆向き'] : [])].join('・')}`);
    for (const { kind } of events) cases.add(`${supply}: ${kind}`);
    if (events.filter(({ kind }) => kind === 'intake-ignition').length > 1) cases.add(`${supply}: 1 つの区間に何度も`);
    if (angle === 180 && autoignition!.progress > 0) cases.add(`${supply}: 180° で進みの途中`);
  }
  expect(seen).toEqual(new Set(HYDROGEN));
  for (const each of [
    'port: 開・炎なし・途中・none', 'port: 開・炎なし・途中・settled', 'port: 開・炎なし・0・returning', 'port: 開・炎あり・0・returning', 'port: 開・炎あり・0・returning・逆向き', 'port: 開・炎なし・0・settled・逆向き',
    'port: 閉・炎あり・0・none', 'port: 閉・炎あり・0・returning', 'port: 閉・炎なし・0・returning', 'port: 閉・炎なし・0・settled', 'port: 1 つの区間に何度も', 'port: 180° で進みの途中', 'port: intake-ignition',
    'direct: injection', 'direct: intake-ignition', 'direct: 開・炎なし・途中・none', 'direct: 開・炎あり・0・returning', 'direct: 開・炎あり・0・returning・逆向き', 'direct: 閉・炎なし・0・settled', 'direct: 閉・炎あり・0・none',
  ]) expect(cases).toContain(each);
});

it('v1.4.0 の一覧に、2 つの弁、2 つの向き、浅く当たるもの、ちょうど 0° で当たるもの、当たった後の操作がある（TST-04、9.9）', () => {
  const { arm64, x64 } = LISTS[4];
  /** 当たる角度と、当たった弁と、向き。当たった後の操作の記録も、同じ角度のまま */
  const crashesIn = ({ lines }: List) => lines.flatMap(({ text, cause }) => {
    const result = decodeShare(text);
    if (!result.ok) throw new Error(`${result.problem}: ${text}`);
    const { sample, settings: { slip, ratio }, engine, opening: { state } } = result.shared;
    expect(sample).toBe(BELT);
    const collision = collisionOf(engine, state);
    return collision === null ? [] : [{ slip, ratio, cause, angle: state.angle, written: collision.angle, valves: collision.valves.join(), isBackward: collision.isBackward, width: (engine.valveTrain!.contacts[0]!.to.angle - engine.valveTrain!.contacts[0]!.from.angle + CYCLE) % CYCLE }];
  });
  const crashes = crashesIn(arm64);
  // 端の角度は、格子にそろえるので、2 つの CPU で同じになる（9.3）
  expect(crashesIn(x64)).toEqual(crashes);
  const hits = crashes.filter(({ cause }) => cause === 'section');
  expect(hits).toHaveLength(12);
  // どれも、当たった後に 2 回操作している
  expect(crashes.filter(({ cause }) => cause === 'control')).toHaveLength(2 * hits.length);
  expect(new Set(hits.map(({ valves, isBackward }) => `${valves}${isBackward ? '・逆向き' : ''}`))).toEqual(new Set(['exhaust', 'intake', 'exhaust・逆向き']));
  expect(hits.filter(({ angle }) => angle === 0).map(({ slip, ratio, written, valves }) => [slip, ratio, written, valves])).toEqual([[-5, 9.58483698, 720, 'intake']]);
  // 浅く当たるもの。遅れる向きと、早まる向き
  const shallow = hits.filter(({ width }) => width < 2).map(({ slip, ratio }) => [slip, ratio]);
  for (const [slip, ratio] of [[2, 22.968597737], [5, 9.2899299603], [7, 8.2222222215]] as const) for (const side of [1, -1]) expect(shallow).toContainEqual([side * slip, ratio]);
  // 当たらないものも、ずれ無しから 8 コマまである
  const slips = new Set(arm64.lines.map(({ text }) => decodeShare(text)).flatMap((result) => (result.ok ? [result.shared.settings.slip] : [])));
  expect([...slips].sort((a, b) => a! - b!)).toEqual([-8, -7, -5, -3, -2, -1, 0, 1, 2, 4, 5, 7, 8]);
});

it('v1.5.0 の一覧に、ロータリーと、行き来した並び、3 つの部屋のできごと、4 つの図、逆転と停止、圧縮比の両端がある（TST-04、10.9）', () => {
  const { arm64: { lines } } = LISTS[5];
  const shared = lines.map(({ text }) => {
    const result = decodeShare(text);
    if (!result.ok) throw new Error(`${result.problem}: ${text}`);
    return result.shared;
  });
  const rotors = shared.filter(({ engine }) => engine.rotor !== null);
  expect([rotors.length > 200, shared.length - rotors.length > 100]).toEqual([true, true]);
  // ロータリーは、`rotary-1` と、並びを替えられるほかの 4 つから。ピストンは、`rotary-1` から替えた 5 つの並び
  expect(new Set(rotors.map(({ sample }) => sample))).toEqual(new Set([ROTARY, 'idle-1', 'twin-1', 'four-1', 'six-1']));
  expect(new Set(shared.map(({ sample, settings }) => (sample === ROTARY ? settings.layout : null)))).toEqual(new Set([null, ...LAYOUT_IDS]));
  expect(new Set(rotors.map(({ look }) => look.cylinder))).toEqual(new Set([0, 1, 2]));
  expect(new Set(rotors.map(({ look }) => look.figure))).toEqual(new Set(['section', 'wave', 'row', 'pv']));
  // どの部屋でも、すべてのできごとが起きる
  const seen = new Set(lines.flatMap(({ events }, i) => (shared[i]!.engine.rotor === null ? [] : events.map(({ kind, cylinder }) => `${kind} ${cylinder}`))));
  const kinds = USUAL_KINDS.filter((kind) => kind !== 'reversed' && kind !== 'stopped');
  expect(seen).toEqual(new Set([...kinds.flatMap((kind) => [0, 1, 2].map((room) => `${kind} ${room}`)), 'reversed null', 'stopped null']));
  // 角度は 720° より先まで。逆向きに回っているものと、燃えている部屋もある
  const states = rotors.map(({ opening: { state } }) => state);
  expect([states.some(({ angle }) => angle > 1000), states.some(({ omega }) => omega < 0), states.some(({ chambers }) => chambers.some(({ burn }) => burn !== null))]).toEqual([true, true, true]);
  const { min, max } = rangeFor('ratio', 'rotary');
  for (const ratio of [min, max]) expect(rotors.some(({ settings }) => settings.ratio === ratio)).toBe(true);
  // 質量とおもりを書かずに替えたものは、もとの実験の値のまま（10.7）
  expect(rotors.some(({ sample, settings: { mass, weight }, engine }) => sample === 'idle-1' && mass === STANDARD.mass && weight === STANDARD.weight && engine.rotor?.mass === mass)).toBe(true);
});

it('v1.6.0 の一覧は、すべて自分のエンジン。15 の実験のどれから写したものも、2 つの並べ方も、3 つの燃料も、範囲から選んだものも、名前が長くて直前の記録を省いたものもある（TST-04、SHR-07、11.9）', () => {
  const { arm64: { lines } } = LISTS[6];
  const shared = lines.map(({ text }) => {
    const result = decodeShare(text);
    if (!result.ok) throw new Error(`${result.problem}: ${text}`);
    return result.shared;
  });
  expect(shared.every(({ isOwn }) => isOwn === true)).toBe(true);
  expect(new Set(shared.map(({ sample }) => sample))).toEqual(new Set(SAMPLE_IDS));
  const engines = new Map(shared.map(({ engine }) => [JSON.stringify(engine.definition), engine]));
  expect(engines.size).toBe(39);
  // 並びと燃料。`settings` は写した元のものなので、定義から取る。どの気筒も選んである
  expect(new Set([...engines.values()].map(({ definition }) => `${settingsFrom(definition).layout}・${definition.fuel}`))).toEqual(new Set([...LAYOUT_IDS.map((id) => `${id}・gasoline`), '1・diesel', '1・hydrogen']));
  expect(new Set(shared.map(({ look: { cylinder } }) => cylinder))).toEqual(new Set([0, 1, 2, 3, 4, 5]));
  expect(new Set(shared.map(({ look: { figure } }) => figure))).toEqual(new Set(['section', 'wave', 'row', 'pv']));
  // 実験を写したままのもの
  expect(engines.has(JSON.stringify(build('idle-1', settingsOf('idle-1')).engine.definition))).toBe(true);
  const states = shared.map(({ opening: { state } }) => state);
  expect([states.some(({ omega }) => omega < 0), states.some(({ omega }) => omega === 0), states.some(({ chambers }) => chambers.some(({ burn }) => burn !== null))]).toEqual([true, true, true]);
  // 直前の記録を省いたのは、名前が長いエンジンだけ
  const short = shared.filter(({ opening: { before } }, i) => before === undefined && lines[i]!.cause !== 'initial');
  expect(short).toHaveLength(35);
  expect(new Set(short.map(({ engine: { definition: { name } } }) => name))).toEqual(new Set(['長い名前のエンジン、'.repeat(10)]));
});
