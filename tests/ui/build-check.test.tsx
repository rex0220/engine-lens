import { act, cleanup } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { initialState, parseEngine } from '../../src/engine';
import { SAMPLE_IDS } from '../../src/samples';
import { BUILD_TEXTS } from '../../src/text';
import { createChecker } from '../../src/ui/hooks/use-check';
import { laidOut, MAX_BYTES } from '../../src/ui/model/json-text';
import { extreme, full, KINDS, pathsIn, put, randomDefinition } from '../definitions';
import { type Json, picker, randomNumbers } from '../helpers';
import { canRun, copySample, enterBuild, KEY, leaveBuild, rewrite, run, t, told, withTimers, verdict, volumes, wait, write } from './build-page';
import { button, press, region, show } from './page';
import { frame, isBooked, setCost } from './setup';

// 描画の合間に進める検査（AD-66、BLD-09、docs/architecture.md 11.4）。

withTimers();
/** 「調べています」の読み上げ */
const slow = (): string => region(t.modes.build).querySelectorAll('[role="status"]')[1]!.textContent;
/** 初めの状態を作るのに、区間の多い定義 */
const heavy = (name: string): Json => ({ ...full('six-1'), name });
/** 検査が終わるまで、描画を進める。描いた回数 */
function finish(): number {
  let count = 0;
  for (; isBooked(); count += 1) {
    if (count > 3000) throw new Error('検査が終わりません');
    frame();
  }
  return count;
}

describe('検査を、描画の合間に進める（AD-66）', () => {
  it('分けて進めても、続けて行ったものと、初めの状態がビットまで同じ。15 の実験と、でたらめな定義で', () => {
    const next = randomNumbers(66);
    const checker = createChecker();
    let split = 0;
    for (const json of [...SAMPLE_IDS.map(full), ...KINDS.map((kind) => randomDefinition(kind, next))]) {
      setCost(7); // 時刻を読むたびに 7 ミリ秒たつので、2 区間ずつに分かれる
      checker.check(laidOut(json));
      if (finish() > 1) split += 1;
      setCost(0);
      const { engine, findings, isWorking } = checker.read();
      const parsed = parseEngine(json);
      expect([json.name, isWorking, findings.found]).toEqual([json.name, false, parsed.ok ? [] : parsed.diagnostics]);
      if (parsed.ok) expect(JSON.stringify(initialState(engine!))).toBe(JSON.stringify(initialState(parsed.engine)));
    }
    expect(split).toBeGreaterThan(3);
  });

  it('1 回の描画で使うのは、12 ミリ秒と、始めた 1 区間まで。その間は、別の描画を挟まない', () => {
    const checker = createChecker();
    setCost(5);
    checker.check(laidOut(heavy('重い')));
    const booked = vi.fn<(draw: FrameRequestCallback) => void>();
    const real = requestAnimationFrame;
    vi.stubGlobal('requestAnimationFrame', (draw: FrameRequestCallback) => (booked(draw), real(draw)));
    for (let i = 0; i < 5; i += 1) {
      booked.mockClear();
      const began = performance.now();
      frame(0);
      expect(performance.now() - began).toBeLessThanOrEqual(12 + 5 * 6);
      expect(booked).toHaveBeenCalledTimes(1);
    }
  });

  it('終わるまで「動かす」は押せない。0.2 秒より長ければ「調べています」と出す。図と検査の欄は、前のまま', () => {
    show();
    enterBuild();
    const before = volumes();
    wait(1000);
    setCost(7);
    copySample('six-1');
    expect([canRun(), volumes(), verdict(), slow()]).toEqual([false, before, t.check.ok, '']);
    for (let i = 0; i < 40 && slow() === ''; i += 1) frame(20);
    expect([canRun(), verdict(), slow()]).toEqual([false, t.check.working, t.check.working]);
    finish();
    expect([canRun(), verdict(), slow(), volumes().includes('合計')]).toEqual([true, t.check.ok, '', true]);
  });

  it('途中で変えたら、前の検査は捨てる。古い定義では動かせない', () => {
    show();
    enterBuild();
    setCost(7);
    copySample('six-1');
    frame();
    setCost(0);
    rewrite((now) => Object.assign(now, { intake: 3 }));
    for (let i = 0; i < 200; i += 1) frame();
    expect([canRun(), isBooked(), verdict()]).toEqual([false, false, 'エラー 1 件']);
    // 遅いものを続けて替える。終わったときに動くのは、終わりのもの
    const checker = createChecker();
    setCost(7);
    for (const name of ['一', '二', '三']) {
      checker.check(laidOut(heavy(name)));
      frame();
      expect(checker.read().engine).toBeNull();
    }
    const seen = new Set<string>();
    checker.subscribe(() => void seen.add(checker.read().engine?.definition.name ?? ''));
    finish();
    expect([checker.read().engine?.definition.name, [...seen].filter((name) => name !== '')]).toEqual(['三', ['三']]);
  });

  it('検査の途中で「動かす」へ戻っても、終わる。戻ってくると、動かせる', () => {
    show();
    enterBuild();
    setCost(7);
    copySample('six-1');
    frame();
    leaveBuild();
    finish();
    enterBuild();
    expect(canRun()).toBe(true);
    setCost(0);
    run();
    expect(button('▶ Run').disabled).toBe(false);
  });

  it('終わりまで進めてから断るものは、わけを出し、図は前のまま', () => {
    show();
    enterBuild();
    const before = volumes();
    write(laidOut(extreme()));
    finish();
    expect([canRun(), verdict(), volumes(), region(t.check.title).textContent.includes('初めの状態を計算できません')]).toEqual([false, '未対応 1 件', before, true]);
    expect(region(t.figure.title).textContent).toContain(t.figure.stale);
  });
});

describe('でたらめな作りかけ（BLD-09）', () => {
  /** 定義のどこかを、でたらめに壊す */
  function broken(next: () => number): string {
    const pick = picker(next);
    const one = <T,>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T;
    let json = full(one(SAMPLE_IDS));
    for (let n = Math.floor(next() * 4); n > 0; n -= 1) json = put(json, one(pathsIn(json, true).slice(1)) as (string | number)[], one([null, [], {}, 3, '70', true, Infinity, -1, '', [1], undefined, pick(0.001, 1e6)]));
    const text = laidOut(json).replaceAll('undefined', 'null');
    if (next() < 0.7) return text;
    const at = Math.floor(next() * text.length);
    return text.slice(0, at) + one(['{', '}', '"', ',', '__proto__', '\\', '1e999', '\n', '```', '\uFEFF', '\uD800']) + text.slice(at + Math.floor(next() * 4));
  }

  it('何を書いても、例外が出ず、検査が終わる。どの部品の欄を開いても、同じ。日本語でも英語でも', () => {
    show();
    enterBuild();
    const next = randomNumbers(909);
    let ran = 0;
    for (let i = 0; i < 160; i += 1) {
      const language = i % 2 === 0 ? 'ja' : 'en';
      const own = BUILD_TEXTS[language];
      press(language === 'ja' ? '日本語' : 'English');
      press(own.contents.json);
      write2(own.json.label, broken(next));
      finish();
      press(own.contents.parts);
      const group = document.querySelector(`[aria-label="${own.contents.choose}"]`);
      for (const each of group?.querySelectorAll('button') ?? []) act(() => each.click());
      expect(document.body.textContent).not.toMatch(/undefined|NaN|\[object/);
      if (!button(own.bench.run).disabled) ran += 1;
    }
    expect(ran).toBeGreaterThan(3);
  });

  it('保存に何が入っていても、入って、写し直せる', () => {
    const next = randomNumbers(38);
    for (let i = 0; i < 12; i += 1) {
      localStorage.setItem(KEY, i % 3 === 0 ? broken(next) : JSON.stringify({ v: 1, turn: i, e: ['idle-1', 'none', 3][i % 3], set: { ratio: i, layout: 'x' }, text: i % 2 === 0 ? broken(next) : 'x'.repeat(MAX_BYTES * 2) }));
      show();
      enterBuild();
      finish();
      copySample('rotary-1');
      expect(canRun()).toBe(true);
      expect(told().join()).toContain('写しました');
      cleanup();
    }
  });
});

/** ほかの言語の画面でも書けるように、名前を渡して JSON の欄に書く */
function write2(label: string, text: string): void {
  const input = document.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${label}"]`)!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, text);
    input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
  });
}
