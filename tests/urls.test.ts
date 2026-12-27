import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { type State } from '../src/engine';
import { decodeShare } from '../src/share';
import { LAYOUT_IDS } from '../src/share/layout';
import { TEXTS, tellStory } from '../src/text';
import { openText, textOf } from '../src/ui/model/opened';
import { createRecent } from '../src/ui/model/recent';
import { createTeller } from '../src/ui/model/teller';
import { IGNITED, isBalanced, move } from './helpers';

// 別の CPU で作った共有 URL を開く（TST-04、SHR-01・SHR-04、docs/architecture.md 5.15・6.9・7.9）。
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
/** 1 気筒の状態の値は 15 個。気筒が 1 つ増えるごとに 6 個増える。自然着火を計算する実験では、ガソリンが 17 個、軽油が 18 個 */
const LISTS = [
  { version: 'v1.0.0', arm64: listOf('arm64'), x64: listOf('x64'), least: 300, values: 9000, compared: 2500, controls: 50, kinds: USUAL_KINDS },
  { version: 'v1.1.0', arm64: listOf('arm64', 'v1.1.0-'), x64: listOf('x64', 'v1.1.0-'), least: 200, values: 9000, compared: 2500, controls: 50, kinds: USUAL_KINDS },
  { version: 'v1.2.0', arm64: listOf('arm64', 'v1.2.0-'), x64: listOf('x64', 'v1.2.0-'), least: 200, values: 8000, compared: 2500, controls: 40, kinds: [...USUAL_KINDS, 'ignition', 'injection', 'knock'].sort() },
] as const;
/** URL に書く順の値。そのときに無いものは -1 */
const numbersOf = ({ cycle, angle, omega, time, cycleEnergy, chambers, controls }: State): readonly number[] => [
  cycle, angle, omega, time, cycleEnergy,
  ...chambers.flatMap(({ mass, energy, fuel, fired, burn, autoignition }) => [
    mass, energy, fuel, Number(fired), burn?.age ?? -1, burn?.duration ?? -1,
    ...(autoignition === null ? [] : [autoignition.progress, ...('amount' in controls ? [autoignition.injected?.angle ?? -1, autoignition.injected?.age ?? -1] : [autoignition.reference ?? -1])]),
  ]),
];
const apartOf = (one: number, other: number): number => (one === other ? 0 : Math.abs(one - other) / Math.max(Math.abs(one), Math.abs(other)));

describe.each(LISTS)('$version の、別の CPU で作った共有 URL（TST-04）', ({ version, arm64, x64, least, values, ...others }) => {
  it.each([arm64, x64])('$cpu で作ったものを、すべて開ける。直前の記録・できごと・収支も使える', ({ cpu, head, lines }) => {
    expect(head).toMatch(new RegExp(`^# ${cpu}（`));
    expect(lines.length).toBeGreaterThan(least);
    for (const { text, cause, events } of lines) {
      const opened = openText(text);
      if (typeof opened === 'string') throw new Error(`${opened}: ${text}`);
      const { player, notice, look } = opened;
      const { record } = player;
      expect([text, notice, player.latest, record.position, record.cause.type, record.events.map(({ kind, cylinder }) => [kind, cylinder])]).toEqual([text, null, 1, 1, cause, events.map(({ kind, cylinder }) => [kind, cylinder])]);
      for (const [i, { angle }] of record.events.entries()) expect(Math.abs(angle - events[i]!.angle), text).toBeLessThan(1e-6);
      expect(textOf(opened)).toBe(text);

      // 解説が出て、区間なら収支が合う
      const recent = createRecent(player);
      const { near } = recent.at(1, look.cylinder);
      expect([text, near.length, near.every(({ balance }) => isBalanced(balance))]).toEqual([text, cause === 'section' ? 1 : 0, true]);
      const story = createTeller(player, recent, look.cylinder).story!;
      for (const words of Object.values(TEXTS)) expect(Object.values(tellStory(story, words)).flat().join(' '), text).not.toMatch(/NaN|undefined|Infinity/);

      player.stepBack();
      expect([text, player.record.position, player.latest]).toEqual([text, 0, 1]);
      // 書いてある値を、ビットまで同じに読んでいる。燃えていないときの 2 つのように、無い値は空
      const written = /&last=([^&]*)/.exec(text)![1]!.split(',').slice(0, -4);
      expect(numbersOf(player.record.state), text).toEqual(written.map((value) => (value === '' ? -1 : Number(value))));
    }
  });

  it.each([arm64, x64])('$cpu で作った直前の記録から計算し直すと、できごとが同じで、値の差は割合で 1e-12 以下（TST-05、SHR-05）', ({ lines }) => {
    // 公開したときの計算のまま変わっていないことの見張り。1 気筒がビットまで同じかは、同じ CPU で比べる scripts/check-v1.mjs で調べる
    let compared = 0;
    for (const { text, cause, events } of lines) {
      if (cause !== 'section') continue;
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
    expect(Math.max(...apart), version).toBeLessThan(1e-9);
  });
});

it('v1.1.0 の一覧に、すべての並び、すべての気筒のできごと、並びの図と、選んだ気筒がある（TST-04、SHR-03）', () => {
  const { arm64: { lines } } = LISTS[1];
  const looks = lines.map(({ text }) => decodeShare(text)).map((result) => (result.ok ? ([result.shared.settings.layout, result.shared.look] as const) : null));
  expect(new Set(looks.map((each) => each?.[0]))).toEqual(new Set(LAYOUT_IDS));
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
