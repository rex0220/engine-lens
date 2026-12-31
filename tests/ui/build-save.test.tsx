import { act, cleanup, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { settingsOf } from '../../src/share/experiment';
import type { Draft } from '../../src/ui/model/draft';
import { createDraftBox } from '../../src/ui/hooks/use-draft';
import { laidOut, MAX_BYTES } from '../../src/ui/model/json-text';
import { full } from '../definitions';
import { randomNumbers } from '../helpers';
import { arrive, canRun, checks, copySample, enterBuild, json, jsonText, KEY, leave, leaveBuild, notice, openPart, pickFile, rewrite, stored, t, told, type, write } from './build-page';
import { button, choose, press, region, show } from './page';

// 「作る」の、保存・ほかのタブ・ファイル（BLD-08・09、docs/architecture.md 11.4）。Watch Lens のテストを写して直した。

const saved = (): string | null => {
  const written = localStorage.getItem(KEY);
  return written === null ? null : JSON.parse(written).text;
};
const open = (): void => {
  show();
  enterBuild();
};

describe('保存（BLD-08、3bB-06）', () => {
  it('入っただけでは保存せず、変えたら保存する。検査を通らないもの、読めないものも、読み直すと残る', () => {
    open();
    expect(localStorage.getItem(KEY)).toBeNull();
    for (const text of ['{ とちゅう', '{ "name": "足りない" }', '', 'null', laidOut(full('six-1'))]) {
      write(text);
      expect(saved()).toBe(text);
      cleanup();
      open();
      expect([text, jsonText()]).toEqual([text, text]);
    }
  });

  it('自分で写したものは、押したときに保存する。元に戻すと、保存も前のものになる', () => {
    open();
    const first = jsonText();
    copySample('rotary-1');
    expect([JSON.parse(saved()!).rotor, JSON.parse(localStorage.getItem(KEY)!).e]).toEqual([full('rotary-1').rotor, 'rotary-1']);
    press(t.bench.undo);
    expect([saved(), JSON.parse(localStorage.getItem(KEY)!).e]).toEqual([first, 'idle-1']);
    press(t.bench.redo);
    expect(JSON.parse(saved()!).rotor).toBeDefined();
  });

  it('写した元と、その組み替えの値も覚える。開き直しても、「戻す」が出る', () => {
    show();
    choose('light-flywheel-1');
    enterBuild();
    openPart('クランク');
    type('はずみ車の慣性', '1');
    const shown = t.entry.origin(String(full('light-flywheel-1').crankshaft.inertia));
    expect(region(t.contents.title).textContent).toContain(shown);
    cleanup();
    open();
    openPart('クランク');
    expect(region(t.contents.title).textContent).toContain(shown);
  });

  it('保存したものを読めなければ、消さずに知らせ、上書きを押すまで、何も保存しない', () => {
    for (const broken of ['{', '1', '{"v":99}', '']) {
      localStorage.setItem(KEY, broken);
      open();
      expect([broken, stored()?.startsWith(t.stored.unreadable), json().fuel]).toEqual([broken, true, 'gasoline']);
      rewrite((now) => (now.name = '新しい'));
      expect([localStorage.getItem(KEY), stored()?.startsWith(t.stored.unreadable)]).toEqual([broken, true]);
      press(t.stored.overwrite);
      expect([stored(), JSON.parse(saved()!).name, notice(), document.activeElement]).toEqual([null, '新しい', t.stored.kept, region(t.modes.build)]);
      rewrite((now) => (now.name = '次'));
      expect(JSON.parse(saved()!).name).toBe('次');
      cleanup();
    }
  });

  it('書けなければ知らせ、使い続けられる。「動かす」へ行って戻っても、前の保存で消えない（3bR-02）。書けるようになれば、知らせは消える', () => {
    open();
    rewrite((now) => (now.name = '前'));
    const real = localStorage;
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => real.getItem(key),
      setItem: () => {
        throw new DOMException('full', 'QuotaExceededError');
      },
    });
    rewrite((now) => (now.name = '書けない'));
    expect(stored()).toBe(t.stored.failed);
    leaveBuild();
    enterBuild();
    expect([json().name, stored()]).toEqual(['書けない', t.stored.failed]);
    vi.stubGlobal('localStorage', real);
    rewrite((now) => (now.name = '書けた'));
    expect([stored(), JSON.parse(saved()!).name]).toEqual([null, '書けた']);
  });
});

describe('ほかのタブ（BLD-08、3bA-02）', () => {
  const tell = (newValue: string): void => act(() => void dispatchEvent(new StorageEvent('storage', { key: KEY, newValue })));
  /** いまの保存の、名前だけを替えたもの */
  const named = (name: string, turns = 0): string => {
    const now = JSON.parse(localStorage.getItem(KEY)!);
    return JSON.stringify({ ...now, turn: now.turn + turns, text: now.text.replace(/"name": ".*?"/, `"name": "${name}"`) });
  };
  const elsewhere = (name: string): void => {
    const next = named(name);
    localStorage.setItem(KEY, next);
    tell(next);
  };

  it('ほかのタブが書いたら、すぐに知らせ、選ぶまで保存しない。残しても、読んでも、続けられる', () => {
    open();
    rewrite((now) => (now.name = 'わたし'));
    elsewhere('となり');
    expect(stored()).toContain(t.stored.elsewhere);
    rewrite((now) => (now.start.load = 3));
    expect(saved()).toContain('となり');
    press(t.stored.keep);
    expect([JSON.parse(saved()!).name, stored(), notice(), document.activeElement]).toEqual(['わたし', null, t.stored.kept, region(t.modes.build)]);
    elsewhere('となり');
    press(t.stored.adopt);
    expect([notice(), document.activeElement]).toEqual([t.stored.adopted, region(t.modes.build)]);
    expect([json().name, stored()]).toEqual(['となり', null]);
    press(t.bench.undo);
    expect([json().name, JSON.parse(saved()!).name]).toEqual(['わたし', 'わたし']);
  });

  it('こちらで何もしていなくても、知らせる。「動かす」へ行って戻っても、選ぶ前の作りかけが残る（3bR-02）', () => {
    localStorage.setItem(KEY, JSON.stringify({ v: 1, turn: 4, e: 'idle-1', set: {}, text: laidOut(full('idle-1')) }));
    open();
    elsewhere('となり');
    expect(stored()).toContain(t.stored.elsewhere);
    rewrite((now) => (now.name = '選び待ち'));
    leaveBuild();
    enterBuild();
    expect([json().name, stored()?.includes(t.stored.elsewhere)]).toEqual(['選び待ち', true]);
  });

  it('自動で写しただけなら、選ばずに「動かす」へ行って戻ると、保存してあるものになる（3bC-03）', () => {
    open();
    const text = JSON.stringify({ v: 1, turn: 1, e: 'idle-1', set: {}, text: '{ "name": "となり" }' });
    localStorage.setItem(KEY, text);
    tell(text);
    expect([json().name, stored()?.includes(t.stored.elsewhere)]).toEqual([t.copyOf('標準のアイドル'), true]);
    leaveBuild();
    enterBuild();
    expect([json().name, stored(), localStorage.getItem(KEY)]).toEqual(['となり', null, text]);
  });

  it('まだ「作る」に入っていなければ、知らせず、入ったときに読む', () => {
    show();
    const text = JSON.stringify({ v: 1, turn: 1, e: 'idle-1', set: {}, text: '{ "name": "となり" }' });
    localStorage.setItem(KEY, text);
    tell(text);
    expect(told()).toEqual([]);
    enterBuild();
    expect([json().name, stored()]).toEqual(['となり', null]);
  });

  it('知らせが届く前に変えても、ほかのタブの作りかけを失わない。書いた後に届いた知らせも、選べる', () => {
    open();
    rewrite((now) => (now.name = '一'));
    // 書いたことが、知らせより先に見えるブラウザー。番号は同じで、中身が違う
    const two = named('二');
    localStorage.setItem(KEY, two);
    rewrite((now) => (now.name = '三'));
    expect([localStorage.getItem(KEY), stored()?.includes(t.stored.elsewhere), json().name]).toEqual([two, true, '三']);
    tell(two);
    press(t.stored.adopt);
    expect([json().name, localStorage.getItem(KEY), stored()]).toEqual(['二', two, null]);
    // 知らせと一緒に見えるブラウザーでは、上書きした後に知らせが届く
    const four = named('四', 1);
    rewrite((now) => (now.name = '五'));
    expect(saved()).toContain('五');
    tell(four);
    expect(stored()).toContain(t.stored.elsewhere);
    // 保存してあるのは自分のものでも、選ぶまでは書かない。知らせも消さない
    rewrite((now) => (now.name = '五の二'));
    expect([saved()!.includes('五の二'), stored()?.includes(t.stored.elsewhere)]).toEqual([false, true]);
    press(t.stored.adopt);
    expect([json().name, saved()!.includes('四'), stored()]).toEqual(['四', true, null]);
    rewrite((now) => (now.name = '六'));
    expect([saved()!.includes('六'), stored()]).toEqual([true, null]);
  });
});

/**
 * 同じ保存を使う、いくつかのタブ。書いたことの知らせは、deliver するまで、ほかのタブに届かない。
 * 前のものが見えているだけの間（lag）は、書いたことも、知らせが届くまで、ほかのタブから見えない。
 */
function tabsOf(count: number, lag: boolean) {
  interface Writing {
    readonly at: number;
    readonly value: string;
  }
  let [now, written] = [0, 0];
  let kept: Writing | null = null;
  const seen: (Writing | null)[] = Array.from({ length: count }, () => null);
  const letters: Writing[][] = Array.from({ length: count }, () => []);
  const listeners: ((event: StorageEvent) => void)[] = [];
  vi.stubGlobal('localStorage', {
    getItem: () => (lag ? seen[now] : kept)?.value ?? null,
    setItem(_: string, value: string) {
      if ((lag ? seen[now] : kept)?.value === value) return;
      kept = seen[now] = { at: (written += 1), value };
      for (const [tab, waiting] of letters.entries()) if (tab !== now) waiting.push(kept);
    },
  });
  vi.stubGlobal('addEventListener', (_: string, listen: (event: StorageEvent) => void) => void listeners.push(listen));
  const boxes = Array.from({ length: count }, (_, tab) => {
    now = tab;
    const box = createDraftBox(() => {});
    box.listen();
    box.enter(() => draft('初め'));
    return box;
  });
  const textOf = (value: string | undefined): string | null => (value === undefined ? null : JSON.parse(value).text);
  return {
    /** そのタブで行う */
    at(tab: number, act: (box: (typeof boxes)[number]) => void): void {
      now = tab;
      act(boxes[tab]!);
    },
    /** 知らせを 1 つ届ける。無ければ false */
    deliver(tab: number): boolean {
      const letter = letters[tab]!.shift();
      if (letter === undefined) return false;
      now = tab;
      if (letter.at > (seen[tab]?.at ?? 0)) seen[tab] = letter; // 自分がその後に書いたなら、そのまま
      listeners[tab]!(new StorageEvent('storage', { key: KEY, newValue: letter.value }));
      return true;
    },
    saved: (): string | null => textOf(kept?.value),
    /** いま保存してあるものが、何番目に書いたものか */
    written: (): number => kept?.at ?? 0,
    text: (tab: number): string => boxes[tab]!.read().drafts.now.text,
    stopped: (tab: number): boolean => boxes[tab]!.read().stored === 'elsewhere',
  };
}
const IDLE = { sample: 'idle-1', settings: settingsOf('idle-1') } as const;
const draft = (text: string): Draft => ({ text, origin: IDLE });

describe('いくつものタブを、でたらめな順で（BLD-08）', () => {
  const edit = (tabs: ReturnType<typeof tabsOf>, tab: number, text: string): void => tabs.at(tab, (box) => box.change(draft(text), { kind: 'json' }));

  it('読み込んだ後に、それより前の知らせが届いても、前のものには戻らない', () => {
    for (const choice of ['adopt', 'keep'] as const) {
      const tabs = tabsOf(2, false);
      edit(tabs, 0, 'x');
      edit(tabs, 0, 'y');
      edit(tabs, 1, 'b');
      expect([tabs.stopped(1), tabs.saved()]).toEqual([true, 'y']);
      tabs.at(1, (box) => box[choice]());
      const text = choice === 'adopt' ? 'y' : 'b';
      expect([tabs.stopped(1), tabs.text(1), tabs.saved()]).toEqual([false, text, text]);
      while (tabs.deliver(1)) expect([tabs.stopped(1), tabs.saved()]).toEqual([false, text]);
      // 読み込んだだけなら、書いたほうのタブには、何も知らせない
      tabs.deliver(0);
      expect(tabs.stopped(0)).toBe(choice === 'keep');
    }
  });

  it('知らせが届く前に、互いに上書きしても、どちらのタブにも知らせる。何度目でも', () => {
    const tabs = tabsOf(2, true);
    for (const round of [1, 2, 3]) {
      const name = (text: string): string => `${text}${round}`;
      edit(tabs, 0, name('x'));
      for (const text of ['b', 'c', 'd']) edit(tabs, 1, name(text)); // 0 が書いたことは、まだ見えない
      expect(tabs.saved()).toBe(name('d'));
      tabs.deliver(1);
      expect([round, tabs.stopped(1)]).toEqual([round, true]);
      tabs.at(1, (box) => box.adopt());
      expect([tabs.text(1), tabs.saved()]).toEqual([name('x'), name('x')]);
      while (tabs.deliver(0));
      expect([round, tabs.stopped(0), tabs.text(0)]).toEqual([round, true, name('x')]);
      tabs.at(0, (box) => box.adopt());
      while (tabs.deliver(1));
      expect([0, 1].map(tabs.stopped)).toEqual([false, false]);
    }
  });

  it('知らせが全部届けば、保存と違うタブは、必ずそのことを知らせている', () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const lag = seed % 2 === 0;
      const tabs = tabsOf(3, lag);
      const random = randomNumbers(seed);
      const next = (below: number): number => Math.floor(random() * below);
      /** 変えたタブが、終わりに書いたか読み込んだものが、何番目に書いたものか */
      const known = new Map<number, number>();
      for (let i = 0; i < 300; i += 1) {
        const [tab, way] = [next(3), next(8)];
        const stopped = tabs.stopped(tab);
        if (way < 3) {
          edit(tabs, tab, `${tab}-${i}`);
          known.set(tab, tabs.stopped(tab) ? (known.get(tab) ?? 0) : tabs.written());
        } else if (way < 6) tabs.deliver(tab);
        else if (stopped) {
          tabs.at(tab, (box) => box[way === 6 ? 'adopt' : 'keep']());
          known.set(tab, tabs.written());
          // 書いたことがすぐ見えるなら、読み込むのは、いつも保存してあるもの
          if (!lag) expect([seed, i, tabs.text(tab), tabs.stopped(tab)]).toEqual([seed, i, tabs.saved(), false]);
        }
        // 書いたことがすぐ見えるなら、知らせるのは、その後に、ほかのタブが書いたときだけ
        if (!lag && !stopped && tabs.stopped(tab)) expect([seed, i, tabs.written() > (known.get(tab) ?? 0)]).toEqual([seed, i, true]);
      }
      for (const tab of [0, 1, 2]) while (tabs.deliver(tab));
      for (const tab of known.keys()) expect([seed, tab, tabs.stopped(tab) || tabs.text(tab) === tabs.saved()]).toEqual([seed, tab, true]);
    }
  });
});

describe('ファイル（BLD-08、3bB-16）', () => {
  /** 書き出したファイルの、名前と中身 */
  async function written(): Promise<readonly [string, string]> {
    let blob: Blob | null = null;
    let name = '';
    vi.spyOn(URL, 'createObjectURL').mockImplementation((each) => ((blob = each as Blob), 'blob:x'));
    const free = vi.spyOn(URL, 'revokeObjectURL').mockClear().mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      name = this.download;
    });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    press(t.bench.save);
    expect(free).not.toHaveBeenCalled(); // すぐに放すと、書き出しが間に合わないブラウザーがある
    vi.runAllTimers();
    vi.useRealTimers();
    expect(free).toHaveBeenCalledWith('blob:x');
    return [name, await blob!.text()];
  }

  it('書き出して読むと、同じ文字。検査を通らないものも、CRLF も BOM も、そのまま。名前は、エンジンの名前から', async () => {
    open();
    for (const [text, name] of [[laidOut({ ...full('four-1'), name: ' a/b. ' }), 'a-b.json'], ['\uFEFF{\r\n  "name": "x" }', 'x.json'], ['{ こわれ', 'engine-lens.json']] as const) {
      localStorage.setItem(KEY, JSON.stringify({ v: 1, turn: 1, e: 'idle-1', set: {}, text }));
      cleanup();
      open();
      const file = await written();
      expect(file).toEqual([name, text]);
      copySample('idle-1');
      pickFile(new File([file[1]], 'あの.json'));
      await arrive();
      expect([saved(), notice()]).toEqual([text, t.notices.loaded('あの.json')]);
      press(t.bench.undo);
      expect(json().name).toBe('標準のアイドルの写し');
    }
  });

  it('大きすぎるもの、文字でないもの、読めないものは、作りかけを変えず、わけを知らせる', async () => {
    open();
    const before = jsonText();
    const cases: readonly (readonly [File, string])[] = [
      [new File(['x'.repeat(MAX_BYTES + 1)], 'a'), t.notices.large('16.1 KB', '16 KB')],
      [new File([new Uint8Array([0xff, 0xfe, 0x00])], 'b'), t.notices.notText],
      [Object.defineProperty(new File(['{}'], 'c'), 'arrayBuffer', { value: () => Promise.reject(new Error('だめ')) }), t.notices.unreadable],
    ];
    for (const [file, text] of cases) {
      pickFile(file);
      await arrive();
      expect([notice(), jsonText() === before, button(t.bench.undo).disabled]).toEqual([text, true, true]);
    }
    // 読めない JSON は、中身を作りかけにして、行と桁を出す
    pickFile(new File(['x'.repeat(MAX_BYTES)], 'd'));
    await arrive();
    expect([jsonText().length, checks()[0]!.includes(t.check.at(1, 1)), canRun()]).toEqual([MAX_BYTES, true, false]);
  });

  it('同じものを読んだときは、「元に戻す」で戻せるとは言わない', async () => {
    open();
    pickFile(new File([jsonText()], '同じ.json'));
    await arrive();
    expect([notice(), button(t.bench.undo).disabled]).toEqual([t.notices.same('同じ.json'), true]);
    copySample('idle-1');
    expect(notice()).toBe(t.notices.same('標準のアイドル'));
  });

  /** 読み終わる時を、こちらで決めるファイル */
  const slow = (name: string, text = `{ "name": "${name}" }`): { readonly file: File; readonly done: () => Promise<void> } => {
    const file = new File([text], name);
    const whole = file.arrayBuffer();
    let done = (): void => {};
    const gate = new Promise<void>((go) => (done = go));
    Object.defineProperty(file, 'arrayBuffer', { value: () => gate.then(() => whole) });
    return { file, done: () => act(async () => (done(), void (await new Promise((next) => setImmediate(next))))) };
  };

  it('読み終わる前に、作りかけを変えたら、入れずに知らせる（3bD-01）', async () => {
    const theirs = (): void => {
      const { turn, ...now } = JSON.parse(localStorage.getItem(KEY)!);
      const text = JSON.stringify({ ...now, turn: turn + 1, text: '{ "name": "となり" }' });
      localStorage.setItem(KEY, text);
      act(() => void dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: text })));
      press(t.stored.adopt);
    };
    for (const [name, act] of [
      ['打つ', () => (openPart('気筒'), type('行程', '80'))],
      ['写す', () => copySample('rotary-1')],
      ['元に戻す', () => press(t.bench.undo)],
      ['あちらを読む', theirs],
      ['打って、離れる', () => (openPart('気筒'), type('行程', '81'), leaveBuild(), enterBuild())],
    ] as const) {
      open();
      copySample('six-1');
      const { file, done } = slow('c.json');
      pickFile(file);
      act();
      const [text, kept] = [jsonText(), saved()];
      await done();
      // 知らせは、画面を移ると消える
      expect([name, jsonText(), saved(), notice()]).toEqual([name, text, kept, name === '打って、離れる' ? '' : t.notices.passed('c.json')]);
      // もう一度選べば、入る
      pickFile(new File(['{ "name": "c.json" }'], 'c.json'));
      await arrive();
      expect([name, json().name]).toEqual([name, 'c.json']);
      cleanup();
      localStorage.clear();
    }
  });

  it('読み終わる前に、「動かす」へ行って戻り、ほかのタブの保存が出たら、入れない（3bS-01）', async () => {
    open();
    const { file, done } = slow('c.json');
    pickFile(file);
    localStorage.setItem(KEY, JSON.stringify({ v: 1, turn: 3, e: 'idle-1', set: {}, text: '{ "name": "となり" }' }));
    leaveBuild();
    enterBuild();
    const kept = localStorage.getItem(KEY);
    await done();
    expect([json().name, localStorage.getItem(KEY), button(t.bench.undo).disabled]).toEqual(['となり', kept, true]);
  });

  it('読み終わる前に、部品を替えたり、書きかけの文字を捨てたり、打って元に戻したりしただけなら、入る。読めないファイルは、変えた後でも、そのわけを書く', async () => {
    open();
    const one = slow('a.json');
    pickFile(one.file);
    openPart('気筒');
    type('行程', '8.');
    leave();
    type('行程', '80');
    leave();
    press(t.bench.undo);
    await one.done();
    expect([json().name, notice()]).toEqual(['a.json', t.notices.loaded('a.json')]);
    const large = slow('大.json', ' '.repeat(MAX_BYTES + 1));
    pickFile(large.file);
    copySample('idle-1');
    await large.done();
    expect(notice()).toContain(t.notices.large('', '').split('（')[0]!);
  });

  it('続けて選んだら、読み終わる順にかかわらず、終わりに選んだものになる。「動かす」へ移っていても入る', async () => {
    open();
    const [first, second] = [slow('a.json'), slow('b.json')];
    pickFile(first.file);
    pickFile(second.file);
    await second.done();
    await first.done();
    expect(json().name).toBe('b.json');
    const third = slow('c.json');
    pickFile(third.file);
    leaveBuild();
    await third.done();
    enterBuild();
    expect(json().name).toBe('c.json');
  });

  it('ファイルを選ぶボタンは、隠した欄を開く。選んだ後は空にして、同じファイルを続けて選べる', () => {
    open();
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    const clicked = vi.spyOn(input, 'click');
    press(t.bench.load);
    expect([clicked.mock.calls.length, input.getAttribute('aria-hidden'), input.tabIndex]).toEqual([1, 'true', -1]);
    fireEvent.change(input, { target: { value: '' } });
    expect(input.value).toBe('');
    leave();
  });
});
