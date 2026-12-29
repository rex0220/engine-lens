import { describe, expect, it } from 'vitest';
import type { Controls, Engine } from '../src/engine';
import { MODELS, type SampleId, SAMPLES } from '../src/samples';
import { decodeShare } from '../src/share';
import { build, BUILD_RANGES, buildEngine, canDivide, changesFrom, differing, isSingleOnly, rangeFor, sampleEngine, SETTING_KEYS, type Settings, settingsOf, STANDARD, standardFor, WEIGHT_KEYS, weightsFor } from '../src/share/experiment';
import { isSameShape, LAYOUT_IDS, PISTON_LAYOUTS, ROTARY as LAYOUT } from '../src/share/layout';
import { figuresFor } from '../src/share/look';
import { LANGUAGES, type Language, nameSetting, rangeOf, readNumber, TEXTS, textFor, writeSetting } from '../src/text';
import { createPlayer, type Player } from '../src/ui/model/player';
import { cylindersOf, engineOf, MULTI, PISTONS, rotary, ROTARY, sample, SAMPLE_IDS, SHARED_IDS, totalAngle } from './helpers';

// ロータリーの実験と、組み替え（docs/architecture.md 10.4・10.9、AD-57）。画面での書きかけは ui/rotary-rebuild.test.tsx、断面図の形は rotary-view.test.ts。

/** ロータリーに替えられる、ほかの実験 */
const DIVIDED = SAMPLE_IDS.filter((id) => canDivide(id) && id !== ROTARY);
const LANGUAGE_IDS = Object.keys(LANGUAGES) as Language[];
/** その実験の値から、並びを替えたエンジン。形が替わるときは、質量とおもりも、その形の標準にする（AD-57） */
function moved(id: SampleId, layout: Settings['layout'], changes: Partial<Settings> = {}): Engine {
  const settings = settingsOf(id);
  return build(id, { ...settings, ...(isSameShape(settings.layout, layout) ? {} : weightsFor(layout)), layout, ...changes }).engine;
}
const wrong = (id: SampleId, changes: Partial<Settings>): readonly string[] => {
  const result = buildEngine(id, { ...settingsOf(id), ...changes });
  return result.ok ? [] : result.diagnostics.map(({ where, message }) => `${where} ${message}`);
};
/** 動く間だけの関数を除いた、エンジンの中身 */
const contents = (engine: Engine): string => JSON.stringify(engine);

describe('ロータリーのアイドル（DEF-16・17、設計書 10.4）', () => {
  it('値は、10.3 の定義。形・質量・おもり・ポートのほかは、標準のアイドルと同じ', () => {
    const { name, ...rest } = sample(ROTARY);
    expect(rest).toEqual((({ name: _name, ...others }) => others)(rotary()));
    expect(name).toBe('アイドル（ロータリー、1 室 125 cc）');
    expect(settingsOf(ROTARY)).toEqual({ ...STANDARD, layout: LAYOUT, mass: 0.84, weight: 1 });
    expect([MODELS.rotary, canDivide(ROTARY), figuresFor(3)]).toEqual([[ROTARY], true, ['section', 'wave', 'row', 'pv']]);
  });

  it('部屋 1 つの容積の増減も、部屋ごとの絞りとポートの面積も、直列 2 気筒（360°）の 1 気筒と同じ', () => {
    const [room, cylinder] = [sampleEngine(ROTARY), sampleEngine('twin-1')].map(({ chambers: [{ shapeAt, intake, exhaust, throttleArea }], period }) => ({
      swept: shapeAt(period / 4).volume - shapeAt(0).volume, areas: [intake.area, exhaust.area, throttleArea!],
    })) as [{ swept: number; areas: number[] }, { swept: number; areas: number[] }];
    // 書いてある寸法は 3〜4 桁なので、0.1% までは違う
    expect(Math.abs(room.swept / 125e-6 - 1)).toBeLessThan(1e-3);
    expect(Math.abs(room.swept / cylinder.swept - 1)).toBeLessThan(1e-3);
    room.areas.forEach((area, i) => expect(Math.abs(area / cylinder.areas[i]! - 1), String(i)).toBeLessThan(0.01));
  });
});

describe('ピストンとロータリーの間の組み替え（DEF-17、UI-14・UI-22、AD-57）', () => {
  it.each(DIVIDED)('%s の並びを `rotary` に替えたエンジンは、`rotary-1` から始めたものと同じ', (id) => {
    expect(contents(moved(id, LAYOUT))).toBe(contents(sampleEngine(ROTARY)));
  });

  it('`rotary-1` をピストンの並びに替えたエンジンは、標準のアイドルから替えたものと同じ。`2-360` なら `twin-1`', () => {
    for (const layout of PISTON_LAYOUTS) expect(contents(moved(ROTARY, layout)), layout).toBe(contents(moved('idle-1', layout)));
    expect(contents(moved(ROTARY, '2-360'))).toBe(contents(sampleEngine('twin-1')));
  });

  it('ほかの値は、形が替わっても引き継ぐ。質量とおもりは、替えた先の値になる', () => {
    const kept = { inertia: 0.02, ratio: 9, rpm: 1500, throttle: 0.3, load: 2, advance: 15 } as const;
    const there = moved('four-1', LAYOUT, kept).definition;
    expect(there).toEqual({ ...sampleEngine(ROTARY).definition, crankshaft: { ...sampleEngine(ROTARY).definition.crankshaft, inertia: 0.02 }, rotor: { ...sample(ROTARY).rotor, compressionRatio: 9 }, start: { from: 'running', rpm: 1500, throttle: 0.3, load: 2, advance: 15, spark: true } });
    const back = moved(ROTARY, '4', kept);
    expect(contents(back)).toBe(contents(moved('four-1', '4', kept)));
    expect([back.definition.balancer.counterweight, cylindersOf(back).map(({ reciprocatingMass }) => reciprocatingMass)]).toEqual([0.5, Array(4).fill(0.0625)]);
    // 自分で書いた質量とおもりも、ロータリーに入る
    expect(moved('idle-1', LAYOUT, { mass: 1.2, weight: 0.4 }).definition).toMatchObject({ rotor: { mass: 1.2 }, balancer: { counterweight: 0.4 } });
  });

  it('見本の JSON は変わらない（SHR-05）', () => {
    const before = JSON.stringify(SAMPLES);
    for (const id of [...DIVIDED, ROTARY] as const) for (const layout of LAYOUT_IDS) moved(id, layout, { ratio: 8 });
    expect(JSON.stringify(SAMPLES)).toBe(before);
  });

  it('バランサー軸とキックは、2 気筒以上と同じく断る（PHY-19）', () => {
    expect(SETTING_KEYS.filter(isSingleOnly)).toEqual(['shaft', 'from']);
    for (const changes of [{ shaft: 0.5 }, { from: 'kick' }] as const) expect(wrong(ROTARY, changes)).toHaveLength(1);
    expect(wrong(ROTARY, { shaft: 0, from: 'running' })).toEqual([]);
  });
});

describe('ロータリーの圧縮比は 4〜14（10.4）', () => {
  it('組み立てと、欄に示す範囲と、読み取りが、同じ端で断る。ピストンの範囲は変わらない', () => {
    const [accepted, readable] = [(ratio: number) => wrong(ROTARY, { ratio }).length === 0, (text: string) => readNumber('ratio', text, LAYOUT) !== null];
    expect([3.99, 4, 10, 14, 14.01, 25].map(accepted)).toEqual([false, true, true, true, false, false]);
    expect(['3.99', '4', '10', '14', '14.01', '25'].map(readable)).toEqual([false, true, true, true, false, false]);
    expect([rangeOf('ratio', LAYOUT), rangeOf('ratio'), readNumber('ratio', '25')]).toEqual([['4', '14'], ['4', '25'], 25]);
    for (const layout of PISTON_LAYOUTS) for (const key of ['ratio', 'mass'] as const) expect(rangeFor(key, layout)).toBe(BUILD_RANGES[key]);
    for (const key of ['inertia', 'mass', 'weight', 'shaft', 'rpm'] as const) expect(rangeFor(key, LAYOUT)).toBe(BUILD_RANGES[key]);
  });

  it('14 を越えたまま替えると、わけを添えて断る。形の検査まで進まない', () => {
    for (const ratio of [3, 14.05, 25]) expect(wrong('idle-1', { ...weightsFor(LAYOUT), layout: LAYOUT, ratio })).toEqual(['rotor.compressionRatio ロータリーの圧縮比は、4 以上 14 以下にしてください。']);
  });

  it('範囲の端の組み合わせでも、組み立てて動かせる', () => {
    let count = 0;
    for (const ratio of [4, 14]) for (const rpm of [100, 6000]) for (const throttle of [0, 1]) for (const mass of [0.01, 5]) {
      const player = createPlayer(moved('idle-1', LAYOUT, { ratio, rpm, throttle, mass }));
      expect(player.step()).toBeUndefined();
      expect([player.halt, player.latest]).toEqual([null, 1]);
      count += 1;
    }
    expect(count).toBe(16);
  });
});

describe('標準と違う値（UI-08、AD-57）', () => {
  const list = (settings: Settings, controls: Partial<Controls> = {}): string[] =>
    changesFrom(settings, { ...build(settings.layout === LAYOUT ? ROTARY : 'idle-1', settings).engine.definition.start, ...controls } as Controls).map(({ kind, key }) => `${kind} ${key}`);

  it('開いただけなら、並びだけ。質量とおもりは、ロータリーの標準と比べる', () => {
    const settings = settingsOf(ROTARY);
    expect(list(settings)).toEqual(['setting layout']);
    expect(list({ ...settings, mass: 1, weight: 0.5, ratio: 12 })).toEqual(['setting layout', 'setting ratio', 'setting mass', 'setting weight']);
    // ピストンの標準の値は、ロータリーでは「違う値」
    expect(list({ ...settings, ...weightsFor('1') })).toEqual(['setting layout', 'setting mass', 'setting weight']);
    expect(list(settings, { throttle: 0.5, spark: false })).toEqual(['setting layout', 'control throttle', 'control spark']);
    expect([standardFor(settings).mass, standardFor(settings).weight, standardFor(STANDARD).mass, standardFor(STANDARD).weight]).toEqual([0.84, 1, 0.25, 0.5]);
  });

  it('ピストンどうしの組み替えは、いままでどおり。形をまたぐのは、ロータリーとの間だけ（SHR-05）', () => {
    for (const layout of PISTON_LAYOUTS) {
      expect(weightsFor(layout)).toEqual({ mass: STANDARD.mass, weight: STANDARD.weight });
      expect([isSameShape(layout, '1'), isSameShape(layout, LAYOUT), isSameShape(LAYOUT, layout)]).toEqual([true, false, false]);
    }
    expect([isSameShape(LAYOUT, LAYOUT), WEIGHT_KEYS]).toEqual([true, ['mass', 'weight']]);
    expect(differing(settingsOf(ROTARY), STANDARD)).toEqual(['layout', 'mass', 'weight']);
  });
});

describe('ロータリーの文（GEN-05、10.6）', () => {
  it('質量は「ローターの質量」で、「（合計）」は付けない。始め方は、吸気の始まり', () => {
    for (const language of LANGUAGE_IDS) {
      const text = TEXTS[language];
      const { settings } = text;
      expect(nameSetting(text, 'mass', settingsOf(ROTARY))).toBe(settings.rotorMass);
      expect(MULTI.map((layout) => nameSetting(text, 'mass', { ...STANDARD, layout }))).toEqual(MULTI.map(() => settings.total(settings.names.mass)));
      expect(new Set(LAYOUT_IDS.map((id) => writeSetting(text, 'layout', id))).size).toBe(LAYOUT_IDS.length);
    }
    expect([nameSetting(TEXTS.ja, 'mass', settingsOf(ROTARY)), nameSetting(TEXTS.en, 'mass', settingsOf(ROTARY))]).toEqual(['ローターの質量', 'Rotor mass']);
    expect([writeSetting(TEXTS.ja, 'layout', LAYOUT), writeSetting(TEXTS.en, 'layout', LAYOUT), TEXTS.ja.samples[ROTARY], TEXTS.en.samples[ROTARY]]).toEqual(['ロータリー', 'Rotary', 'ロータリーのアイドル', 'Rotary idle']);
  });

  it('図と計測と一覧の文に、ピストンの言葉も 720° も残っていない。ピストンの実験の文は、元のまま（SHR-05、3aB-09）', () => {
    const PISTON_WORDS = { ja: /気筒|ピストン|クランク|弁|死点|往復|番|720/, en: /cylinder|cyl\.|piston|crank|valve|dead center|reciprocating|720/i };
    for (const language of LANGUAGE_IDS) {
      const text = textFor(language, sampleEngine(ROTARY));
      const { cylinder, figures, wave, row, pv, rotary: t, meters } = text;
      const written = [
        cylinder.title, cylinder.name(2), cylinder.short(3), cylinder.detail(1, 'x'), figures.names.row, wave.marks.intake, wave.marks.exhaust, wave.note, wave.torqueNote, wave.cylinderNote(2),
        row.axis, row.note, row.item(1, text.strokes.intake, true, '10°', '530°'), pv.note, ...Object.values(meters.of).map((of) => of(3)), t.note, t.intake, t.exhaust, t.describe([t.room(cylinder.name(1), text.strokes.intake, true)]),
      ].join(' ');
      expect(written, language).not.toMatch(PISTON_WORDS[language]);
      for (const id of PISTONS) expect(textFor(language, sampleEngine(id)), id).toBe(TEXTS[language]);
    }
    const ja = textFor('ja', sampleEngine(ROTARY));
    expect([1, 2, 3].map((n) => [ja.cylinder.name(n), ja.cylinder.short(n), ja.meters.of.angle(n)])).toEqual([['A 室', 'A', 'A 室の角度'], ['B 室', 'B', 'B 室の角度'], ['C 室', 'C', 'C 室の角度']]);
    const en = textFor('en', sampleEngine(ROTARY));
    expect([en.cylinder.name(2), en.meters.of.pressure(3), en.figures.names.row]).toEqual(['Chamber B', 'Ch. C pressure', 'Strokes']);
  });
});

describe('共有 URL は、設計書 10.10 の 4 まで、作らず、開かない（SHR-01）', () => {
  it('`rotary-1` は知らない実験、`layout:rotary` は読めない値として断る', () => {
    const problem = (text: string): string => {
      const result = decodeShare(text);
      return result.ok ? 'ok' : result.problem;
    };
    expect(problem('v=1&e=rotary-1')).toBe('unknown-sample');
    for (const id of SHARED_IDS) expect([id, problem(`v=1&e=${id}&set=layout:rotary`)]).toEqual([id, 'unreadable']);
    expect(problem('v=1&e=idle-1&set=layout:4')).toBe('ok');
  });
});

describe('再生（STP-04・09・11・16、ENG-08）', () => {
  const PERIOD = 1080;
  const always = (): boolean => true;
  const playerOf = (): Player => createPlayer(sampleEngine(ROTARY));
  const at = ({ record: { state } }: Player): number => totalAngle(state, PERIOD);
  function settle(player: Player): void {
    while (player.isBusy) player.advance(1, always);
  }

  it.each([[0, [270, 540, 810, 1080]], [1, [90, 360, 630, 900]], [2, [180, 450, 720, 990]]] as const)('「次の行程」は、%d 番目の部屋の 270° の境目で止まる', (room, stops) => {
    const player = playerOf();
    const seen = stops.map(() => {
      player.nextStroke(room);
      settle(player);
      return at(player);
    });
    expect(seen).toEqual(stops);
  });

  it('10 サイクルは 10,800° で終わり、`Step` の繰り返しとビットまで同じ。行程の途中からでも、同じだけ進む', () => {
    const [player, stepped] = [playerOf(), playerOf()];
    player.skip(10);
    expect(player.progress).toEqual({ done: 0, whole: 10 });
    settle(player);
    expect([player.latest, at(player), player.record.state.cycle, player.record.state.angle]).toEqual([720, 10_800, 10, 0]);
    for (let i = 0; i < 720; i += 1) stepped.step();
    expect(JSON.stringify(player.recordAt(720))).toBe(JSON.stringify(stepped.recordAt(720)));
    const halfway = playerOf();
    for (let i = 0; i < 7; i += 1) halfway.step();
    halfway.skip(10);
    settle(halfway);
    expect(at(halfway)).toBe(105 + 10_800);
  }, 30_000);

  it('まとめて進める 100 サイクルを、序盤・中盤・終盤で止められる。止めた後に、余分に進まない', () => {
    const player = playerOf();
    for (const cycle of [1, 50, 98]) {
      // 前に止めた所までは、記録をたどるだけなので早い
      player.seek(0);
      player.skip(100);
      // 1 回の描画に、30 区間まで
      for (let i = 0; player.progress !== null && player.progress.done < cycle; i += 1) {
        if (i > 1000) throw new Error('進まない');
        let left = 30;
        player.advance(1 / 60, () => (left -= 1) >= 0);
      }
      const { latest } = player;
      player.pause();
      settle(player);
      expect([player.motion, player.record.position, player.latest, player.halt, player.progress], String(cycle)).toEqual(['still', latest, latest, null, null]);
      expect([at(player), latest >= cycle * 72, latest < (cycle + 1) * 72]).toEqual([latest * 15, true, true]);
    }
  }, 120_000);

  it('できごとは、部屋の番号と、ポートの開閉で返る', () => {
    const player = playerOf();
    player.skip(1);
    settle(player);
    const events = Array.from({ length: 72 }, (_, i) => player.recordAt(i + 1)).flatMap(({ events: each }) => each.map(({ kind, cylinder }) => `${kind} ${cylinder}`));
    for (const kind of ['intake-open', 'intake-close', 'exhaust-open', 'exhaust-close', 'spark']) for (const room of [0, 1, 2]) expect(events.filter((each) => each === `${kind} ${room}`), `${kind} ${room}`).toHaveLength(1);
  });

  it('同じ値の定義は、どこから組み立てても、同じ結果になる（ENG-02）', () => {
    const [one, other] = [createPlayer(moved('six-1', LAYOUT)), createPlayer(engineOf({ ...rotary(), name: sampleEngine(ROTARY).definition.name }))];
    for (let i = 0; i < 80; i += 1) {
      one.step();
      other.step();
    }
    expect(JSON.stringify(one.record.state)).toBe(JSON.stringify(other.record.state));
  });
});
