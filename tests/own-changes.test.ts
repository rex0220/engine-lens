import { describe, expect, it } from 'vitest';
import { type ControlKey, type Controls, createSession, type Fields, initialState, parseEngine } from '../src/engine';
import { FUELS } from '../src/engine/definition/limits';
import { changeFuel, changeLayout } from '../src/share/change';
import { type Origin, settingsOf } from '../src/share/experiment';
import { FIELDS } from '../src/share/fields';
import { LAYOUT_IDS, layoutOf } from '../src/share/layout';
import { TEXTS, textFor } from '../src/text';
import { definitionOf } from '../src/ui/model/edit';
import { isRunning } from '../src/ui/model/draft';
import { laidOut } from '../src/ui/model/json-text';
import { notesOf, omissionOf } from '../src/ui/model/notes';
import { type OwnChange, ownChangesFrom, valueDifferences } from '../src/ui/model/own-changes';
import { intakeLagOf, isGearWide } from '../src/ui/model/rotary';
import { volumesOf } from '../src/ui/model/volumes';
import { full, KINDS, put, randomDefinition } from './definitions';
import { engineOf, type Json, randomNumbers, SAMPLE_IDS } from './helpers';

// 自分のエンジンの、写した元と違う値と、注意（UI-08・BLD-05・BLD-06、docs/architecture.md 11.6・11.9）。

const originOf = (sample: Origin['sample']): Origin => ({ sample, settings: settingsOf(sample) });
const startOf = (json: Json): Controls => initialState(engineOf(json)).controls;
/** 違いを、短く書く */
const brief = (changes: readonly OwnChange[]): readonly unknown[] =>
  changes.map((change) => {
    if (change.kind === 'control') return ['control', change.field.place, change.before, change.now];
    if (change.kind === 'other') return ['other', change.field.place, change.now, change.instead.field.place, change.instead.before];
    const { difference: { field, before, now }, isStart, canRestore } = change;
    return [isStart ? 'start' : 'definition', field.place, before, now, canRestore];
  });
/** その定義から、並びか燃料を 1 つ替える、すべての替え方と、選び直す仕方 */
const routesFrom = (json: Json): readonly { readonly name: string; readonly go: (json: Fields) => Fields; readonly back: (json: Fields) => Fields }[] => {
  const [home, usual] = [layoutOf(json)!, json.fuel as (typeof FUELS)[number]];
  return [
    ...FUELS.filter((fuel) => fuel !== usual).map((fuel) => ({ name: fuel, go: (now: Fields) => changeFuel(now, fuel), back: (now: Fields) => changeFuel(now, usual) })),
    ...LAYOUT_IDS.filter((layout) => layout !== home).flatMap((layout) => [true, false].map((isEach) => ({ name: `${layout} ${isEach}`, go: (now: Fields) => changeLayout(now, layout, isEach), back: (now: Fields) => changeLayout(now, home, isEach) }))),
  ];
};
const seen = (origin: Json, json: Json, controls: Partial<Controls> = {}): readonly unknown[] => brief(ownChangesFrom(origin, json, { ...startOf(json), ...controls } as Controls));

describe('写した元と違う値（UI-08、11.6 の 4 つの違い）', () => {
  const idle = full('idle-1');

  it('違いが無ければ空。名前と気筒の ID は、数えない', () => {
    for (const id of SAMPLE_IDS) expect([id, seen(full(id), full(id))]).toEqual([id, []]);
    expect(seen(idle, put({ ...idle, name: '別の名前' }, ['cylinders', 0, 'id'], '前'))).toEqual([]);
    expect(definitionOf(originOf('six-1'))).toEqual(engineOf(full('six-1')).definition);
  });

  it('定義の値、いまの操作、初めの値だけの 3 つを分ける', () => {
    const json = put(put(idle, ['cylinders', 0, 'bore'], 80), ['start', 'throttle'], 0.5);
    expect(seen(idle, json)).toEqual([['definition', 'cylinders.bore', 70, 80, true], ['control', 'start.throttle', 0.124, 0.5]]);
    // つまみを、写した元の値に合わせると、初めの値だけの違いになる
    expect(seen(idle, json, { throttle: 0.124 })).toEqual([['definition', 'cylinders.bore', 70, 80, true], ['start', 'start.throttle', 0.124, 0.5, true]]);
    // 初めの値は同じで、いまの操作だけが違う
    expect(seen(idle, idle, { load: 3, spark: false } as Partial<Controls>)).toEqual([['control', 'start.load', 0, 3], ['control', 'start.spark', true, false]]);
  });

  it('始め方と回転数は、操作でないので、定義の違い', () => {
    expect(seen(idle, put(put(idle, ['start', 'rpm'], 700), ['start', 'from'], 'kick'))).toEqual([['definition', 'start.from', 'running', 'kick', true], ['definition', 'start.rpm', 1000, 700, true]]);
  });

  it('燃料が違うと、操作は対にして並べ、「戻す」は出さない。負荷だけは、同じ意味', () => {
    const oil = changeFuel(idle, 'diesel') as Json;
    const changes = seen(idle, put(oil, ['start', 'load'], 2));
    expect(changes.slice(-4)).toEqual([
      ['other', 'start.amount', oil.start.amount, 'start.throttle', 0.124],
      ['control', 'start.load', 0, 2],
      ['other', 'start.advance', oil.start.advance, 'start.advance', 10],
      ['other', 'start.injection', true, 'start.spark', true],
    ]);
    expect(changes[0]).toEqual(['definition', 'fuel', 'gasoline', 'diesel', true]);
    // 軽油からガソリンへも
    const back = changeFuel(full('diesel-idle-1'), 'gasoline') as Json;
    expect(seen(full('diesel-idle-1'), back).slice(-3).map((each) => (each as unknown[]).slice(0, 2))).toEqual([['other', 'start.throttle'], ['other', 'start.advance'], ['other', 'start.spark']]);
    // 水素とガソリンは、同じ操作
    expect(seen(idle, changeFuel(idle, 'hydrogen') as Json).some((each) => (each as unknown[])[0] === 'other')).toBe(false);
  });

  it('並びと燃料は、「作る」で選び直せる。形が違って片方に無い値には、戻す所が無い', () => {
    const wankel = changeLayout(idle, 'rotary', true) as Json;
    const changes = seen(idle, wankel) as readonly (readonly unknown[])[];
    expect(changes.find(([, place]) => place === 'layout')).toEqual(['definition', 'layout', '1', 'rotary', true]);
    expect(changes.find(([, place]) => place === 'cylinders.bore')).toEqual(['definition', 'cylinders.bore', 70, undefined, false]);
    expect(changes.filter(([, place]) => place === 'balancer.counterweight').map(([, , before, now, can]) => [before === undefined, now === undefined, can])).toEqual([[true, false, false], [false, true, false]]);
    // 書かなくてもよい項目は、写した元に無くても、消して戻せる
    expect(seen(idle, { ...idle, octane: 90 })).toEqual([['definition', 'octane', undefined, 90, true]]);
  });

  it('並びか燃料を替えて、増えた値と無くなった値には、戻す所が無い。選び直すと、増えた値は無くなり、残る違いは、どれも戻せる（3bS-03、HLP-06）', () => {
    const counts = { 替え方: 0, 増えた: 0, 無くなった: 0, 残った: 0 };
    for (const sample of SAMPLE_IDS) {
      const origin = full(sample);
      for (const { name, go, back } of routesFrom(origin)) {
        counts.替え方 += 1;
        const there = go(origin);
        const isChosen = (place: string): boolean => place === 'layout' || place === 'fuel';
        for (const each of valueDifferences(origin, there).filter(({ field }) => !isChosen(field.place))) {
          if (each.before !== undefined && each.now !== undefined) continue;
          counts[each.before === undefined ? '増えた' : '無くなった'] += 1;
          expect([sample, name, each.field.place, each.canRestore]).toEqual([sample, name, each.field.place, false]);
        }
        const left = valueDifferences(origin, back(there));
        counts.残った += left.length;
        expect([sample, name, left.filter(({ before, canRestore }) => before === undefined || !canRestore)]).toEqual([sample, name, []]);
      }
    }
    expect([counts.替え方, Object.values(counts).every((count) => count > 0)]).toEqual([SAMPLE_IDS.length * (FUELS.length - 1 + 2 * (LAYOUT_IDS.length - 1)), true]);
  });

  it('でたらめな定義の、どの組でも、動いているエンジンの違いがすべて出て、操作の「戻す」は、書ける値', () => {
    const random = randomNumbers(301);
    for (let i = 0; i < 60; i += 1) {
      const [origin, json] = [full(SAMPLE_IDS[i % SAMPLE_IDS.length]!), randomDefinition(KINDS[(i * 7) % KINDS.length]!, random)];
      const changes = ownChangesFrom(origin, json, json.start as Controls);
      const shown = new Set(changes.map((change) => (change.kind === 'definition' ? change.difference.field.place : change.field.place)));
      const controls: readonly string[] = ['start.throttle', 'start.amount', 'start.advance', 'start.spark', 'start.injection'];
      for (const { field, now } of valueDifferences(origin, json)) if (now !== undefined || !controls.includes(field.place)) expect([field.place, shown.has(field.place)]).toEqual([field.place, true]);
      const engine = parseEngine(json);
      if (!engine.ok) continue;
      const session = createSession(engine.engine);
      for (const change of changes) {
        if (change.kind !== 'control') continue;
        session.control({ [change.key]: change.before });
        expect((session.current.state.controls as unknown as Record<ControlKey, unknown>)[change.key]).toBe(change.before);
      }
    }
  });
});

describe('作りかけが、動いているエンジンと同じか（P52）', () => {
  const json = full('four-1');
  const engine = engineOf(json);
  const from = originOf('four-1');
  const draft = (each: Json, origin = from) => ({ text: typeof each === 'string' ? each : laidOut(each), origin });

  it('書き方でなく、値で比べる。写した元も比べる', () => {
    expect(isRunning(draft(json), engine, from)).toBe(true);
    expect(isRunning(draft(JSON.stringify(Object.fromEntries(Object.entries(json).reverse()))), engine, from)).toBe(true);
    for (const [path, value] of [[['name'], '別'], [['cylinders', 2, 'id'], 'x'], [['start', 'load'], 1], [['crankshaft', 'inertia'], 0.051]] as const) expect(isRunning(draft(put(json, path, value)), engine, from)).toBe(false);
    expect(isRunning(draft(json, originOf('idle-1')), engine, from)).toBe(false);
    expect(isRunning(draft(json, { sample: 'four-1', settings: { ...from.settings, inertia: 0.3 } }), engine, from)).toBe(false);
  });
  it('読めないものと、検査を通らないものは、違う', () => {
    for (const broken of ['', '{', '[]', 'null', JSON.stringify(put(json, ['cylinders', 0, 'bore'], 5))]) expect(isRunning(draft(broken), engine, from)).toBe(false);
  });
});

describe('注意（BLD-05、11.6 の表）', () => {
  const kinds = (json: Json): readonly string[] => notesOf(engineOf(json)).map(({ kind }) => kind);
  const [idle, wankel] = [full('idle-1'), full('rotary-1')];

  it('いつも出すもの 2 つと、足し方。計算していないことの一覧は、「値」の欄と同じ', () => {
    for (const id of SAMPLE_IDS) {
      const engine = engineOf(full(id));
      const [first, second, ...more] = notesOf(engine);
      expect([id, first, second]).toEqual([id, { kind: 'unchecked' }, { kind: 'omitted', what: omissionOf(engine) }]);
      const isPlain = engine.chambers.length === 1 && !['knock-1', 'belt-1'].includes(id) && !id.startsWith('diesel') && !id.startsWith('hydrogen') && !id.startsWith('backfire') && !id.startsWith('direct');
      expect([id, more.map(({ kind }) => kind)]).toEqual([id, isPlain ? ['optional'] : []]);
    }
    expect(new Set(SAMPLE_IDS.map((id) => omissionOf(engineOf(full(id)))))).toEqual(new Set(['gasoline', 'ignition', 'hydrogen', 'belt', 'rotary']));
  });

  it('足し方のとおりに足すと動かせ、両方だと動かせない', () => {
    const { belt } = full('belt-1');
    expect(kinds({ ...idle, octane: 90 })).toEqual(['unchecked', 'omitted']);
    expect(kinds({ ...idle, belt })).toEqual(['unchecked', 'omitted']);
    expect(parseEngine({ ...idle, octane: 90, belt }).ok).toBe(false);
  });

  it('吸気口の遅れは 1° を超えたとき。歯車は、偏心量の 3 倍に歯の高さを足したものが、横腹までのいちばん短い長さを超えるとき（3aR-01・3bA-11）', () => {
    expect([intakeLagOf(engineOf(wankel)), intakeLagOf(engineOf(idle))]).toEqual([0.25, 0]);
    expect(kinds(wankel)).toEqual(['unchecked', 'omitted']);
    // 遅れるのは、20 個に 1 個くらい（付録 I.3）
    const random = randomNumbers(303);
    const [told, small, gears]: [number[], number[], Set<boolean>] = [[], [], new Set()];
    for (let i = 0; i < 100; i += 1) {
      const json = randomDefinition('rotary', random);
      const parsed = parseEngine(json);
      if (!parsed.ok) continue;
      const { engine } = parsed;
      const notes = notesOf(engine);
      const degrees = intakeLagOf(engine);
      expect(notes.find(({ kind }) => kind === 'latePort')).toEqual(degrees > 1 ? { kind: 'latePort', degrees } : undefined);
      (degrees > 1 ? told : small).push(degrees);
      const { eccentricity, radius } = json.rotor;
      const isWide = 3 * eccentricity + (0.9 * radius) / 60.2 > radius / 2 + engine.rotor!.flank.height * 1000;
      expect([isGearWide(engine.rotor!), notes.some(({ kind }) => kind === 'gear')]).toEqual([isWide, isWide]);
      gears.add(isWide);
    }
    expect([told.length > 1, small.length > 50, Math.max(...small) <= 1, gears.size]).toEqual([true, true, true, 2]);
  });
});

describe('容積（11.6）', () => {
  it('ピストンは気筒の数だけ、ロータリーは出力軸の 2 回転に 2 室ぶん', () => {
    const cc = (json: Json): readonly number[] => Object.values(volumesOf(engineOf(json))).map((each) => Number((each * 1e6).toFixed(1)));
    expect(cc(full('idle-1'))).toEqual([27.8, 250.1, 250.1]);
    expect(cc(full('rotary-1'))).toEqual([13.9, 125.1, 250.2]);
    const [least, one, turns] = cc(full('six-1'));
    expect([least! < one!, (turns! / one!).toFixed(1)]).toEqual([true, '6.0']);
  });
});

describe('自分のエンジンの文（BLD-06、11.6 の表）', () => {
  /** 辞書の中の文を、すべて集める。関数は、いろいろな引数で呼ぶ */
  const strings = (value: unknown, path = ''): readonly (readonly [string, string])[] => {
    if (typeof value === 'string') return [[path, value]];
    if (typeof value === 'function') {
      return [true, false, 1, '1'].flatMap((given) => {
        try {
          const made: unknown = value(...Array.from({ length: value.length }, () => given));
          return typeof made === 'string' ? [[`${path}(${given})`, made] as const] : [];
        } catch {
          return [];
        }
      });
    }
    return typeof value === 'object' && value !== null ? Object.entries(value).flatMap(([key, each]) => strings(each, `${path}.${key}`)) : [];
  };
  const [plain, wankel] = [engineOf(full('idle-1')), engineOf(full('rotary-1'))];

  it.each(['ja', 'en'] as const)('替えるのは、表にある文だけ。公開済みの実験の組は、そのまま（%s、SHR-05）', (language) => {
    expect(textFor(language, plain)).toBe(TEXTS[language]);
    for (const engine of [plain, wankel]) {
      const [usual, own] = [new Map(strings(textFor(language, engine))), new Map(strings(textFor(language, engine, true)))];
      expect([...own.keys()].filter((key) => !usual.has(key) && !key.startsWith('.cutaway.enlarged'))).toEqual([]);
      const changed = [...own].filter(([key, text]) => usual.get(key) !== text).map(([key]) => key.replace(/\(.*\)$/, ''));
      expect([...new Set(changed)].sort()).toEqual([
        '.changes.standard',
        '.changes.title',
        '.compare.title',
        '.cutaway.enlarged',
        '.rotary.note',
        '.story.belt.assumed',
        '.story.belt.blocked',
        '.story.hydrogen.assumed',
        '.values.omitted.belt',
        '.values.omitted.gasoline',
        '.values.omitted.hydrogen',
        '.values.omitted.ignition',
        '.values.omitted.rotary',
      ]);
    }
  });

  it('誤った文が残らない。残る「組み替え」は、公開済みの実験でしか出ない文だけ', () => {
    const [ja, en] = (['ja', 'en'] as const).map((language) => textFor(language, plain, true));
    const wrong = strings(ja).filter(([, text]) => /組み替え|この実験/.test(text)).map(([key]) => key.replace(/\(.*\)$/, ''));
    // 実験の「組み替え」の欄と、まだ組み替えていないときの文と、組み替えの範囲の知らせ
    expect(wrong.filter((key) => !/^\.(rebuild|compare\.none|tabs\.names\.rebuild|share\.problems\.(out-of-range|unknown-sample))/.test(key))).toEqual([]);
    expect(strings(en).filter(([key, text]) => /this experiment|rebuild/i.test(text) && !/^\.(rebuild|compare\.none|tabs|share\.problems)/.test(key))).toEqual([]);
    expect([ja!.cutaway.enlarged(false), ja!.cutaway.enlarged(true)]).toEqual(['気筒の太さをいつも同じにして描いています。', '気筒の太さをいつも同じにして描いています。']);
    expect([TEXTS.ja.cutaway.enlarged(false), TEXTS.en.cutaway.enlarged(false)]).toEqual([null, null]);
    for (const text of [ja!.story.hydrogen.assumed, ja!.story.belt.assumed]) expect(text).toContain('設定した値');
  });
});

describe('違いの名前と、欄の表', () => {
  it('定義のどの項目も、欄の表にある（BLD-06）', () => {
    const places = new Set<string>(FIELDS.map(({ place }) => place));
    for (const id of SAMPLE_IDS) {
      const { format: _format, version: _version, ...json } = full(id);
      const inside = (each: Fields, head: string): readonly string[] => Object.entries(each).flatMap(([key, value]) => (Array.isArray(value) ? inside(value[0] as Fields, 'cylinders.') : typeof value === 'object' ? inside(value as Fields, `${key}.`) : [`${head}${key}`]));
      expect(inside(json, '').filter((place) => !places.has(place) && place !== 'cylinders.delay')).toEqual([]);
    }
  });
});
