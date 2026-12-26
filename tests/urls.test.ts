import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { type State } from '../src/engine';
import { decodeShare } from '../src/share';
import { TEXTS, tellStory } from '../src/text';
import { openText, textOf } from '../src/ui/model/opened';
import { createRecent } from '../src/ui/model/recent';
import { createTeller } from '../src/ui/model/teller';
import { isBalanced, move } from './helpers';

// 別の CPU で作った共有 URL を開く（TST-04、SHR-01・SHR-04、docs/architecture.md 5.15）。
// 一覧は scripts/write-urls.mjs が作る。公開した後は書き直さない。ここが通らなくなったら、公開した URL も開けなくなっている。

/** 1 行: `#` の後ろの文字、直前の記録からの進み方、その区間のできごと */
interface Line {
  readonly text: string;
  readonly cause: string;
  readonly events: readonly { readonly kind: string; readonly angle: number }[];
}
interface List {
  readonly cpu: string;
  readonly head: string;
  readonly lines: readonly Line[];
}
function listOf(cpu: string): List {
  const [head = '', ...lines] = readFileSync(fileURLToPath(new URL(`urls/${cpu}.txt`, import.meta.url)), 'utf8').trimEnd().split('\n');
  const eventOf = (written: string): Line['events'][number] => {
    const [kind = '', angle] = written.split('@');
    return { kind, angle: Number(angle) };
  };
  const lineOf = (line: string): Line => {
    const [text = '', cause = '', events = ''] = line.split('\t');
    return { text, cause, events: events === '' ? [] : events.split(',').map(eventOf) };
  };
  return { cpu, head, lines: lines.map(lineOf) };
}
const [arm64, x64] = [listOf('arm64'), listOf('x64')];

describe('別の CPU で作った共有 URL（TST-04）', () => {
  it.each([arm64, x64])('$cpu で作ったものを、すべて開ける。直前の記録・できごと・収支も使える', ({ cpu, head, lines }) => {
    expect(head).toMatch(new RegExp(`^# ${cpu}（`));
    expect(lines.length).toBeGreaterThan(300);
    for (const { text, cause, events } of lines) {
      const opened = openText(text);
      if (typeof opened === 'string') throw new Error(`${opened}: ${text}`);
      const { sample, player, look, notice } = opened;
      const { record } = player;
      expect([text, notice, player.latest, record.position, record.cause.type, record.events.map(({ kind }) => kind)]).toEqual([text, null, 1, 1, cause, events.map(({ kind }) => kind)]);
      for (const [i, { angle }] of record.events.entries()) expect(Math.abs(angle - events[i]!.angle), text).toBeLessThan(1e-6);
      expect(textOf(sample, player, look)).toBe(text);

      // 解説が出て、区間なら収支が合う
      const recent = createRecent(player);
      const { near } = recent.at(1);
      expect([text, near.length, near.every(({ balance }) => isBalanced(balance))]).toEqual([text, cause === 'section' ? 1 : 0, true]);
      const story = createTeller(player, recent).story!;
      for (const words of Object.values(TEXTS)) expect(Object.values(tellStory(story, words)).flat().join(' '), text).not.toMatch(/NaN|undefined|Infinity/);

      player.stepBack();
      expect([text, player.record.position, player.latest]).toEqual([text, 0, 1]);
      const { cycle, angle, omega, time, cycleEnergy, chambers: [{ mass, energy, fuel }] } = player.record.state;
      expect(text).toContain(`&last=${[cycle, angle, omega, time, cycleEnergy, mass, energy, fuel].join()},`);
    }
  });

  it.each([arm64, x64])('$cpu で作った直前の記録から計算し直すと、できごとが同じで、値の差は割合で 1e-12 以下（TST-05、SHR-05）', ({ lines }) => {
    // v1.0.0 の計算のまま変わっていないことの見張り。ビットまで同じかは、同じ CPU で比べる scripts/check-v1.mjs で調べる
    const numbersOf = ({ cycle, angle, omega, time, cycleEnergy, chambers }: State): readonly number[] => [
      cycle, angle, omega, time, cycleEnergy, ...chambers.flatMap(({ mass, energy, fuel, fired, burn }) => [mass, energy, fuel, Number(fired), burn?.age ?? -1, burn?.duration ?? -1]),
    ];
    let compared = 0;
    for (const { text, cause, events } of lines) {
      if (cause !== 'section') continue;
      const decoded = decodeShare(text);
      if (!decoded.ok) throw new Error(`${decoded.problem}: ${text}`);
      const { engine, opening: { before, state } } = decoded.shared;
      const moved = move(engine, before!);
      expect(moved.events.map(({ kind, cylinder }) => [kind, cylinder]), text).toEqual(events.map(({ kind }) => [kind, kind === 'reversed' || kind === 'stopped' ? null : 0]));
      const expected = [...numbersOf(state), ...events.map(({ angle }) => angle)];
      [...numbersOf(moved.next), ...moved.events.map(({ angle }) => angle)].forEach((value, i) => {
        const apart = Math.abs(value - expected[i]!) / Math.max(Math.abs(value), Math.abs(expected[i]!), Number.MIN_VALUE);
        if (apart > 1e-12) throw new Error(`${i} 番目が ${expected[i]} でなく ${value}（割合で ${apart}）: ${text}`);
        compared += 1;
      });
    }
    expect(compared).toBeGreaterThan(2500);
  });

  it('できごとの種類と、操作の記録が、ひととおり入っている', () => {
    const kinds = ['bottom-dead-center', 'burn-end', 'exhaust-close', 'exhaust-open', 'intake-close', 'intake-open', 'reversed', 'spark', 'stopped', 'top-dead-center'];
    for (const { lines } of [arm64, x64]) {
      expect(new Set(lines.flatMap(({ events }) => events.map(({ kind }) => kind)))).toEqual(new Set(kinds));
      expect(lines.filter(({ cause }) => cause === 'control').length).toBeGreaterThan(50);
    }
  });

  it('2 つの一覧は、本当に別の CPU のもの。行の数とできごとは同じで、文字が違う行があり、値の差はごく小さい（ENG-02）', () => {
    const shape = ({ lines }: List): unknown => lines.map(({ text, cause, events }) => [text.replace(/&(?:now|last)=[^&]*/g, ''), cause, events.map(({ kind }) => kind)]);
    expect(shape(x64)).toEqual(shape(arm64));
    expect(arm64.lines.filter(({ text }, i) => text !== x64.lines[i]!.text).length).toBeGreaterThan(50);
    const numbers = ({ lines }: List): readonly number[] => lines.flatMap(({ text }) => [...text.matchAll(/&(?:now|last)=([^&]*)/g)].flatMap(([, list]) => list!.split(',').map(Number)));
    const other = numbers(x64);
    const apart = numbers(arm64).map((value, i) => (value === other[i] ? 0 : Math.abs(value - other[i]!) / Math.max(Math.abs(value), Math.abs(other[i]!))));
    expect(apart.length).toBeGreaterThan(9000);
    expect(Math.max(...apart)).toBeLessThan(1e-9);
  });
});
