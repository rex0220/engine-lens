import { cleanup, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { button, choose, history, meter, pass, press, region, select, settle, show, slide, slider } from './page';
import { frame } from './setup';

const KEY = 'engine-lens-language';
const story = (name = '解説'): string => region(name).textContent;
const heading = (name = '解説'): string => within(region(name)).getByRole('heading').textContent;
const pressed = (): readonly (string | null)[] => ['日本語', 'English'].map((name) => button(name).getAttribute('aria-pressed'));
/** 読み直す */
const reload = (): void => {
  cleanup();
  show();
};

describe('言語の切り替え（UI-04・UI-10）', () => {
  it('「JA」「EN」は、「日本語」「English」と、その言語で読み上げられる', () => {
    show();
    expect(['日本語', 'English'].map((name) => [button(name).textContent, button(name).lang])).toEqual([['JA', 'ja'], ['EN', 'en']]);
    expect(within(screen.getByRole('group', { name: '言語' })).getAllByRole('button')).toHaveLength(2);
    expect(pressed()).toEqual(['true', 'false']);
  });

  it('替えると、画面のすべての文が替わる。ページの言語も替わる', () => {
    show();
    press('English');
    expect([document.documentElement.lang, pressed()]).toEqual(['en', ['false', 'true']]);
    const labels = [...document.querySelectorAll('[aria-label],[title],[aria-valuetext]')].flatMap((each) => ['aria-label', 'title', 'aria-valuetext'].map((name) => each.getAttribute(name) ?? ''));
    const words = [document.body.textContent, ...labels].join('\n').replaceAll('日本語', '');
    expect(words).not.toMatch(/[ぁ-んァ-ヶ一-龠]/);
    expect(heading('What is happening')).toBe('Start (0°)');
    press('日本語');
    expect([document.documentElement.lang, heading()]).toEqual(['ja', '始まり（0°）']);
  });

  it('初めは、ブラウザーの言語に合わせる。選んだ言語は、読み直しても残る', () => {
    vi.mocked(vi.spyOn(navigator, 'language', 'get')).mockReturnValue('fr-FR');
    show();
    expect([heading('What is happening'), localStorage.getItem(KEY)]).toEqual(['Start (0°)', null]);
    press('日本語');
    expect(localStorage.getItem(KEY)).toBe('ja');
    reload();
    expect(heading()).toBe('始まり（0°）');
    localStorage.setItem(KEY, 'xx'); // 知らない言語なら、ブラウザーの言語に戻る
    reload();
    expect(heading('What is happening')).toBe('Start (0°)');
  });

  it('localStorage が使えなくても、覚えないだけで動く', () => {
    const refuse = (): never => {
      throw new DOMException('使えません', 'SecurityError');
    };
    vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse });
    show();
    press('English');
    expect(heading('What is happening')).toBe('Start (0°)');
    reload();
    expect(heading()).toBe('始まり（0°）');
  });

  it('替えても、記録・再生・見え方・つまみの値は変わらない。`Run` も続く', () => {
    /** 同じ操作をして、途中で言語を替えるかどうかだけを変える */
    const play = (languages: readonly string[]): readonly unknown[] => {
      show();
      choose('light-flywheel-1');
      press('波形');
      press('▶ Run');
      pass(40);
      slide('負荷', 2);
      let turn = 0;
      for (let count = 0; count < 200; count += 1) {
        if (count % 9 === 0 && languages.length > 0) press(languages[turn++ % languages.length]!);
        frame();
      }
      if (languages.length > 0) press('日本語');
      const isRunning = screen.queryByRole('button', { name: '⏸ Pause' }) !== null;
      // 動いている間の文字は毎秒 10 回しか書き直さないので、止めてから比べる
      press('⏸ Pause');
      settle();
      const result = [history(), meter('角度'), meter('回転数'), slider('負荷').value, button('波形').getAttribute('aria-pressed'), isRunning, story()];
      cleanup();
      localStorage.clear();
      return result;
    };
    const usual = play([]);
    expect(usual.slice(3, 6)).toEqual(['2', 'true', true]);
    expect(play(['English', '日本語'])).toEqual(usual);
  });

  it('同じ解説を、替えた言語で書き直す。実験の名前も替わる', () => {
    show();
    choose('light-flywheel-1');
    press('次の行程');
    press('次の行程');
    settle();
    expect(story()).toContain('圧縮行程の初めに 4.3 J あった勢いは、');
    press('English');
    expect(heading('What is happening')).toBe('Cycle 1, reversed during compression (315° → 327.8°)');
    expect(story('What is happening')).toContain('The moving parts had 4.3 J at the start of the compression stroke.');
    select(/^Experiment/, 'early-spark-1');
    expect(screen.getByRole('option', { name: 'Spark too early', selected: true })).toBeDefined();
  });
});

describe('解説の欄（UI-04）', () => {
  it('見出しは解説の見出しになり、できごとは最後の行に並ぶ', () => {
    show();
    for (let i = 0; i < 24; i += 1) press('Step ▶');
    expect(heading()).toBe('1 サイクル目の圧縮行程・燃焼中（345° → 360°）');
    const lines = [...region('解説').querySelectorAll('p')].map(({ textContent }) => textContent);
    expect(lines).toHaveLength(4);
    expect([lines[0], lines[3]]).toEqual(['350° で点火しました。6.5 ms かけて燃えます。', 'できごと: 360° 上死点']);
    // 進めないわけのほかは、読み上げで知らせない
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('止まったわけは、いちばん上に出し、1 回だけ書く', () => {
    show();
    choose('light-flywheel-1');
    press('▶ Run');
    settle();
    const reason = screen.getByRole('status').textContent;
    expect(reason).toMatch(/^止まっています。/);
    expect(story().split(reason)).toHaveLength(2);
  });

  it('まとめて進めている間は、進んだサイクルの数だけを出す', () => {
    show();
    press('10 サイクル');
    expect(heading()).toBe('解説');
    expect(story()).toBe('解説まとめて進めています: 0 / 10 サイクル');
    settle();
    expect(heading()).toBe('10 サイクル目の排気行程（705° → 720°）');
  });

  it('`Run` の間も、時間がたてば解説が替わる', () => {
    show();
    press('▶ Run');
    const seen = new Set<string>();
    for (let i = 0; i < 400; i += 1) {
      frame();
      seen.add(heading());
    }
    // 止めて、始めへ戻してから動かし直すと、前の `Run` の解説は残らない
    press('⏸ Pause');
    slide('履歴', 0);
    press('▶ Run');
    expect(heading()).toBe('始まり（0°）');
    expect([...seen].slice(0, 4)).toEqual(['始まり（0°）', '1 サイクル目の吸気行程', '1 サイクル目の圧縮行程', '1 サイクル目の膨張行程']);
  });
});
