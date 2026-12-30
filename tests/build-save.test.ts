import { beforeEach, describe, expect, it, vi } from 'vitest';
import { initialState } from '../src/engine';
import { decodeShare, writeShare } from '../src/share';
import { build, checkBuild, type Origin, type Settings, settingsOf } from '../src/share/experiment';
import { LAYOUT_IDS } from '../src/share/layout';
import { FIRST_LOOK } from '../src/share/look';
import { createDraftBox } from '../src/ui/hooks/use-draft';
import { type Draft, readSaved, savedText } from '../src/ui/model/draft';
import { SAMPLE_IDS } from './helpers';

// 作りかけの保存の、写した元の扱い（BLD-08・09、docs/architecture.md 11.4、3bC-01・3bC-02）。画面での動きは ui/build-save.test.tsx で確かめる。

/** 写した元を調べた回数と、そのうち、初めの状態まで作った区間の数 */
const work = vi.hoisted(() => ({ checks: 0, sections: 0 }));
vi.mock(import('../src/share/experiment'), async (load) => {
  const real = await load();
  const counted: typeof real.checkBuild = (sample, settings) => {
    work.checks += 1;
    const checked = real.checkBuild(sample, settings);
    if (!checked.ok) return checked;
    const { rest } = checked;
    const watched = (function* () {
      for (;;) {
        const step = rest.next();
        if (step.done === true) return step.value;
        work.sections += 1;
        yield;
      }
    })();
    return { ...checked, rest: watched };
  };
  return { ...real, checkBuild: counted, buildEngine: (sample, settings) => ((work.sections += 1), real.buildEngine(sample, settings)) };
});

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  Object.assign(work, { checks: 0, sections: 0 });
  vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value) });
});
const originOf = (sample: Origin['sample'], changes: Partial<Settings> = {}): Origin => ({ sample, settings: { ...settingsOf(sample), ...changes } });

describe('写した元が重いときの保存（3bC-01）', () => {
  it('続けて打っても、元に戻しても、ほかのタブの知らせが届いても、写した元を調べ直さない', () => {
    for (const sample of ['six-1', 'rotary-1'] as const) {
      const origin = originOf(sample, { rpm: 100, throttle: 1 });
      const draft = (text: string): Draft => ({ text, origin });
      const box = createDraftBox(() => {});
      box.enter(() => draft('a'));
      Object.assign(work, { checks: 0, sections: 0 });
      for (const text of ['ab', 'abc', 'abcd']) box.change(draft(text), { kind: 'json' }, 'json');
      box.leave();
      box.undo();
      box.redo();
      box.keep();
      expect([box.read().stored, readSaved([...store.values()][0]!)?.draft.text]).toEqual(['ok', 'abcd']);
      expect({ ...work, checks: work.checks - 1 }).toEqual({ checks: 0, sections: 0 }); // 1 回は、上の行の readSaved()
      store.clear();
    }
  });

  it('保存から始めるときと、あちらを読むときは、すぐ済むところだけを、1 回調べる', () => {
    const saved = (text: string, turn: number): string => savedText({ draft: { text, origin: originOf('six-1', { rpm: 100, throttle: 1 }) }, turn });
    store.set('engine-lens-draft', saved('一', 1));
    const box = createDraftBox(() => {});
    box.enter(() => ({ text: '', origin: originOf('idle-1') }));
    expect([box.read().drafts.now.text, work]).toEqual(['一', { checks: 1, sections: 0 }]);
    store.set('engine-lens-draft', saved('二', 2));
    expect([box.adopt(), box.read().drafts.now.text, work]).toEqual([true, '二', { checks: 2, sections: 0 }]);
  });
});

describe('保存から読んだ写した元で作った URL（3bC-02、SHR-07）', () => {
  it('どの実験と並びの組でも、開ける。選べない並びなら、標準のアイドルにする', () => {
    const { engine } = build('idle-1');
    const kept: string[] = [];
    for (const sample of SAMPLE_IDS) {
      for (const layout of LAYOUT_IDS) {
        const { draft } = readSaved(JSON.stringify({ v: 1, turn: 1, e: sample, set: { layout }, text: '' }))!;
        const written = writeShare({ ...draft.origin, engine, isOwn: true, opening: { state: initialState(engine) }, look: FIRST_LOOK });
        const opened = written.ok ? decodeShare(written.text) : null;
        expect([sample, layout, opened?.ok === true && opened.shared.sample, opened?.ok === true && opened.shared.settings]).toEqual([sample, layout, draft.origin.sample, draft.origin.settings]);
        if (draft.origin.sample === sample && draft.origin.settings.layout === layout && settingsOf(sample).layout !== layout) kept.push(sample);
      }
    }
    // 並びを替えられる実験では、替えたものも残る
    expect([...new Set(kept)]).toEqual(['idle-1', 'twin-1', 'four-1', 'six-1', 'rotary-1']);
    expect(checkBuild('light-flywheel-1', { ...settingsOf('light-flywheel-1'), layout: '4' }).ok).toBe(true); // 組み立てられるので、組み立てだけでは断れない
  });
});
