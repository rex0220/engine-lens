import { describe, expect, it } from 'vitest';
import { type Engine, type EngineEvent, initialState, type State, trace } from '../src/engine';
import { canAutoignite, happenedIn, hydrogenMarksIn, isBackfire, marksIn, passedIn, phaseOf, type Story } from '../src/explain';
import { decodeShare, encodeShare } from '../src/share';
import { build, buildEngine, type Settings, settingsOf } from '../src/share/experiment';
import { FIRST_LOOK } from '../src/share/look';
import { landmarksOf } from '../src/ui/model/landmarks';
import { besideOf, type MarkAt } from '../src/ui/model/plot';
import { createPlayer, type Player } from '../src/ui/model/player';
import { createRecent, type Section } from '../src/ui/model/recent';
import { createTeller } from '../src/ui/model/teller';
import { backfire, engineOf, HYDROGEN, hydrogen, type Json, sample, SAMPLE_IDS, SHARED_IDS, withState } from './helpers';

// 水素の実験（8.4）と、図に出すものの読み取り（8.5、UI-18）。画面は tests/ui/hydrogen.test.tsx。

const playerAt = (engine: Engine, steps: number): Player => {
  const player = createPlayer(engine);
  for (let i = 0; i < steps; i += 1) player.step();
  return player;
};
const rebuilt = (changes: Partial<Settings>): Engine => build('backfire-1', { ...settingsOf('backfire-1'), ...changes }).engine;
/** 直近の 720° の区間 */
const sectionsAt = (player: Player): readonly Section[] => createRecent(player).at(player.latest).near;
const kinds = (events: readonly EngineEvent[]): readonly string[] => events.map(({ kind }) => kind);

describe('水素を見る 2 つの実験（DEF-14、設計書 8.4）', () => {
  it('JSON の値は、結末を確かめた値と同じ（TST-07）', () => {
    const nameless = (json: Json): Json => ({ ...json, name: '' });
    for (const [id, json] of [['hydrogen-idle-1', hydrogen()], ['backfire-1', backfire()]] as const) expect(nameless(sample(id)), id).toEqual(nameless(json));
    expect(HYDROGEN).toEqual(['hydrogen-idle-1', 'backfire-1']);
  });

  it('燃料の入れ方と、熱い所の温度は、水素にだけ当てはまる。ほかの実験に渡すと、断る（DEF-14）', () => {
    for (const id of SAMPLE_IDS) {
      const settings = settingsOf(id);
      expect([id, 'supply' in settings, 'spot' in settings]).toEqual([id, HYDROGEN.includes(id), HYDROGEN.includes(id)]);
      expect([id, buildEngine(id, { ...settings, supply: 'direct' }).ok, buildEngine(id, { ...settings, spot: 500 }).ok]).toEqual([id, HYDROGEN.includes(id), HYDROGEN.includes(id)]);
    }
    expect(rebuilt({ supply: 'direct', spot: 455 }).definition).toMatchObject({ fuel: 'hydrogen', supply: 'direct', hotSpot: 455 });
    for (const [spot, ok] of [[199.9, false], [200, true], [900, true], [900.1, false]] as const) expect([spot, buildEngine('backfire-1', { ...settingsOf('backfire-1'), spot }).ok]).toEqual([spot, ok]);
  });

  it('自然着火（ノッキング・軽油の着火）を計算するのは、前のまま、ノッキングと軽油の 3 つだけ（SHR-05）', () => {
    expect(SAMPLE_IDS.filter((id) => canAutoignite(build(id).engine))).toEqual(['knock-1', 'diesel-idle-1', 'diesel-cold-1']);
    for (const id of HYDROGEN) expect([id, landmarksOf(build(id).engine)]).toEqual([id, ['stopped', 'reversed', 'spark']]);
  });

  it('共有 URL は、まだ作らず、渡されても開かない（8.7）', () => {
    for (const id of SAMPLE_IDS) {
      const { settings, engine } = build(id);
      const url = encodeShare({ sample: id, settings, engine, opening: { state: initialState(engine) }, look: FIRST_LOOK });
      expect([id, url !== null]).toEqual([id, SHARED_IDS.includes(id)]);
      if (url === null) expect(decodeShare(encodeShare({ ...build('idle-1'), opening: { state: initialState(build('idle-1').engine) }, look: FIRST_LOOK })!.replace('idle-1', id))).toEqual({ ok: false, problem: 'unknown-sample' });
    }
  });
});

describe('見せている瞬間までに起きたこと（UI-18、2cB-07）', () => {
  const engine = engineOf(backfire());
  const at = (angle: number, omega: number): State => withState(initialState(engine), { angle, omega });
  const lit = (angle: number, cylinder: number | null = 0): EngineEvent => ({ kind: 'intake-ignition', angle, cylinder, hydrogen: 0.29 }) as EngineEvent;
  const anglesOf = (state: State, events: readonly EngineEvent[], elapsed: number | null): readonly number[] => passedIn(engine, { state, events, elapsed }, 0).map(({ angle }) => angle);

  it('角度を過ぎたものだけ。逆に回っていれば、逆から。0° をまたいでも同じ', () => {
    const events = [lit(31), lit(38), lit(35, 1), lit(33, null)];
    for (const [angle, omega, seen] of [[30, 100, []], [31, 100, [31]], [37.9, 100, [31]], [40, 100, [31, 38]], [40, -100, []], [38, -100, [38]], [32, -100, [38]], [30, -100, [31, 38]]] as const) expect([angle, omega, anglesOf(at(angle, omega), events, 0.001)]).toEqual([angle, omega, seen]);
    const around = [lit(718), lit(4)];
    for (const [angle, omega, seen] of [[717, 100, []], [719, 100, [718]], [2, 100, [718]], [5, 100, [718, 4]], [6, -100, []], [3, -100, [4]], [719, -100, [4]], [716, -100, [718, 4]]] as const) expect([angle, omega, anglesOf(at(angle, omega), around, 0.001)]).toEqual([angle, omega, seen]);
  });

  it('見せ終えていれば、全部。速さが 0 なら、区間の初めでは何も、終わりでは全部', () => {
    const events = [lit(31), lit(38)];
    expect(anglesOf(at(30, 100), events, null)).toEqual([31, 38]);
    expect(anglesOf(at(30, 0), events, 0)).toEqual([]);
    expect(anglesOf(at(39, 0), events, 0.004)).toEqual([31, 38]);
  });

  it('1 つの区間で何度も付く実験でも、途中の点ごとに、もう起きた数だけになる（PHY-15）', () => {
    const hot = rebuilt({ spot: 900, rpm: 100, inertia: 5 });
    const player = createPlayer(hot);
    let most = 0;
    for (let i = 0; i < 16; i += 1) {
      const from = player.record.state;
      player.step();
      const { events } = player.record;
      const count = kinds(events).filter((kind) => kind === 'intake-ignition').length;
      most = Math.max(most, count);
      let burning = from.chambers[0]!.burn !== null;
      let started = 0;
      for (const { state, elapsed } of trace(hot, from)!.points) {
        const isBurning = state.chambers[0]!.burn !== null;
        // 点は、着火の直前と直後が同じ時刻にある。直後の点から数える
        if (isBurning && !burning) started += 1;
        burning = isBurning;
        const seen = kinds(passedIn(hot, { state, events, elapsed }, 0)).filter((kind) => kind === 'intake-ignition').length;
        expect(seen >= started && seen <= started + 1, `${i} 区間目 ${state.angle}°: ${seen} と ${started}`).toBe(true);
      }
    }
    expect(most).toBeGreaterThan(1);
  });
});

describe('バックファイアと書く区間（AD-45、2cB-01）', () => {
  it('戻ったガスが 0.1 mg 以上の区間だけ。水素でなければ、書かない', () => {
    expect([null, 0, 0.99999e-7, 1e-7, 7.8e-6].map(isBackfire)).toEqual([false, false, false, true, true]);
  });

  it('区間が持つ量は、計算の値と同じ。水素でない実験では、持たない', () => {
    const player = playerAt(engineOf(backfire()), 30);
    for (const { position, returned } of sectionsAt(player)) expect([position, returned]).toEqual([position, trace(player.engine, player.recordAt(position - 1).state)!.returned[0]]);
    for (const id of ['idle-1', 'knock-1', 'diesel-idle-1', 'four-1'] as const) expect([id, new Set(sectionsAt(playerAt(build(id).engine, 30)).map(({ returned }) => returned))]).toEqual([id, new Set([null])]);
  });

  it('火の付いた区間でなく、ガスの戻った区間に書く。1 サイクル目の 204° の火では、次の区間になる', () => {
    const player = playerAt(engineOf(backfire()), 24);
    const told = sectionsAt(player).map(({ next, events, returned }) => ({ to: next.angle, isLit: kinds(events).includes('intake-ignition'), isBackfire: isBackfire(returned) }));
    expect(told.filter(({ isLit }) => isLit)).toEqual([{ to: 45, isLit: true, isBackfire: true }, { to: 90, isLit: true, isBackfire: true }, { to: 135, isLit: true, isBackfire: false }, { to: 210, isLit: true, isBackfire: false }]);
    expect(told.filter((each) => each.isBackfire).map(({ to }) => to)).toEqual([45, 60, 90, 105, 150, 165, 180, 225]);
    // 戻った量は、204° の火の区間では、0 ではないが 0.1 mg に届かない
    const { returned } = sectionsAt(player).find(({ next }) => next.angle === 210)!;
    expect([returned! > 0, returned! < 1e-8]).toEqual([true, true]);
  });

  it('アイドルでも、直噴に替えても、熱い所を 400 ℃ に下げても、起きない（付録 F.3）', () => {
    for (const engine of [build('hydrogen-idle-1').engine, rebuilt({ supply: 'direct' }), rebuilt({ spot: 400 })]) {
      const sections = [...createRecent(playerAt(engine, 144)).at(144).far, ...sectionsAt(playerAt(engine, 144))];
      expect(sections.some(({ events, returned }) => isBackfire(returned) || kinds(events).includes('intake-ignition'))).toBe(false);
    }
  });
});

describe('波形の印（UI-18）', () => {
  it('吸気中の着火と、水素の噴射。選んだ気筒のものだけ。自然着火の印とは、混ぜない', () => {
    const events = [
      { kind: 'intake-open', angle: 710, cylinder: 0 }, { kind: 'intake-ignition', angle: 31, cylinder: 0, hydrogen: 0.29 }, { kind: 'injection', angle: 220, cylinder: 0, injected: 6e-6 },
      { kind: 'intake-ignition', angle: 40, cylinder: 1, hydrogen: 0.29 }, { kind: 'spark', angle: 355, cylinder: 0 }, { kind: 'reversed', angle: 300, cylinder: null },
    ] as const;
    expect(hydrogenMarksIn(events, 0)).toEqual([{ kind: 'intake', angle: 31 }, { kind: 'injection', angle: 220 }]);
    expect(hydrogenMarksIn(events, 1)).toEqual([{ kind: 'intake', angle: 40 }]);
    expect([marksIn(events, 0), hydrogenMarksIn([], 0)]).toEqual([[], []]);
  });

  it('軽油の「着火待ち」と、自然着火の「できごと」は、水素では、いつも無い', () => {
    const player = createPlayer(engineOf(backfire()));
    for (let i = 0; i < 48; i += 1) {
      const from = player.record.state;
      player.step();
      const { events } = player.record;
      for (const { state } of trace(player.engine, from)!.points) {
        expect(phaseOf(state.chambers[0]!)).not.toBe('waiting');
        expect(happenedIn({ state, events }, 0)).toMatchObject({ ignition: null, knock: null });
      }
    }
  });

  describe('名前を書く場所', () => {
    const marks = (text: string): readonly MarkAt[] => text.split(' ').filter(Boolean).map((each) => ({ kind: each.startsWith('j') ? 'injection' : 'intake', x: Number(each.slice(1)) }));
    const place = (text: string, width: number): string | null => {
      const at = besideOf(marks(text), width, 0, 300);
      return at === null ? null : `${at.isAfter ? '右' : '左'} ${at.x}`;
    };

    it('いちばん新しい印の右。入らなければ左。印が無ければ、書かない', () => {
      expect(place('i100', 80)).toBe('右 109');
      expect(place('i215', 80)).toBe('左 206');
      expect([place('i100', 290), place('', 10)]).toEqual([null, null]);
    });

    it('ほかの印に重ならない。あいだに入らなければ、同じ種類の、いちばん近い印の外側に書く', () => {
      // 右に次の印がある
      expect(place('i150 i100', 80)).toBe('左 91');
      // 印のあいだに入るなら、そこに書く
      expect(place('i200 i100', 80)).toBe('右 109');
      // 左右とも塞がっていれば、同じ種類の、離れた印の外側
      expect(place('i60 i130 i100', 50)).toBe('右 139');
      expect(place('i70 i150 i100', 50)).toBe('左 61');
      expect(place('i60 i130 i100', 60)).toBe('右 139');
      expect(place('i80 i250 i100', 60)).toBe('右 109');
    });

    it('種類の違う印の横には、書かない', () => {
      // 右の端の噴射の名前を、吸気中の着火の右には書かない
      expect(place('i20 i200 j290', 60)).toBe('左 281');
      expect(place('i20 i213 j290', 60)).toBe('左 281');
      expect(place('i20 i230 j290', 60)).toBeNull();
    });

    it('どの答えも、範囲の中にあり、どの印にも重ならない', () => {
      let count = 0;
      for (let a = 0; a <= 300; a += 20) for (let b = 0; b <= 300; b += 20) for (const width of [20, 60, 120]) {
        const all = marks(`i${a} j${b} i${(a + b) / 2}`);
        const at = besideOf(all, width, 0, 300);
        if (at === null) continue;
        count += 1;
        const [from, to] = at.isAfter ? [at.x, at.x + width] : [at.x - width, at.x];
        expect([from >= 0, to <= 300, all.some(({ x }) => x + 7 > from && x - 7 < to), all.some(({ kind, x }) => kind === 'intake' && Math.abs(at.x - x) === 9)]).toEqual([true, true, false, true]);
      }
      expect(count).toBeGreaterThan(300);
    });
  });
});

describe('解説は、まだできごとの行だけ（8.10 の 3 まで）', () => {
  it('自然着火・ノッキング・軽油の噴射の話題を、水素には出さない。始まりにも出さない', () => {
    for (const engine of [engineOf(backfire()), rebuilt({ supply: 'direct', spark: false }), rebuilt({ supply: 'direct' }), engineOf(hydrogen())]) {
      const player = createPlayer(engine);
      const teller = createTeller(player, createRecent(player));
      for (let i = 0; i <= 60; i += 1) {
        const { topics } = teller.story as Story;
        expect(topics.map(({ kind }) => kind).filter((kind) => ['injected', 'lit', 'early', 'unlit', 'knock', 'knocking', 'governor', 'ignition'].includes(kind))).toEqual([]);
        for (const topic of topics) {
          if (topic.kind === 'burnt') expect(topic.duration).toBeNull();
          if (topic.kind === 'spark') expect(topic.mayKnock).toBe(false);
        }
        player.step();
      }
    }
  });
});
