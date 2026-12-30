import { describe, expect, it } from 'vitest';
import { checkDefinition, initialState, type ParseResult, parseEngine } from '../src/engine';
import { extreme, full, KINDS, put, randomDefinition } from './definitions';
import { engineOf, type Json, randomNumbers } from './helpers';

// 検査を、すぐ済むところと、15° の区間ごとに分けた残りに分ける（AD-66・BLD-09、docs/architecture.md 11.4）。

/** 分けて進める。`between` は、区切りのたびに呼ぶ */
function inSteps(json: Json, between: (count: number) => void = () => {}): { readonly count: number; readonly result: ParseResult } {
  const checked = checkDefinition(json);
  if (!checked.ok) return { count: 0, result: checked };
  for (let count = 0; ; count += 1) {
    const step = checked.rest.next();
    if (step.done === true) return { count, result: step.value };
    between(count);
  }
}
const stateOf = (result: ParseResult): string => (result.ok ? JSON.stringify(initialState(result.engine)) : JSON.stringify(result.diagnostics));

describe('区間ごとに分けた検査（AD-66、BLD-09）', () => {
  it.each([
    ['1 気筒', full('idle-1'), 0],
    ['2 気筒 360°', full('twin-1'), 24],
    ['2 気筒 180°', put(full('twin-1'), ['cylinders', 1, 'delay'], 180), 36],
    ['4 気筒', full('four-1'), 72],
    ['6 気筒', full('six-1'), 120],
    ['ロータリー', full('rotary-1'), 72],
  ] as const)('%s は、15° の区間の数だけ区切る', (_, json, count) => expect(inSteps(json).count).toBe(count));

  it('分けて進めても、続けて行っても、初めの状態がビットまで同じ。間にほかの検査を挟んでも', () => {
    const random = randomNumbers(66);
    for (let i = 0; i < 30; i += 1) {
      const [json, other] = [randomDefinition(KINDS[i % KINDS.length]!, random), randomDefinition(KINDS[(i + 3) % KINDS.length]!, random)];
      const [mixed, straight] = [inSteps(json, (count) => void (count % 40 === 0 && parseEngine(other))), parseEngine(structuredClone(json))];
      expect(stateOf(mixed.result), JSON.stringify(json)).toBe(stateOf(straight));
    }
  });

  it('検査が作った初めの状態を覚えていて、動かすときに作り直さない（11.4）', () => {
    for (const id of ['six-1', 'rotary-1', 'idle-1'] as const) {
      const { result } = inSteps(full(id));
      if (!result.ok) throw new Error('通るはず');
      expect(initialState(result.engine)).toBe(initialState(result.engine));
      expect(inSteps(full(id)).result).not.toBe(result);
    }
  });

  it('途中でやめても、後の検査と、ほかのエンジンに響かない', () => {
    const json = full('six-1');
    const checked = checkDefinition(json);
    if (!checked.ok) throw new Error('通るはず');
    for (let i = 0; i < 50; i += 1) checked.rest.next();
    expect(stateOf(parseEngine(json))).toBe(JSON.stringify(initialState(engineOf(json))));
    // やめたものの続きも、同じ結果になる
    for (;;) {
      const step = checked.rest.next();
      if (step.done !== true) continue;
      expect(stateOf(step.value)).toBe(stateOf(parseEngine(json)));
      break;
    }
  });

  it('すぐ済むところで断るものは、残りが無い。2 番から後の初めの状態で断るものは、終わりまで進めてから断る', () => {
    expect(checkDefinition(put(full('six-1'), ['fuel'], 'water'))).toMatchObject({ ok: false, diagnostics: [{ code: 'choice' }] });
    const { count, result } = inSteps(extreme());
    expect(count).toBeGreaterThan(0);
    expect(result).toMatchObject({ ok: false, diagnostics: [{ kind: 'unsupported', where: ['cylinders'], reason: 'piston-start' }] });
    expect(parseEngine(extreme())).toEqual(result);
  });
});
