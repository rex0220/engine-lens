import { describe, expect, it } from 'vitest';
import { AMBIENT, cylinderAngle, inspect, isDiesel, isHydrogen } from '../src/engine';
import { canAutoignite, explain, explainRun, type Passage, type Story } from '../src/explain';
import { nextRoomOf } from '../src/explain/cylinder';
import { build, sampleEngine, type Settings, settingsOf } from '../src/share/experiment';
import { LANGUAGES, type Language, tellStory, textFor } from '../src/text';
import { createPlayer, type Player, type PlayerOptions } from '../src/ui/model/player';
import { createRecent, type Recent } from '../src/ui/model/recent';
import { PISTON_WORDS, PISTONS, ROTARY, toldEvents, totalAngle } from './helpers';

// ロータリーの解説（docs/architecture.md 10.6・10.9）。部屋は 0 から数え、解説の番号は 1 から数える。

const BOTH = Object.keys(LANGUAGES) as Language[];
const ROOMS = [0, 1, 2] as const;
const PERIOD = 1080;
/** ピストンのときだけの言い方（3aD-01） */
const PUSHED = /大気圧に押|tmospheric pressure pushed/;

const recents = new WeakMap<Player, Recent>();
function sectionsOf(player: Player, room: number): readonly Passage[] {
  const recent = recents.get(player) ?? createRecent(player);
  recents.set(player, recent);
  const { near, far } = recent.at(player.record.position, room);
  return [...far, ...near];
}
function storyOf(player: Player, room: number): Story {
  const { engine, record, halt, oldest } = player;
  const before = record.position > oldest ? player.recordAt(record.position - 1).state.controls : null;
  return explain(engine, { record, before, sections: sectionsOf(player, room), halt }, room);
}
/** 画面に出る解説。見出し、話題、できごとの行の順 */
function linesOf(player: Player, story: Story, language: Language): readonly string[] {
  const { headline, topics, events } = tellStory(story, textFor(language, player.engine));
  return [headline, ...topics, ...(events === null ? [] : [events])];
}
const wordsAt = (player: Player, room: number, language: Language = 'ja'): readonly string[] => linesOf(player, storyOf(player, room), language);
const steps = (player: Player, count: number): Player => {
  for (let i = 0; i < count; i += 1) player.step();
  return player;
};
const rebuilt = (changes: Partial<Settings> = {}, options: PlayerOptions = {}): Player => createPlayer(build(ROTARY, { ...settingsOf(ROTARY), ...changes }).engine, options);
/** C 室が点火した区間の中で逆転する。始めてから 12 区間目 */
const TURNING = { inertia: 0.01, advance: 10, rpm: 775, throttle: 1 } as const;

/** 解説に書いた、点火の後の予告。書いていなければ null */
function forecastOf(player: Player, room: number): { readonly fired: number; readonly next: number | null; readonly isOwn: boolean } | null {
  const { topics, events } = storyOf(player, room);
  const own = topics.find(({ kind }) => kind === 'spark');
  if (own?.kind === 'spark') return { fired: room + 1, next: own.nextRoom, isOwn: true };
  const other = events.find(({ kind, cylinder }) => kind === 'spark' && cylinder !== null);
  return other === undefined ? null : { fired: other.cylinder!, next: other.nextRoom, isOwn: false };
}

describe('点火の予告（GEN-04、STP-09、10.6、3aB-10・3aR-07）', () => {
  it('次の部屋は、いま点火した部屋から決め、A → B → C → A の順。見ている部屋を替えても同じ。ピストンには無い', () => {
    const engine = sampleEngine(ROTARY);
    expect(ROOMS.map((room) => nextRoomOf(engine, room))).toEqual([1, 2, 0]);
    for (const id of PISTONS) {
      const piston = sampleEngine(id);
      expect(piston.chambers.map((_, i) => nextRoomOf(piston, i)), id).toEqual(piston.chambers.map(() => null));
    }
    const player = rebuilt();
    const told: number[] = [];
    for (let i = 1; i <= 200; i += 1) {
      player.step();
      const fired = player.record.events.find(({ kind }) => kind === 'spark')?.cylinder ?? null;
      const forecasts = ROOMS.map((room) => forecastOf(player, room));
      expect(forecasts, String(i)).toEqual(ROOMS.map((room) => (fired === null ? null : { fired: fired + 1, next: ((fired + 1) % 3) + 1, isOwn: room === fired })));
      if (fired !== null) told.push(fired);
    }
    // 始まりの後は、C・A・B の順に、24 区間ごと
    expect(told).toEqual([2, 0, 1, 2, 0, 1, 2, 0]);
  });

  it('予告のとおり、点火の角度から 360° 後に、その部屋で点火する', () => {
    const player = rebuilt();
    const { engine } = player;
    const sparks: { readonly room: number; readonly at: number; readonly next: number }[] = [];
    for (let i = 0; i < 160; i += 1) {
      player.step();
      const spark = player.record.events.find(({ kind }) => kind === 'spark');
      if (spark === undefined) continue;
      const room = spark.cylinder!;
      // 部屋の角度を、出力軸の角度に直す
      const at = Math.round((totalAngle(player.record.state, PERIOD) - spark.angle - engine.chambers[room]!.delay) / PERIOD) * PERIOD + spark.angle + engine.chambers[room]!.delay;
      sparks.push({ room, at, next: forecastOf(player, 0)!.next! - 1 });
    }
    expect(sparks).toHaveLength(7);
    sparks.slice(1).forEach(({ room, at }, i) => expect([room, at - sparks[i]!.at]).toEqual([sparks[i]!.next, 360]));
  });

  it('点火した区間の中で逆転したら、予告は書かない。点火したことは書く', () => {
    const player = steps(rebuilt(TURNING), 12);
    expect(player.record.events.map(({ kind, cylinder }) => [kind, cylinder])).toEqual([['spark', 2], ['reversed', null]]);
    for (const room of [0, 1]) {
      expect(forecastOf(player, room)).toEqual({ fired: 3, next: null, isOwn: false });
      expect(BOTH.map((language) => wordsAt(player, room, language).at(-1))).toEqual(['できごと: C 室が点火', 'Events: spark in chamber C']);
    }
    for (const language of BOTH) expect(wordsAt(player, 2, language).join('\n')).not.toMatch(/出力軸の 360°|次は|of shaft rotation|next/);
    expect(toldEvents(storyOf(player, 2))).toContain('reversed');
  });

  it('文は、起きたことと、これからの予定を分け、操作で変わることも書く。ほかの部屋の点火は、できごとの行に短く書く', () => {
    const player = steps(rebuilt(), 36);
    expect(BOTH.map((language) => wordsAt(player, 0, language)[1])).toEqual([
      expect.stringMatching(/^530° で点火しました。[\d.]+ ms かけて燃えます。3 つの部屋は、出力軸の 360° ずつずれています。このまま回り、点火の設定を変えなければ、この点火から出力軸が 360° 回ると、次は B 室で点火します。$/),
      expect.stringMatching(/^The spark fired at 530°.* The 3 chambers are 360° of shaft rotation apart\. Chamber B fires next, 360° after this spark, if the shaft keeps turning with the same spark settings\.$/),
    ]);
    expect([1, 2].map((room) => wordsAt(player, room).at(-1))).toEqual(Array(2).fill('できごと: A 室が点火（このまま回ると、次は 360° 後に B 室）'));
    expect(wordsAt(player, 1, 'en').at(-1)).toBe('Events: spark in chamber A (next: Chamber B, 360° later if it keeps turning)');
    // 燃える燃料がほとんど無くても、点火の順は変わらない。点火を切れば、点火しない
    const empty = steps(rebuilt({ throttle: 0 }), 200);
    while (!empty.record.events.some(({ kind, cylinder }) => kind === 'spark' && cylinder === 0)) empty.step();
    expect(wordsAt(empty, 0)[1]).toMatch(/次は B 室で点火します。$/);
    const off = rebuilt({ spark: false });
    for (let i = 0; i < 72; i += 1) {
      off.step();
      for (const room of ROOMS) expect(forecastOf(off, room)).toBeNull();
    }
  });
});

describe('始まりと、収支（10.6、GEN-03・04）', () => {
  it('始まりは、初めの回転数・3 つの部屋・使い方の 3 つ。B 室と C 室が仮の状態であることも書く', () => {
    const player = rebuilt();
    for (const room of ROOMS) expect(storyOf(player, room).topics.map(({ kind }) => kind)).toEqual(['standing', 'provisional', 'guide']);
    expect(ROOMS.map((room) => wordsAt(player, room)[0])).toEqual(['始まり（A 室の 0°）', '始まり（B 室の 720°）', '始まり（C 室の 360°）']);
    expect(wordsAt(player, 1).slice(1)).toEqual([
      '回転数は 1,000 rpm、勢い（運動エネルギー）は 275.0 J です。',
      '3 つの部屋が、別々の行程を同時に進めます。1 行程は、出力軸の 270° です。ローターは、出力軸の 3 分の 1 の速さで回ります。B 室と C 室は、仮の状態から始めています。落ち着くまで、何十サイクルもかかります。',
      '「Step ▶」を押すと、出力軸が 15° 進みます。ローターは、その間に 5° 回ります。',
    ]);
    expect(wordsAt(player, 1, 'en')[0]).toBe('Start (chamber B at 720°)');
    // ローターは、出力軸の 3 分の 1 の速さで、同じ向きに回る（PHY-18）
    expect([15 / 3, player.engine.period / 4]).toEqual([5, 270]);
  });

  it('行程の終わりでは、行程の全体（270°）の収支を書く。この部屋とほかの部屋と摩擦を足すと、勢いの増減になる', () => {
    const player = rebuilt();
    const { engine } = player;
    let [looked, sparked] = [0, 0];
    const energyAt = (position: number): number => inspect(engine, player.recordAt(position).state).kineticEnergy;
    steps(player, 100);
    // 270° の境目は、部屋ごとに 90° ずつずれる
    for (const [room, ends] of [[36, 54, 72, 90], [42, 60, 78, 96], [30, 48, 66, 84]].entries()) for (const end of ends) {
      player.seek(end);
      const { topics } = storyOf(player, room);
      looked += 1;
      const topic = topics.find(({ kind }) => kind === 'account');
      // 圧縮の終わりの区間は、点火のことを先に書くので、収支は出ない（ピストンと同じ）
      if (topics[0]!.kind === 'spark') {
        expect([topic, player.record.events.some(({ kind, cylinder }) => kind === 'spark' && cylinder === room)]).toEqual([undefined, true]);
        sparked += 1;
        continue;
      }
      if (topic?.kind !== 'account') throw new Error('収支がありません');
      const { start, end: last, gas, others, resistance, count } = topic.account;
      expect([topic.extent, last - start, count, last % 270], `${room} ${end}`).toEqual(['whole', 270, 18, 0]);
      expect(gas + others! - resistance).toBeCloseTo(energyAt(end) - energyAt(end - 18), 6);
      expect(last === PERIOD ? 0 : last).toBe(cylinderAngle(player.record.state.angle, engine.chambers[room]!.delay, PERIOD));
    }
    expect([looked, sparked]).toEqual([12, 3]);
    player.seek(18);
    expect(BOTH.map((language) => wordsAt(player, 0, language)[2])).toEqual([
      expect.stringMatching(/^吸気行程では、A 室はガスを吸い込むのに .* J 使い、ほかの部屋は .* J 渡し、摩擦と負荷に/),
      expect.stringMatching(/^During the intake stroke, chamber A used .* J drawing gas in, the other chambers added .* J, and friction and load used/),
    ]);
  });
});

describe('言葉の置き換え（GEN-04・05、10.6 の表、3aB-09）', () => {
  /** 解説を、見られるだけ見る。話題の種類も数える */
  function read(player: Player, count: number, seen: Set<string>, act: (step: number, player: Player) => void = () => {}): void {
    const look = (): void => {
      for (const room of ROOMS) {
        const stories = [storyOf(player, room), ...(player.record.cause.type === 'section' ? [explainRun(player.engine, sectionsOf(player, room), room)] : [])];
        for (const story of stories) {
          if (story === null) continue;
          for (const topic of story.topics) seen.add('phase' in topic ? `${topic.kind} ${topic.phase}` : 'event' in topic ? `${topic.kind} ${topic.event}` : 'relation' in topic ? `${topic.kind} ${topic.relation}` : 'way' in topic ? `${topic.kind} ${topic.way}` : topic.kind);
          for (const { kind } of story.events) seen.add(`できごと ${kind}`);
          for (const language of BOTH) {
            for (const line of linesOf(player, story, language)) {
              expect(line).not.toMatch(PISTON_WORDS[language]);
              expect(line).not.toMatch(/NaN|undefined|null|\d 番|\bchamber \d/);
              expect(line).not.toMatch(PUSHED);
            }
          }
        }
      }
    };
    look();
    for (let i = 1; i <= count; i += 1) {
      player.step();
      look();
      const { position } = player.record;
      act(i, player);
      if (player.record.position !== position) look();
      if (player.halt !== null) break;
    }
  }

  it('動かして出る解説の、どの文にも、ピストンの言葉が残っていない。日本語と英語、3 つの部屋、`Run` の途中も', () => {
    const seen = new Set<string>();
    read(rebuilt(), 80, seen, (i, player) => {
      if (i === 20) player.control({ load: 5 });
      if (i === 30) player.control({ advance: 40, throttle: 0.3 }); // A 室は、もう点火の角度を過ぎることがある
      if (i === 60) player.control({ spark: false });
    });
    read(rebuilt(TURNING), 40, seen);
    read(rebuilt({ inertia: 0.005, advance: 40, spark: false }), 60, seen);
    read(rebuilt({ inertia: 0.005, rpm: 400 }), 40, seen);
    read(rebuilt({ inertia: 0.005, load: 30 }), 60, seen);
    read(rebuilt({ throttle: 0 }), 50, seen);
    // 行程の途中の記録が捨てられたときと、途中の状態から始めたとき
    read(rebuilt({}, { limit: 3 }), 40, seen);
    const opening = steps(rebuilt(), 100).record.state;
    read(rebuilt({}, { opening: { state: opening } }), 20, seen);
    // 刻みが足りずに止めたとき
    const player = steps(rebuilt(), 4);
    for (const halt of ['step-limit', 'out-of-range'] as const) {
      const story = explain(player.engine, { record: player.record, before: null, sections: sectionsOf(player, 1), halt }, 1);
      for (const language of BOTH) for (const line of linesOf(player, story, language)) expect(line).not.toMatch(PISTON_WORDS[language]);
    }
    const PASSINGS = ['top-dead-center', 'bottom-dead-center', 'intake-open', 'intake-close', 'exhaust-open', 'exhaust-close'];
    for (const wanted of [
      'standing', 'provisional', 'guide', 'changed', 'spark', 'burnt', 'account', 'partial', 'worst', 'held', 'first-stroke', 'energy',
      ...PASSINGS.map((event) => `passed ${event}`), 'できごと top-dead-center', 'できごと exhaust-close', 'できごと spark',
      'ignition off', 'ignition before', 'latest spark', 'latest reversed', 'torque against', 'torque below', 'torque above', 'pressure expand', 'pressure compress', 'pressure push-out', 'pressure draw-in', 'pressure atmosphere',
    ]) expect([wanted, seen.has(wanted)]).toEqual([wanted, true]);
  });

  it('大気圧より低い部屋が縮むときは、「大気圧に押された」と書かない。ローターのまわりは、3 つの部屋のガスだけ（3aD-01）', () => {
    const player = steps(rebuilt(), 1);
    const [from, next] = [0, 1].map((position) => inspect(player.engine, player.recordAt(position).state, 2));
    expect([next!.volume < from!.volume, from!.pressure < next!.pressure, next!.pressure < AMBIENT.pressure]).toEqual([true, true, true]);
    expect(wordsAt(player, 2)[1]).toMatch(/^大気圧より低いガスを押し、圧力は/);
    expect(wordsAt(player, 2, 'en')[1]).toMatch(/^The rotor pushed against gas below atmospheric pressure, and the pressure /);
    // 圧縮の行程の収支。閉じた後も、しばらくは大気圧より低い
    steps(player, 20);
    expect(wordsAt(player, 0).join()).toMatch(/A 室は大気圧より低い圧力で縮んで(差し引き)? \d\.\d+ J 渡し、/);
    expect(wordsAt(player, 0, 'en').join()).toMatch(/chamber A added (a net )?\d\.\d+ J as it shrank below atmospheric pressure, /);
    // 部屋ごとの仕事は、大気圧との差で数える。3 つを足すと、大気圧のぶんは消える
    for (const angle of [0, 100, 275, 530]) expect(player.engine.chambers.reduce((sum, { delay, shapeAt }) => sum + shapeAt(cylinderAngle(angle, delay, PERIOD)).volumeSlope, 0) / player.engine.rotor!.swept).toBeCloseTo(0, 12);
    // ピストンの文は、変えない（SHR-05）。裏側の空気が、本当に押している
    const twin = steps(createPlayer(sampleEngine('twin-1')), 15);
    for (const language of BOTH) expect(textFor(language, twin.engine).story.pressure.doing.atmosphere()).toMatch(PUSHED);
    expect(wordsAt(twin, 0).join()).toMatch(/1 番は大気圧に押されて 1\.03 J 渡し、/);
    expect(wordsAt(twin, 0, 'en').join()).toContain('cylinder 1 added 1.03 J as atmospheric pressure pushed it, ');
  });

  it('自然着火・水素・弁とピストンの話題は、出ない（DEF-12・16）', () => {
    const engine = sampleEngine(ROTARY);
    expect([canAutoignite(engine), isDiesel(engine), isHydrogen(engine), engine.valveTrain]).toEqual([false, false, false, null]);
  });
});
