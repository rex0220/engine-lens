import { describe, expect, it } from 'vitest';
import { cylinderAngle, type Engine, inspect, isHydrogen, type State, strokeAt } from '../src/engine';
import { accountsOf, explain, explainRun, type Passage, type Story, type Topic } from '../src/explain';
import { MODELS, SAMPLE_IDS, type SampleId } from '../src/samples';
import { build, sampleEngine, type Settings, settingsOf } from '../src/share/experiment';
import { tellStory, TEXTS } from '../src/text';
import { createPlayer, type Player } from '../src/ui/model/player';
import { createRecent, type Recent } from '../src/ui/model/recent';
import { CYCLE, move, toldEvents, withState } from './helpers';

// 2 気筒以上の解説（docs/architecture.md 6.6）。`cylinder` は 0 から数え、文の「3 番」は 1 から数える。

const recents = new WeakMap<Player, Recent>();
function sectionsOf(player: Player, cylinder: number): readonly Passage[] {
  const recent = recents.get(player) ?? createRecent(player);
  recents.set(player, recent);
  const { near, far } = recent.at(player.record.position, cylinder);
  return [...far, ...near];
}
function storyOf(player: Player, cylinder: number): Story {
  const { engine, record, halt, oldest } = player;
  const before = record.position > oldest ? player.recordAt(record.position - 1).state.controls : null;
  return explain(engine, { record, before, sections: sectionsOf(player, cylinder), halt }, cylinder);
}
const steps = (player: Player, count: number): Player => {
  for (let i = 0; i < count; i += 1) player.step();
  return player;
};
const started = (id: SampleId, count = 0): Player => steps(createPlayer(sampleEngine(id)), count);
/** 標準のアイドルを組み替えたもの */
const rebuilt = (changes: Partial<Settings>): Player => createPlayer(build('idle-1', { ...settingsOf('idle-1'), ...changes }).engine);
function untilZero(player: Player): Player {
  for (let i = 0; i < 3000; i += 1) {
    player.step();
    if (player.record.state.omega === 0) return player;
  }
  throw new Error('速さが 0 になりません');
}
const find = <K extends Topic['kind']>({ topics }: Story, kind: K): Extract<Topic, { kind: K }> | undefined => topics.find((each) => each.kind === kind) as Extract<Topic, { kind: K }> | undefined;
const kinds = ({ topics }: Story): readonly string[] => topics.map(({ kind }) => kind);
const words = (player: Player, cylinder: number, language: 'ja' | 'en' = 'ja'): string => {
  const { headline, topics, events } = tellStory(storyOf(player, cylinder), TEXTS[language]);
  return [headline, ...topics, events].join('\n');
};
const energy = (engine: Engine, state: State): number => inspect(engine, state).kineticEnergy;
const all = ({ chambers }: Engine): readonly number[] => chambers.map((_, i) => i);

describe('見出しと、始まり（UI-11、DEF-11）', () => {
  it('サイクルの番号はクランクで数え、行程と角度は、見ている気筒のもの', () => {
    const player = started('six-1', 60); // クランクは 2 サイクル目の 180°
    const { engine, record: { state } } = player;
    expect([state.cycle, state.angle]).toEqual([1, 180]);
    const before = player.recordAt(59).state;
    for (const cylinder of all(engine)) {
      const [start, end] = [before, state].map(({ angle }) => cylinderAngle(angle, engine.chambers[cylinder]!.delay, CYCLE)) as [number, number];
      const { seat, headline } = storyOf(player, cylinder);
      expect(seat).toEqual({ number: cylinder + 1, count: 6 });
      expect(headline).toMatchObject({ kind: 'section', cycle: 1, stroke: strokeAt(start, CYCLE), start, end: end === 0 ? 720 : end });
    }
    expect(words(player, 2)).toMatch(/^2 サイクル目、3 番の気筒の排気行程（645° → 660°）\n/);
    expect(words(player, 2, 'en')).toMatch(/^Cycle 2, cylinder 3, exhaust \(645° → 660°\)\n/);
  });

  it.each(MODELS.multi)('%s: 行程の境目のごく手前で開いた状態から進めても、見出し・波形・収支の行程が、手前の行程になる（2aC-02・03）', (id) => {
    const { engine, record: { state: start } } = started(id);
    const view = new DataView(new ArrayBuffer(8));
    const before = (value: number, steps: number): number => {
      view.setFloat64(0, value);
      view.setBigInt64(0, view.getBigInt64(0) - BigInt(steps));
      return view.getFloat64(0);
    };
    const strokes = ['intake', 'compression', 'expansion', 'exhaust'] as const;
    let count = 0;
    engine.chambers.forEach(({ delay }, cylinder) => {
      for (const [i, stroke] of strokes.entries()) {
        for (const steps of [1, 2, 3]) {
          const angle = before((delay + (i + 1) * 180) % 720 || 720, steps);
          // 速さ 0 から動き出すように、ほかの気筒に、ガスを多く入れる。どれが押すかは角度で違うので、順に試す
          for (const other of all(engine).filter((each) => each !== cylinder)) {
            const { mass, energy: heat } = start.chambers[other]!;
            const player = createPlayer(engine, { opening: { state: withState(start, { angle, omega: 0 }, { mass: 5 * mass, energy: 5 * heat }, other) } });
            player.step();
            if (player.record.cause.type !== 'section') continue;
            const { headline } = storyOf(player, cylinder);
            const [section] = sectionsOf(player, cylinder).slice(-1);
            const label = `${cylinder + 1} 番の ${(i + 1) * 180}° の ${steps} つ手前（クランク ${angle}°）`;
            expect(headline, label).toMatchObject({ kind: 'section', stroke });
            expect([(section as unknown as { stroke: string }).stroke, accountsOf(engine, sectionsOf(player, cylinder), cylinder).at(-1)!.stroke], label).toEqual([stroke, stroke]);
            expect(words(player, cylinder), label).not.toMatch(/undefined|NaN/);
            count += 1;
          }
        }
      }
    });
    // 2・4 気筒では、すべての気筒が同時に境目へ来るので、押すトルクが無く、止まったまま
    expect(count > 20, `${count}`).toBe(id === 'six-1');
  });

  it('気筒の 0° に着く区間は、クランクの途中でも、720° と書く', () => {
    const player = started('six-1', 16); // 3 番の遅れは 240°
    expect(player.record.state.angle).toBe(240);
    expect(storyOf(player, 2).headline).toMatchObject({ cycle: 0, stroke: 'exhaust', start: 705, end: 720 });
    expect(words(player, 2)).toContain('720° で上死点に着きました。');
  });

  it('始まりには、仮の値から始めることと、何十サイクルもかかることを添える。1 気筒には添えない', () => {
    for (const id of MODELS.multi) {
      const player = started(id);
      for (const cylinder of all(player.engine)) {
        expect(kinds(storyOf(player, cylinder))).toEqual(['standing', 'provisional', 'guide']);
        expect(words(player, cylinder)).toMatch(/仮の状態.*何十サイクルも/);
        expect(words(player, cylinder, 'en')).toMatch(/assumed states.*dozens of cycles/);
      }
    }
    expect(words(started('six-1'), 2)).toMatch(/^始まり（3 番の気筒の 480°）\n/);
    for (const id of [...MODELS.single, ...MODELS.diesel]) expect(kinds(storyOf(started(id), 0))).not.toContain('provisional');
  });

  it('操作・共有 URL・いちばん古い記録の見出しの角度も、見ている気筒のもの。直前の区間が無いので、勢いの出入りは書かない（2aR-07）', () => {
    const player = started('four-1', 4);
    player.control({ load: 3 });
    const { engine, record } = player;
    expect(tellStory(storyOf(player, 1), TEXTS.ja)).toEqual({ headline: '1 サイクル目、2 番の気筒の 240° で操作', topics: ['負荷を 0 N·m から 3 N·m に変えました。時間は進んでいません。'], events: null });
    const opened = explain(engine, { record: { ...record, cause: { type: 'opened' } }, before: null, sections: [], halt: null }, 3);
    expect([kinds(opened), tellStory(opened, TEXTS.ja).headline]).toEqual([['standing'], '共有 URL で開いた状態（4 番の気筒の 420°）']);
    const cut = steps(createPlayer(engine, { limit: 1 }), 5);
    expect([kinds(storyOf(cut, 2)), tellStory(storyOf(cut, 2), TEXTS.ja).headline]).toEqual([['standing'], '残っている、いちばん古い記録（3 番の気筒の 615°）']);
  });
});

describe('勢いの出入り（GEN-04、2aB-01）', () => {
  it.each(MODELS.multi)('%s: 「この気筒」と「ほかの気筒」の和が、勢いの増減と、摩擦と負荷に使ったぶんの和に合う', (id) => {
    const player = started(id);
    const { engine } = player;
    let compared = 0;
    let isMixed = false;
    for (let i = 0; i < 150; i += 1) {
      if (i === 60) player.control({ load: 4 });
      const { state: from } = player.record;
      player.step();
      const { state: to } = player.record;
      for (const cylinder of all(engine)) {
        const topic = find(storyOf(player, cylinder), 'energy');
        if (topic === undefined) continue;
        const { works, change, after } = topic;
        const { own, others, resistance } = works!;
        const scale = Math.abs(own) + Math.abs(others) + resistance + 1e-6 * after;
        expect([change, after]).toEqual([energy(engine, to) - energy(engine, from), energy(engine, to)]);
        expect(Math.abs(own + others - resistance - change)).toBeLessThan(1e-5 * scale);
        // この気筒の仕事を、容積と圧力から、別に求める
        const { samples } = recents.get(player)!.at(player.record.position, cylinder).near.at(-1)!;
        const push = samples.slice(1).map(({ volume, pressure }, k) => ((pressure + samples[k]!.pressure) / 2 - 101325) * (volume - samples[k]!.volume));
        expect(Math.abs(own - push.reduce((sum, each) => sum + each, 0))).toBeLessThan(0.02 * push.reduce((sum, each) => sum + Math.abs(each), 0) + 1e-4);
        isMixed ||= own < -0.3 && others > 0.3;
        compared += 1;
      }
    }
    expect(compared).toBeGreaterThan(150);
    expect(isMixed).toBe(true);
  });

  it('文の見本: 押し縮める気筒と、ほかの気筒の膨張', () => {
    const player = started('four-1', 14); // 2 番は、もう燃え終わって膨らむ途中
    const [one, two] = [words(player, 0), words(player, 1)];
    expect(one).toMatch(/この 15° で、1 番は [\d.]+ J (使い|渡し)、ほかの気筒は [\d.]+ J 渡し、摩擦と負荷に [\d.]+ J 使いました。動く部品の全体の勢いは [\d.]+ J 増え、[\d,.]+ J になりました。/);
    expect(two).toMatch(/この 15° で、2 番は [\d.]+ J/);
    expect(one).toContain('いま、全気筒のガスは、合わせて回る向きに ');
    expect(words(player, 0, 'en')).toMatch(/Over these 15°, cylinder 1 /);
  });

  it('トルクは全気筒の合計、圧力は見ている気筒のもの', () => {
    const player = started('six-1', 63);
    const { engine, record: { state } } = player;
    const before = player.recordAt(62).state;
    const { torque } = inspect(engine, state);
    const seen = all(engine).map((cylinder) => {
      const story = storyOf(player, cylinder);
      const pressure = find(story, 'pressure');
      if (pressure !== undefined) expect([pressure.from, pressure.to]).toEqual([before, state].map((each) => inspect(engine, each, cylinder).pressure));
      const turning = find(story, 'torque');
      if (turning !== undefined) expect([turning.gas, turning.net]).toEqual([Math.abs(torque.gas), torque.net]);
      return [pressure !== undefined, turning !== undefined];
    });
    expect([seen.filter(([is]) => is).length > 3, seen.filter(([, is]) => is).length > 2]).toEqual([true, true]);
  });
});

describe('行程の収支（GEN-04、6.6）', () => {
  it('動かし始めたところが行程の途中なら、そう書き、Reset は案内しない。記録が捨てられたときは、案内する', () => {
    const player = started('six-1', 4); // 3 番は 480° から始まり、540° の下死点に着く
    const story = storyOf(player, 2);
    expect(kinds(story)).toEqual(['passed', 'account', 'partial']);
    expect([find(story, 'account')!.extent, find(story, 'partial')!.why]).toEqual(['part', 'first']);
    expect(words(player, 2)).toContain('480° から 540° までに、3 番は');
    expect(words(player, 2)).toContain('動かし始めたところが、この行程の途中でした。');
    expect(words(player, 2) + words(player, 2, 'en')).not.toContain('Reset');
    // 1 つ目の区間だけでも、「直前の区間だけ」とは書かない
    const one = started('six-1', 1);
    const cut = steps(createPlayer(sampleEngine('six-1'), { limit: 4 }), 28); // 3 番の 180° まで
    expect(find(storyOf(cut, 2), 'partial')!.why).toBe('lost');
    expect(words(cut, 2)).toContain('「Reset」');
    for (const cylinder of [0, 5]) expect(find(storyOf(one, cylinder), 'partial')).toBeUndefined();
  });

  it('下死点では、見ている気筒の行程の全体を、仕事を分けて書く', () => {
    const player = started('four-1', 60); // 1 番は 180°、4 番は 540°
    const { engine } = player;
    const [bottom, top] = [player.record.state, player.recordAt(48).state];
    for (const [cylinder, stroke] of [[0, 'intake'], [3, 'expansion']] as const) {
      const { extent, account } = find(storyOf(player, cylinder), 'account')!;
      expect([extent, account.stroke, account.count]).toEqual(['whole', stroke, 12]);
      expect([account.before, account.after]).toEqual([energy(engine, top), energy(engine, bottom)]);
      expect(account.gas + account.others! - account.resistance).toBeCloseTo(account.after - account.before, 4);
    }
    expect(words(player, 0)).toMatch(/吸気行程では、1 番はガスを吸い込むのに [\d.]+ J 使い、ほかの気筒は [\d.]+ J 渡し、摩擦と負荷に [\d.]+ J 使い、勢いは [\d.]+ J から [\d.]+ J になりました。/);
    expect(words(player, 3)).toMatch(/膨張行程では、4 番はガスが膨らんで押して差し引き [\d.]+ J 渡し、ほかの気筒は [\d.]+ J (使い|渡し)/);
  });
});

describe('できごと（UI-11、6.6）', () => {
  it.each(SAMPLE_IDS)('%s: どの気筒でも、その気筒のできごとと、ほかの気筒の点火が、1 回ずつ出る。ほかの気筒の弁は出ない', (id) => {
    const player = started(id);
    const { engine } = player;
    let sparks = 0;
    for (let i = 0; i < 120 && player.halt === null; i += 1) {
      player.step();
      const { events } = player.record;
      for (const cylinder of all(engine)) {
        const story = storyOf(player, cylinder);
        expect(story.topics.length).toBeGreaterThan(0);
        expect(story.topics.length).toBeLessThanOrEqual(3);
        const own = story.events.filter((event) => event.cylinder === null).map(({ kind }) => kind);
        // 燃える燃料が無ければ、燃え終わりは書かない（5.9）。バックファイアの後の火花が、そうなる
        const isEmpty = isHydrogen(engine) && sectionsOf(player, cylinder).at(-1)!.burn?.isReal === false;
        const happened = events.filter((event) => event.cylinder === null || event.cylinder === cylinder).map(({ kind }) => kind);
        expect([...toldEvents(story), ...own].sort()).toEqual(happened.filter((kind) => !(isEmpty && kind === 'burn-end')).sort());
        const others = story.events.filter((event) => event.cylinder !== null);
        expect(others.map(({ kind, cylinder: number }) => [kind, number])).toEqual(events.filter((event) => event.kind === 'spark' && event.cylinder !== cylinder).map((event) => ['spark', event.cylinder! + 1]));
        sparks += others.length;
      }
    }
    expect(sparks > 3).toBe(engine.chambers.length > 1);
  });

  it('ほかの気筒の点火は、番号だけを、できごとの行の終わりに書く', () => {
    const player = started('four-1', 12); // 1 番が 180° に着く間に、2 番が 350° で点火する
    expect(player.record.events.map(({ kind, cylinder }) => [kind, cylinder])).toContainEqual(['spark', 1]);
    expect(words(player, 0).split('\n').at(-1)).toBe('できごと: 2 番が点火');
    expect(words(player, 0, 'en').split('\n').at(-1)).toBe('Events: spark in cylinder 2');
    expect(words(player, 1)).toContain('350° で点火しました。');
    expect(words(player, 1)).not.toContain('番が点火');
  });
});

describe('逆転と停止（GEN-04、2aB-01）', () => {
  // はずみ車が軽く、点火の早すぎる 4 気筒。2 番の圧縮で押し返される
  const turned = (): Player => untilZero(rebuilt({ layout: '4', inertia: 0.001, advance: 40 }));

  it('逆転したことは、どの気筒でも同じ。行程と、点火の前か後かと、最高圧力は、見ている気筒のもの', () => {
    const player = turned();
    const { engine } = player;
    const { from, next } = sectionsOf(player, 0).at(-1)!;
    const told = all(engine).map((cylinder) => {
      const story = storyOf(player, cylinder);
      const start = cylinderAngle(from.angle, engine.chambers[cylinder]!.delay, CYCLE);
      expect(story.headline).toMatchObject({ kind: 'section', ending: 'reversed', isBackward: false, start });
      const { account } = find(story, 'account')!;
      expect([account.after, account.others === null]).toEqual([0, false]);
      expect(account.before + account.gas + account.others! - account.resistance).toBeCloseTo(0, 5);
      const ignition = find(story, 'ignition');
      // 点火のことは、正転の圧縮の気筒だけに書く
      expect(ignition !== undefined).toBe(strokeAt(start, CYCLE) === 'compression');
      if (ignition?.phase === 'after') expect(ignition.highest).toBe(Math.max(...sectionsOf(player, cylinder).slice(-account.count).map(({ highestPressure }) => highestPressure)));
      expect(words(player, cylinder)).toMatch(new RegExp(`勢いは [\\d.]+ J ありました。${cylinder + 1} 番は.*使って、無くなりました。`));
      expect(words(player, cylinder, 'en')).toContain(`ylinder ${cylinder + 1} `);
      return ignition;
    });
    expect([next.omega, told]).toMatchObject([0, [undefined, { phase: 'after', angle: 320 }, undefined, undefined]]);
  });

  it('点火の角度は、見ている気筒の、いまの圧縮行程から取る。途中で進角を変えても、ほかの気筒の点火と取り違えない', () => {
    const player = steps(rebuilt({ layout: '6', inertia: 0.001 }), 8);
    player.control({ advance: 40 });
    untilZero(player);
    const { account } = find(storyOf(player, 3), 'account')!;
    const sparks = sectionsOf(player, 3).slice(-account.count).flatMap(({ events }) => events).filter(({ kind }) => kind === 'spark');
    expect(sparks.map(({ cylinder, angle }) => [cylinder, angle])).toEqual([[1, 350], [3, 320]]);
    expect(find(storyOf(player, 3), 'ignition')).toMatchObject({ phase: 'after', angle: 320 });
  });

  it('逆向きに回る区間も、逆向きの角度と、分けた仕事を書く。止まったら、全気筒のトルクと限度を比べる', () => {
    const player = turned();
    player.step();
    const { engine } = player;
    expect(player.record.state.omega).toBeLessThan(0);
    for (const cylinder of all(engine)) {
      const { headline, topics } = storyOf(player, cylinder);
      expect(headline).toMatchObject({ isBackward: true, ending: null });
      const works = topics.find((each) => each.kind === 'energy')?.works;
      if (works !== undefined) expect(works!.own + works!.others - works!.resistance).toBeCloseTo(energy(engine, player.record.state), 5);
    }
    for (let i = 0; i < 3000 && player.halt === null; i += 1) player.step();
    expect(player.halt).toBe('stopped');
    const { torque } = inspect(engine, player.record.state);
    for (const cylinder of all(engine)) {
      expect(find(storyOf(player, cylinder), 'held')).toEqual({ kind: 'held', gas: Math.abs(torque.gas), limit: engine.friction });
      expect(words(player, cylinder)).toContain('止まっています。全気筒のガスが、合わせてクランクを回すトルクは ');
    }
  });
});

describe('`Run` の間の解説（UI-04・UI-11）', () => {
  const runOf = (player: Player, cylinder: number): Story => explainRun(player.engine, sectionsOf(player, cylinder), cylinder)!;

  it('いまの行程と、終わったばかりの行程と、直近の点火は、見ている気筒のもの', () => {
    const player = started('six-1', 60);
    for (const cylinder of all(player.engine)) {
      const { headline, topics, events, seat } = runOf(player, cylinder);
      const at = cylinderAngle(player.record.state.angle, player.engine.chambers[cylinder]!.delay, CYCLE);
      expect(headline).toEqual({ kind: 'stroke', cycle: 1, stroke: strokeAt(at, CYCLE), isBackward: false });
      expect(topics.map(({ kind }) => kind)).toEqual(['account', 'latest']);
      expect([seat?.number, events]).toEqual([cylinder + 1, []]);
      // 直近の点火を、記録から別に探す
      const [, latest] = topics;
      let found = null;
      for (let i = 1; i <= player.latest; i += 1) if (player.recordAt(i).events.some((event) => event.kind === 'spark' && event.cylinder === cylinder)) found = player.recordAt(i - 1).state.cycle;
      expect(latest).toEqual({ kind: 'latest', event: 'spark', cycle: found, angle: 350 });
    }
    expect(tellStory(runOf(player, 2), TEXTS.ja)).toMatchObject({ headline: '2 サイクル目、3 番の気筒の排気行程', topics: [expect.stringMatching(/^1 つ前の膨張行程では、3 番は/), '直近の点火は、1 サイクル目、3 番の気筒の 350° です。'] });
  });

  it('逆向きに、気筒の 0° に着いたら、サイクルの番号は変えずに、排気の角度を書く。クランクの 0° なら、番号も戻す', () => {
    const engine = sampleEngine('four-1');
    const backTo = (angle: number, cylinder: number): Story => {
      const from = withState(started('four-1').record.state, { cycle: 1, angle: angle + 15, omega: -100 });
      const { next, events, balance } = move(engine, from);
      expect(next.angle).toBe(angle);
      return explainRun(engine, [{ from, next, events, balance, highestPressure: 1e5, burn: null, surge: null, air: null, hydrogen: null, valves: null }], cylinder)!;
    };
    // 2 番の遅れは 540°
    expect(backTo(540, 1).headline).toEqual({ kind: 'stroke', cycle: 1, stroke: 'exhaust', isBackward: true });
    expect(backTo(0, 0).headline).toEqual({ kind: 'stroke', cycle: 0, stroke: 'exhaust', isBackward: true });
    expect(backTo(0, 1).headline).toEqual({ kind: 'stroke', cycle: 0, stroke: 'intake', isBackward: true });
  });
});
