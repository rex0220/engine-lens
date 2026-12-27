import type { State } from '../src/engine';
import type { SampleId } from '../src/samples';
import { decodeShare, encodeShare, type Shared } from '../src/share';
import { build, type Build, BUILD_RANGES, differing, type Settings, settingsOf, STANDARD } from '../src/share/experiment';
import { FIRST_LOOK, type Look } from '../src/share/look';
import { openText, type Opened, textOf } from '../src/ui/model/opened';
import type { Player } from '../src/ui/model/player';

// 共有 URL のテスト（share.test.ts・share-multi.test.ts）で使う道具。

export const start = (sample: SampleId): string => `v=1&e=${sample}`;
export const built = (sample: SampleId, changes: Partial<Settings> = {}): Build => build(sample, { ...settingsOf(sample), ...changes });
export const written = (shared: Partial<Shared> & Pick<Shared, 'engine' | 'opening'>): string => {
  const text = encodeShare({ sample: 'idle-1', settings: STANDARD, look: FIRST_LOOK, ...shared });
  if (text === null) throw new Error('URL にできない');
  return text;
};
export const read = (text: string): Shared => {
  const result = decodeShare(text);
  if (!result.ok) throw new Error(`${result.problem}: ${text}`);
  return result.shared;
};
export const problem = (text: string): string => {
  const result = decodeShare(text);
  return result.ok ? 'ok' : result.problem;
};
export const opened = (text: string): Opened => {
  const result = openText(text);
  if (typeof result === 'string') throw new Error(`${result}: ${text}`);
  return result;
};
/** その実験にある、数で書く組み替えの値と、その範囲 */
export const rangesFor = (sample: SampleId) => Object.entries(BUILD_RANGES).filter(([key]) => key in settingsOf(sample));
/** `,` でつないだ値の、`index` 番目を書き換える。 */
export const swapped = (list: string, index: number, value: string): string => list.split(',').map((each, i) => (i === index ? value : each)).join();
/** `key` の値 */
export const valueOf = (text: string, key: string): string => new RegExp(`(?:^|&)${key}=([^&]*)`).exec(text)![1]!;
/** 状態の数を、ビットまで比べられる文字にする。`JSON` では、-0 と 0 が同じになる */
export const bits = (state: State): string => JSON.stringify(state, (_, value: unknown) => (Object.is(value, -0) ? '-0' : value));

/** いまの記録の URL を開き、同じ記録になるかを見る。URL を返す。 */
export function checkRecord(player: Player, sample: SampleId, settings: Settings = settingsOf(sample), look: Look = FIRST_LOOK): string {
  const text = textOf({ sample, settings, player, look });
  if (text === null) throw new Error('URL にできない');
  const { record, oldest } = player;
  const { player: other, settings: read, notice, look: seen } = opened(text);
  const before = record.position > oldest ? player.recordAt(record.position - 1) : null;
  const same =
    notice === null &&
    bits(other.record.state) === bits(record.state) &&
    JSON.stringify([other.record.events, other.latest, other.engine.definition, seen]) === JSON.stringify([record.events, before === null ? 0 : 1, player.engine.definition, look]) &&
    differing(read, settings).length === 0 &&
    (before === null || (other.record.cause.type === record.cause.type && bits(other.recordAt(0).state) === bits(before.state))) &&
    textOf({ sample, settings: read, player: other, look: seen }) === text; // 読んだ URL を書き直すと、一字ずつ同じ
  if (!same) throw new Error(`違う: ${text}`);
  return text;
}
