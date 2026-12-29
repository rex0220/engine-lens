import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { type Engine, initialState, inspect, shake, type State, trace } from '../../src/engine';
import { sampleEngine } from '../../src/share/experiment';
import { type Language, TEXTS, textFor } from '../../src/text';
import { degrees, force, pressure } from '../../src/text/format';
import { createPlayer } from '../../src/ui/model/player';
import { createRecent } from '../../src/ui/model/recent';
import { PvChart } from '../../src/ui/panels/PvChart';
import { RotaryFigure } from '../../src/ui/panels/RotaryFigure';
import { engineOf, rotary, ROTARY, withState } from '../helpers';
import { button, choose, figure, history, meter, part, pass, press, region, select, settle, show, slide } from './page';

// ロータリーの図と、部屋を選ぶこと（UI-11・20・21、docs/architecture.md 10.5・10.9）。組み替えは rotary-rebuild.test.tsx、形の計算は ../rotary-view.test.ts。

const ROW = /^行程の一覧/;
const LETTERS = ['A', 'B', 'C'] as const;
const sampleRotary = sampleEngine(ROTARY);
const chosen = (): string | undefined => screen.getAllByRole('button', { name: /^[A-C] 室$/ }).find((each) => each.getAttribute('aria-pressed') === 'true')?.textContent;
const figures = (): string[] => screen.getAllByRole('region').map((each) => each.getAttribute('aria-label')!).filter((name) => /^(断面図|波形|並び|行程の一覧|PV 線図)$/.test(name));
const names = (of: Element = figure()): string[] => [...of.querySelectorAll('[data-part="room-name"]')].map(({ textContent }) => textContent);
/** 同じ実験を、画面を使わずに進めた状態 */
function stateOf(steps: number): State {
  const player = createPlayer(sampleRotary);
  for (let i = 0; i < steps; i += 1) player.step();
  return player.record.state;
}
const stepTo = (steps: number): void => {
  for (let i = 0; i < steps; i += 1) press('Step ▶');
  settle();
};

describe('部屋を選ぶ（UI-11・20・21）', () => {
  it('ボタンは「部屋 A B C」。4 つ目の図は「行程の一覧」。標準と違う値は、並びだけ', () => {
    show();
    choose(ROTARY);
    expect(within(screen.getByRole('group', { name: '部屋' })).getAllByRole('button').map(({ textContent }) => textContent)).toEqual([...LETTERS]);
    expect([chosen(), figures(), screen.queryByRole('group', { name: '気筒' })]).toEqual(['A', ['断面図', '波形', '行程の一覧', 'PV 線図'], null]);
    expect(region('標準と違う値').textContent).toBe('標準と違う値: 気筒の並び ロータリー（標準 1 気筒） 戻して始めから');
    // ピストンに戻すと、いままでの名前に戻る
    choose('twin-1');
    expect([figures(), screen.getByRole('group', { name: '気筒' }).textContent]).toEqual([['断面図', '波形', '並び', 'PV 線図'], '12']);
  });

  it('ボタン・断面図の部屋・その文字・その名前・一覧の行の、どれを押しても選べる。計測・波形・PV 線図・図の印が、その部屋になる', () => {
    show();
    choose(ROTARY);
    stepTo(20);
    const state = stateOf(20);
    const ways: readonly ((room: number) => Element)[] = [
      (room) => button(`${LETTERS[room]} 室`),
      (room) => figure().querySelector(`[data-room="${room + 1}"]`)!,
      (room) => figure().querySelectorAll('[data-part="letter"]')[room]!,
      (room) => figure().querySelector(`[data-name="${room + 1}"] text`)!,
      (room) => figure(ROW).querySelector(`[data-row="${room + 1}"]`)!, // 小さい一覧でも選べる
    ];
    const lines = new Set<string>();
    for (const [k, way] of ways.entries()) for (const room of [1, 2, 0]) {
      fireEvent.click(way(room));
      const letter = LETTERS[room]!;
      expect([k, chosen()]).toEqual([k, letter]);
      const reading = inspect(sampleRotary, state, room);
      expect([meter(`${letter} 室の角度`), meter(`${letter} 室の圧力`)]).toEqual([degrees((300 - room * 360 + 1080) % 1080), pressure(reading.pressure)]);
      expect([screen.getByRole('img', { name: /^PV 線図/ }).getAttribute('aria-label'), figure(/^波形/).getAttribute('aria-label')]).toEqual([`PV 線図: ${letter} 室`, '波形: 正味トルク']); // 正味トルクは、3 室の合計
      expect(part('chosen')!.getAttribute('d')).toBe(figure().querySelector(`[data-room="${room + 1}"]`)!.getAttribute('d'));
      expect([1, 2, 3].map((each) => figure().querySelector(`[data-room="${each}"]`)!.getAttribute('opacity'))).toEqual([0, 1, 2].map((each) => (each === room ? '0.9' : '0.55')));
      lines.add(part('near', /^PV 線図/)!.innerHTML);
    }
    expect([lines.size, history()]).toEqual([3, '20 / 20']);
    // `Run` の間に替えても、止まらない
    press('▶ Run');
    pass(3);
    press('B 室');
    pass(3);
    expect([button('⏸ Pause').disabled, chosen()]).toEqual([false, 'B']);
  });

  it('「次の行程」は、選んだ部屋の 270° の境目まで。10 サイクルは 10,800°（STP-16）', () => {
    show();
    choose(ROTARY);
    press('B 室');
    expect(meter('B 室の角度')).toBe('720°');
    press('次の行程');
    settle();
    expect([meter('B 室の角度'), history()]).toEqual(['810°', '6 / 6']);
    press('次の行程');
    settle();
    expect([meter('B 室の角度'), history()]).toEqual(['0°', '24 / 24']);
    press('10 サイクル');
    settle();
    expect([meter('B 室の角度'), history()]).toEqual(['0°', '744 / 744']);
  }, 30_000);
});

describe('断面図（UI-20、10.5）', () => {
  it('3 つの部屋に、文字と行程の名前が付く。読み上げの名前にも、3 室とも、燃えていることまで書く', () => {
    show();
    choose(ROTARY);
    let burned = 0;
    for (const count of [0, 12, 24, 1, 23]) {
      stepTo(count);
      const steps = Number(history().split(' / ')[0]);
      const read = [0, 1, 2].map((room) => inspect(sampleRotary, stateOf(steps), room));
      expect(names()).toEqual(read.map(({ stroke }, i) => `${LETTERS[i]} ${TEXTS.ja.strokes[stroke]}`));
      expect([...figure().querySelectorAll('[data-part="letter"]')].map(({ textContent }) => textContent)).toEqual([...LETTERS]);
      expect(figure().getAttribute('aria-label')).toBe(`断面図: ${read.map(({ stroke, burning }, i) => `${LETTERS[i]} 室は${TEXTS.ja.strokes[stroke]}${burning ? '、燃焼中' : ''}。`).join('')}`);
      read.forEach(({ burning }, i) => {
        expect(figure().querySelector(`[data-name="${i + 1}"] [data-part="burning"]`) !== null, `${steps} ${i}`).toBe(burning);
        expect(figure().querySelector(`[data-room="${i + 1}"]`)!.getAttribute('fill') === 'var(--color-burning)').toBe(burning);
        burned += Number(burning);
      });
    }
    expect(burned).toBeGreaterThan(1);
  });

  it('火花は、どの部屋に火が付いた区間でも出る。その区間を過ぎれば消える', () => {
    show();
    choose(ROTARY);
    const seen: number[] = [];
    for (let i = 1; i <= 72; i += 1) {
      stepTo(1);
      if (part('spark') !== null) seen.push(i);
    }
    // 170°（C 室）、530°（A 室）、890°（B 室）
    expect(seen).toEqual([12, 36, 60]);
  });

  it('隠れた吸気口の縁は、ローターの形で切り抜いた点線。見えている縁は実線で、同じ形', () => {
    show();
    choose(ROTARY);
    const [hidden, port, rotor] = [part('hidden-port')!, part('intake-port')!, part('rotor')!];
    expect([hidden.getAttribute('d'), hidden.getAttribute('stroke-dasharray'), port.getAttribute('stroke-dasharray')]).toEqual([port.getAttribute('d'), '2.4 2.4', null]);
    const id = /^url\(#(.+)\)$/.exec(hidden.getAttribute('clip-path')!)![1]!;
    expect(document.getElementById(id)!.querySelector('path')!.getAttribute('d')).toBe(rotor.getAttribute('d'));
    const all = [...figure().querySelectorAll('*')];
    // 口、ローター、点線の順に重ねる
    expect([port, rotor, hidden].map((each) => all.indexOf(each))).toEqual([port, rotor, hidden].map((each) => all.indexOf(each)).sort((a, b) => a - b));
    // 部屋より上に描くものは、押す操作を受けない
    expect(hidden.closest('[pointer-events="none"]')).not.toBeNull();
    expect(region('断面図').textContent).toContain(TEXTS.ja.rotary.note);
  });

  it('台を揺らす力は、振動の欄を開いている間だけ。おもり 100% では 0 N で、矢印は出ない（PHY-19）', () => {
    show();
    choose(ROTARY);
    stepTo(4);
    expect([part('shake'), part('shake-size')]).toEqual([null, null]);
    press('振動');
    expect([part('shake'), part('shake-size')!.textContent]).toEqual([null, force(0)]);
    press('組み替え');
    fireEvent.change(within(region('値の欄')).getByRole('textbox', { name: '釣り合いおもり' }), { target: { value: '0' } });
    press('この値で、始めからやり直す');
    stepTo(4);
    press('振動');
    const engine = engineOf(rotary((json) => (json.balancer.counterweight = 0)));
    const player = createPlayer(engine);
    for (let i = 0; i < 4; i += 1) player.step();
    const { vertical, horizontal } = shake(engine, player.record.state);
    expect([part('shake-size')!.textContent, part('shake')!.getAttribute('transform')]).toEqual([force(Math.hypot(vertical, horizontal)), `rotate(${(Math.atan2(horizontal, vertical) * 180) / Math.PI})`]);
  });

  it('点火を切ると、火花も炎も出ない。進角を変えると、一覧の点火の角度が変わる', () => {
    show();
    choose(ROTARY);
    press('行程の一覧');
    const items = (): string[] => within(region('行程の一覧')).getAllByRole('listitem').map(({ textContent }) => textContent);
    expect(items()).toEqual(['A 室: 吸気行程、部屋の角度 0°、点火は出力軸の 530°', 'B 室: 膨張行程、部屋の角度 720°、点火は出力軸の 890°', 'C 室: 圧縮行程、部屋の角度 360°、点火は出力軸の 170°']);
    slide('進角', 30);
    settle();
    expect(items().map((each) => each.split('の ')[1])).toEqual(['510°', '870°', '150°']);
    screen.getByRole('checkbox').click();
    settle();
    expect(items()[2]).toBe('C 室: 圧縮行程、部屋の角度 360°');
    stepTo(13);
    expect([part('spark'), part('burning')]).toEqual([null, null]);
  });
});

/** 断面図だけを、好きな状態と大きさで描く */
function draw(engine: Engine, state: State, { language = 'ja', size = { width: 598, height: 407 }, isSmall = false, strongest = null }: { language?: Language; size?: { width: number; height: number }; isSmall?: boolean; strongest?: number | null } = {}): SVGSVGElement {
  const { container } = render(<RotaryFigure engine={engine} shown={{ position: 0, state, events: [], elapsed: null }} cylinder={0} onChoose={() => {}} size={size} isSmall={isSmall} strongest={strongest} text={textFor(language, engine)} />);
  return container.querySelector('svg')!;
}

describe('断面図の、細かな場面（3aB-03・3aR-03、10.5）', () => {
  const from = stateOf(35);
  const points = trace(sampleRotary, from)!.points;
  const at530 = points.find(({ state }) => state.angle === 530)!.state;

  it.each([['ja', { width: 598, height: 407 }], ['en', { width: 598, height: 407 }], ['ja', { width: 282, height: 141 }], ['en', { width: 282, height: 87 }]] as const)('%s %o: 530° は圧縮と炎、540° からは膨張と炎。文字は図の中', (language, size) => {
    const { strokes, rotary: { shortStrokes } } = TEXTS[language];
    const scenes = [[from, 'compression', false], [at530, 'compression', true], [stateOf(36), 'expansion', true], [stateOf(37), 'expansion', true]] as const;
    for (const [state, stroke, isBurning] of scenes) {
      const svg = draw(sampleRotary, state, { language, size });
      expect([`A ${strokes[stroke]}`, `A ${shortStrokes[stroke]}`]).toContain(names(svg)[0]);
      expect([svg.querySelector('[data-name="1"] [data-part="burning"]') !== null, svg.getAttribute('aria-label')!.includes(language === 'ja' ? '燃焼中' : 'burning')]).toEqual([isBurning, isBurning]);
      for (const text of svg.querySelectorAll('[data-part="room-name"], [data-part="port-name"]')) {
        const [x, y] = [Number(text.getAttribute('x')), Number(text.getAttribute('y'))];
        expect([x >= 0 && x <= size.width, y >= 9 && y <= size.height], text.textContent).toEqual([true, true]);
      }
    }
  });

  it('小さい図には、A・B・C と色だけ。行程の名前も、口の名前も、力の大きさも書かない', () => {
    const svg = draw(sampleRotary, stateOf(36), { isSmall: true, size: { width: 195, height: 142 }, strongest: 10 });
    expect([...svg.querySelectorAll('text')].map(({ textContent }) => textContent)).toEqual([...LETTERS]);
    expect(svg.querySelector('[data-room="1"]')!.getAttribute('fill')).toBe('var(--color-burning)');
    expect(svg.getAttribute('aria-label')).toContain('A 室は膨張、燃焼中。');
  });

  it('回る向きの矢印は、逆転すると反対を向き、速さ 0 では消える。「逆転」「速さ 0」「停止」を文字でも書く（5.7）', () => {
    const start = initialState(sampleRotary);
    const seen = [100, -100, 0].map((omega) => {
      const svg = draw(sampleRotary, withState(start, { omega }));
      return [svg.querySelector('[data-part="arrow"]')?.getAttribute('d') ?? null, svg.querySelector('[data-part="turning"]')?.textContent ?? null] as const;
    });
    expect(seen.map(([, word]) => word)).toEqual([null, TEXTS.ja.cutaway.reversed, inspect(sampleRotary, withState(start, { omega: 0 })).stopped ? TEXTS.ja.cutaway.stopped : TEXTS.ja.cutaway.still]);
    expect([seen[0]![0] !== null, seen[1]![0] !== null, seen[0]![0] !== seen[1]![0], seen[2]![0]]).toEqual([true, true, true, null]);
    // 負荷で止まっているとき
    const held = withState(start, { omega: 0, controls: { ...start.controls, load: 1000 } });
    expect(draw(sampleRotary, held).querySelector('[data-part="turning"]')!.textContent).toBe(TEXTS.ja.cutaway.stopped);
  });
});

describe('波形と PV 線図（UI-21）', () => {
  it('波形は、選んだ部屋の 0〜1,080°。行程の帯は 270° ずつで、目盛りは境目。ポートの棒があり、合計に部屋のトルクを重ねる', () => {
    show();
    choose(ROTARY);
    stepTo(10);
    press('波形');
    const wave = figure(/^波形/);
    const written = [...wave.querySelectorAll('text')].map(({ textContent }) => textContent);
    for (const word of ['0°', '270°', '540°', '810°', '1,080°', '吸気口', '排気口', '点火', '吸気', '圧縮', '膨張', '排気']) expect(written).toContain(word);
    expect(written).not.toContain('720°');
    expect(part('own', /^波形/)!.querySelector('path')!.getAttribute('d')).toMatch(/^M/);
    expect(region('波形').textContent).toContain('濃い線は直近の 1,080°、薄い線はその前の 1,080°。');
    expect(region('波形').textContent).toContain('細い青の線は、A 室のガスのトルクです。');
    press('C 室');
    select('波形の縦軸', 'pressure');
    expect(figure(/^波形/).getAttribute('aria-label')).toBe('波形: C 室、圧力');
  });

  it.each([[4, 46.5], [10, 46.5], [14, 46.5], [10, 15], [10, 200]])('圧縮比 %d・幅 %d mm: 目盛りに、1 サイクルの全部の点が入る', (compressionRatio, width) => {
    const engine = engineOf(rotary((json) => {
      Object.assign(json.rotor, { compressionRatio, width });
      const share = width / 46.5;
      Object.assign(json.intake, { area: 252 * share, throttleArea: 25 * share });
      json.exhaust.area = 252 * share;
    }));
    const player = createPlayer(engine);
    for (let i = 0; i < 72; i += 1) player.step();
    player.seek(player.latest);
    const size = { width: 480, height: 360 };
    for (const room of [0, 1, 2]) {
      const { container, unmount } = render(<PvChart engine={engine} shown={player.shown} span={createRecent(player).at(player.latest, room)} cylinder={room} size={size} isSmall={false} text={textFor('ja', engine)} />);
      const xs = [...container.querySelectorAll('[data-part="near"] path, [data-part="far"] path')].flatMap((path) => [...path.getAttribute('d')!.matchAll(/[ML](\S+) /g)].map(([, x]) => Number(x)));
      expect(xs.length).toBeGreaterThan(300);
      expect([Math.max(...xs) <= size.width - 14 + 0.05, Math.max(...xs) > (size.width - 14) / 2, Math.min(...xs) > 0]).toEqual([true, true, true]);
      unmount();
    }
  });
});

describe('英語と、値が壊れないこと（GEN-05、UI-05）', () => {
  it('英語では「Chamber A」「Strokes」。図と計測に、気筒の言葉が出ない', () => {
    show();
    choose(ROTARY);
    press('English');
    expect(within(screen.getByRole('group', { name: 'Chamber' })).getAllByRole('button').map((each) => each.getAttribute('aria-label') ?? each.textContent)).toEqual(['Chamber A', 'Chamber B', 'Chamber C']);
    const cutaway = figure(/^Cutaway/);
    expect(cutaway.getAttribute('aria-label')).toBe('Cutaway: Chamber A: Intake. Chamber B: Expansion. Chamber C: Compression.');
    for (const name of ['Cutaway', 'Strokes', 'Waveform', 'PV diagram']) {
      press(name);
      expect(region(name).textContent, name).not.toMatch(/cylinder|piston|crank|valve/i);
    }
    expect(region('Meters').textContent).toMatch(/Ch\. A angle.*Ch\. A pressure.*Ch\. A temp\./);
  });

  it('どの図と部屋と値の欄でも、動かしている間に NaN や無限大が出ない', () => {
    show();
    choose(ROTARY);
    const check = (): void => expect(document.body.innerHTML).not.toMatch(/NaN|Infinity|undefined/);
    for (const name of ['断面図', '行程の一覧', '波形', 'PV 線図']) {
      press(name);
      for (const tab of ['値', '組み替え', '前と後', '振動']) {
        press(tab);
        for (const letter of LETTERS) {
          press(`${letter} 室`);
          press('▶ Run');
          pass(4);
          check();
          press('⏸ Pause');
          settle();
          check();
        }
      }
    }
    press('波形');
    for (const wave of ['pressure', 'temperature', 'speed']) {
      select('波形の縦軸', wave);
      check();
    }
  }, 60_000);
});
