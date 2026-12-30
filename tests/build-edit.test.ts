import { describe, expect, it } from 'vitest';
import { checkDefinition, type Controls, createSession, type Engine, type Fields, limitsOf, MAX_LETTERS } from '../src/engine';
import { MODELS } from '../src/samples';
import { changeFuel, changeLayout } from '../src/share/change';
import { build, buildEngine, CONTROL_KEYS, type Origin, type Settings, settingsFrom, settingsOf, SINGLE_ONLY } from '../src/share/experiment';
import { differencesOf, type Field, FIELDS, fieldsIn, PART_KEYS, partsOf, type Place, valueOf } from '../src/share/fields';
import { LAYOUT_IDS } from '../src/share/layout';
import { BUILD_TEXTS, entryText, rangeText, readEntry, shortValue, unitAt } from '../src/text';
import { copyOf } from '../src/ui/model/copy';
import { definitionOf, isUneven, pathsOf, type Readable, restored, withOptional, withValue, writtenAt } from '../src/ui/model/edit';
import { laidOut, readJson, valueAt } from '../src/ui/model/json-text';
import { sceneAngle, sceneOf } from '../src/ui/model/scene';
import { full, KINDS, pathsIn, put, randomDefinition, SOURCES } from './definitions';
import { belted, engineOf, type Json, randomNumbers, SAMPLE_IDS } from './helpers';

// 「作る」の、欄の書き方と、作りかけの書き換えと、写し方（docs/architecture.md 11.3・11.5・11.9）。

const ja = BUILD_TEXTS.ja;
const field = (place: Place): Field => FIELDS.find((each) => each.place === place) as Field;
/** 読めた作りかけ */
const opened = (text: string): Readable => {
  const read = readJson(text);
  if (!read.ok) throw new Error(JSON.stringify(read.trouble));
  return { text, json: read.value as Fields, root: read.root };
};
const openedFrom = (json: unknown): Readable => opened(laidOut(json));
const isNumeric = ({ kind }: Field): boolean => kind === 'number' || kind === 'share';

describe('欄の数の書き方と読み方（BLD-02、11.3）', () => {
  it('どの定義のどの欄も、見せた文字を読み直すと、同じ値になる', () => {
    const next = randomNumbers(311);
    for (const json of [...SOURCES, ...KINDS.map((kind) => randomDefinition(kind, next))]) {
      const readable = openedFrom(json);
      for (const each of fieldsIn(json).filter((one) => isNumeric(one) || one.kind === 'text' || one.kind === 'ids')) {
        const shown = entryText(each.kind, valueOf(json, each), writtenAt(readable, each) as string);
        expect([each.place, JSON.parse(readEntry(each.kind, shown) as string)]).toEqual([each.place, valueOf(json, each)]);
      }
    }
    // 割合は % で書いても、1 つの桁も失わない
    for (let i = 0; i < 3000; i += 1) {
      const value = next() * 10 ** Math.floor(next() * 12 - 9);
      expect(Number(readEntry('share', entryText('share', value, '')))).toBe(value);
    }
  });

  it('全角も、正しいところの区切りも読む。途中のものは読まない', () => {
    const read = (typed: string): string | null => readEntry('number', typed);
    expect(['70', ' 70.5 ', '１，０００', '1,000', '−5', '－5', '+5', '.5', '1e3', '0.10'].map(read)).toEqual(['70', '70.5', '1000', '1000', '-5', '-5', '5', '0.5', '1000', '0.1']);
    for (const typed of ['', ' ', '-', '.', '0.', '1.', '1e', '1,00', '1,0000', '01,000', '0x10', 'NaN', 'Infinity', '1e999', '七十', '1 2', '70mm', '--5']) expect([typed, read(typed)]).toEqual([typed, null]);
    expect([readEntry('share', '12.4'), readEntry('share', '１２．４'), readEntry('share', '7')]).toEqual(['0.124', '0.124', '0.07']);
    expect([readEntry('text', ' 名前 "x"'), readEntry('ids', '')]).toEqual(['" 名前 \\"x\\""', '""']);
  });

  it('書けない値は、書いてある文字のまま見せる', () => {
    expect([entryText('number', '70', '"70"'), entryText('share', null, 'null'), entryText('number', Infinity, '1e999'), entryText('number', 70, '70.0'), entryText('text', 5, '5'), entryText('number', undefined, '')]).toEqual(['"70"', 'null', '1e999', '70.0', '5', '']);
  });

  it('範囲と単位。形と、ほかの値に合わせる', () => {
    const ranges = (json: Json, places: readonly Place[]): readonly string[] => {
      const limits = limitsOf(json);
      return places.map((place) => [rangeText(ja, json, field(place), limits.get(place), MAX_LETTERS.name), unitAt(ja, place)].join(' ').trim());
    };
    expect(ranges(full('idle-1'), ['name', 'cylinders.bore', 'cylinders.rod', 'start.throttle', 'start.load', 'start.from', 'balancer.shaft', 'intake.area'])).toEqual(['1〜100 文字', '20〜200 mm', '65〜325 mm', '0〜100 %', '0〜1,000 N·m', '', '0〜100 %', '38.5〜1,154.5 mm²']);
    expect(ranges(full('belt-1'), ['belt.slip', 'belt.lift'])).toEqual(['-8〜8 の整数 コマ', '1〜15 mm']);
    expect(ranges(full('six-1'), ['start.from', 'balancer.shaft'])).toEqual(['1 気筒のときだけ', '1 気筒のときだけ %']);
    const uneven = full('twin-1');
    uneven.cylinders[1].bore = 60;
    expect(ranges(uneven, ['intake.area'])).toEqual(['先に内径をそろえてください mm²']);
    expect(ranges(put(full('idle-1'), ['cylinders', 0, 'stroke'], 'x'), ['cylinders.rod'])).toEqual(['行程の 1〜5 倍 mm']);
    // 2 つの言語とも、どの欄にも、文字を入れる所の横に、何かが書いてある
    for (const t of Object.values(BUILD_TEXTS)) {
      for (const json of SOURCES) {
        const limits = limitsOf(json);
        for (const each of fieldsIn(json).filter((one) => isNumeric(one) || one.kind === 'text' || one.kind === 'ids')) expect([each.place, rangeText(t, json, each, limits.get(each.place), 30)]).not.toEqual([each.place, '']);
      }
    }
  });

  it('写した元の値は、長い数を 7 桁で書く。% と ° は数に付け、選ぶものは名前で書く', () => {
    const names = (value: string): string | undefined => ({ diesel: '軽油' })[value];
    const short = (place: Place, value: unknown): string => shortValue(ja, field(place), value, names);
    expect([short('cylinders.bore', 38.52190742), short('start.throttle', 0.124), short('intake.open', -10), short('crankshaft.inertia', 1234.5), short('fuel', 'diesel'), short('octane', undefined), short('start.rpm', '1000')]).toEqual(['38.52191', '12.4%', '-10°', '1,234.5', '軽油', '無し', '1000']);
  });
});

describe('欄で変えたことを、JSON に書く（BLD-02・03）', () => {
  it('どの欄を変えても、その値だけが変わり、ほかの文字は 1 字も変わらない。気筒の値は、全気筒に書く', () => {
    for (const json of SOURCES) {
      // 手で書いたように、空白と順番と、知らない項目を混ぜる
      const text = `${JSON.stringify({ 'intake.area': 1, ...json }, null, '\t').replaceAll('": ', '" :  ')}\n\n`;
      const readable = opened(text);
      for (const each of fieldsIn(readable.json).filter(({ kind }) => kind !== 'layout')) {
        const next = withValue(readable, each, null, '0.0617') as string;
        const paths = pathsOf(readable.json, each);
        expect(paths.length).toBe(each.place.startsWith('cylinders.') && each.kind !== 'ids' ? json.cylinders.length : 1);
        const expected = paths.reduce((made, path) => put(made, path as (string | number)[], 0.0617), readable.json as Json);
        expect(readJson(next)).toMatchObject({ ok: true, value: expected });
        // 書いた文字を、元の文字に戻すと、全体が元のとおり
        const back = opened(next);
        expect(paths.reduceRight((made, path) => made.replace(new RegExp(`("${String(path.at(-1))}" : {2})0\\.0617`), `$1${JSON.stringify(valueAt(readable.json, path))}`), back.text)).toBe(text);
      }
    }
  });

  it('気筒の ID は、その気筒だけに書く。並びと、書く所の無いものは、書かない', () => {
    const twin = openedFrom(full('twin-1'));
    const ids = (text: string | null): readonly unknown[] => (opened(text as string).json.cylinders as Json[]).map(({ id }) => id);
    expect([ids(withValue(twin, field('cylinders.id'), 1, '"右"')), ids(withValue(twin, field('cylinders.id'), 0, '"左"'))]).toEqual([['1', '右'], ['左', '2']]);
    expect(pathsOf(twin.json, field('layout'))).toEqual([]);
    expect(writtenAt(twin, field('layout'))).toBeNull();
    expect(withValue(openedFrom({ intake: 3 }), field('intake.open'), null, '1')).toBeNull();
    expect(pathsOf({ cylinders: 'x' }, field('cylinders.bore'))).toEqual([]);
  });

  it('気筒で値が違うかは、寸法でも、書いていないものでも分かる。欄で変えると、そろう', () => {
    const json = full('twin-1');
    json.cylinders[1].bore = 60;
    delete json.cylinders[0].rod;
    const readable = openedFrom(json);
    expect(['cylinders.bore', 'cylinders.rod', 'cylinders.stroke', 'cylinders.id', 'intake.open'].map((place) => isUneven(readable, field(place as Place)))).toEqual([true, true, false, false, false]);
    expect(isUneven(opened(withValue(readable, field('cylinders.bore'), null, '55') as string), field('cylinders.bore'))).toBe(false);
  });

  it('「計算する」を入れると、項目を足し、切ると、まるごと消す', () => {
    const idle = openedFrom(full('idle-1'));
    const on = opened(withOptional(idle, 'octane', true));
    const both = opened(withOptional(on, 'belt', true));
    expect([on.json.octane, both.json.belt]).toEqual([100, { slip: 0, lift: full('belt-1').belt.lift }]);
    expect(opened(withOptional(opened(withOptional(both, 'octane', false)), 'belt', false)).json).toEqual(idle.json);
    // 初めの値のままで、動かせる
    for (const text of [on.text, withOptional(idle, 'belt', true)]) expect(checkDefinition(readJson(text).ok ? JSON.parse(text) : null).ok).toBe(true);
    expect(opened(withOptional(idle, 'octane', true, 85)).json.octane).toBe(85);
  });
});

describe('写した元に戻す（UI-08、3bB-03）', () => {
  it('どの欄を変えても、「戻す」で、写した元の数そのものになる。6 気筒の長い数も', () => {
    for (const sample of SAMPLE_IDS) {
      const origin = definitionOf({ sample, settings: settingsOf(sample) });
      const readable = openedFrom({ format: 'engine-lens-engine', version: 1, ...origin });
      for (const each of fieldsIn(readable.json).filter((one) => isNumeric(one) || one.kind === 'switch' || one.kind === 'ids')) {
        const changed = opened(withValue(readable, each, null, each.kind === 'switch' ? 'false' : each.kind === 'ids' ? '"別"' : '0.0617') as string);
        const [difference] = differencesOf(origin, changed.json);
        if (difference === undefined) throw new Error(`${sample} ${each.place} の違いが出ません`);
        expect([sample, each.place, difference.canRestore ? restored(changed, difference, origin) : readable.text]).toEqual([sample, each.place, readable.text]);
      }
    }
  });

  it('写した元に無い計算は消し、消した計算は、まるごと戻す', () => {
    const [idle, belt] = [full('idle-1'), full('belt-1')];
    const back = (origin: Json, now: Json): Json => {
      const [difference] = differencesOf(origin, now);
      return opened(restored(openedFrom(now), difference!, origin) as string).json;
    };
    expect(back(idle, { ...idle, octane: 95 })).toEqual(idle);
    expect(back(idle, { ...idle, belt: { slip: 3, lift: 9 } })).toEqual(idle);
    const { belt: _belt, ...without } = belt;
    expect(back(belt, without)).toEqual(belt);
    // 値だけが違えば、その値だけを戻す
    expect(back(belt, { ...belt, belt: { slip: -8, lift: 9 } })).toEqual({ ...belt, belt: { slip: belt.belt.slip, lift: 9 } });
  });

  it('戻せない違い（燃料、並び、固定の値、意味の違う進角）は、何もしない', () => {
    const idle = full('idle-1');
    const diesel = changeFuel(idle, 'diesel');
    const readable = openedFrom(diesel);
    const differences = differencesOf(idle, diesel);
    expect(differences.length).toBeGreaterThan(5);
    for (const each of differences) expect(restored(readable, each, idle)).toBeNull();
  });
});

/** 動いた記録の、文字にしたもの。ビットまで同じかを比べる */
function runOf(engine: Engine, steps: number): string {
  const session = createSession(engine);
  for (let i = 0; i < steps && session.step() === null; i += 1);
  return JSON.stringify(session.current);
}
/** 実験を写した作りかけ */
const copied = (origin: Origin, controls: Controls | null = null): Json => JSON.parse(copyOf(definitionOf(origin), controls, '写し', origin).text);

describe('写す（BLD-01）', () => {
  it('実験を写して、何も変えずに動かすと、元とビットまで同じ。15 の実験で', () => {
    for (const sample of SAMPLE_IDS) {
      const settings = settingsOf(sample);
      const json = copied({ sample, settings });
      expect([Object.keys(json).slice(0, 3), json.name]).toEqual([['format', 'version', 'name'], '写し']);
      const [engine, original] = [engineOf(json), build(sample).engine];
      expect({ ...engine.definition, name: original.definition.name }).toEqual(original.definition);
      expect(runOf(engine, 30)).toBe(runOf(original, 30));
      expect(pathsIn(json).every((path) => valueAt(json, path) !== undefined)).toBe(true);
    }
  });

  it('組み替えの値と、いまの操作の値も、そのまま写す。組める並びのすべてで（付録 I.4）', () => {
    for (const layout of LAYOUT_IDS) {
      const settings: Settings = { ...settingsOf('idle-1'), layout, inertia: 0.123, ratio: 9.1, weight: 0.3, ...SINGLE_ONLY, rpm: 1500 };
      const controls = { throttle: 0.31, load: 2, advance: 15, spark: true } satisfies Controls;
      const copy = copied({ sample: 'idle-1', settings }, controls);
      const rebuilt = buildEngine('idle-1', { ...settings, ...controls });
      if (!rebuilt.ok) throw new Error(JSON.stringify(rebuilt.diagnostics));
      expect({ ...engineOf(copy).definition, name: '' }).toEqual({ ...rebuilt.engine.definition, name: '' });
      expect(copy.start).toEqual({ from: 'running', rpm: 1500, ...controls });
      expect(runOf(engineOf(copy), 12)).toBe(runOf(rebuilt.engine, 12));
    }
  });

  it('写した元は、組み立てたときの値。いまの操作の値は混ぜない', () => {
    const origin: Origin = { sample: 'idle-1', settings: settingsOf('idle-1') };
    const draft = copyOf(definitionOf(origin), { throttle: 1, load: 3, advance: 10, spark: true }, 'x', origin);
    expect(draft.origin).toBe(origin);
    expect(differencesOf(definitionOf(origin), JSON.parse(draft.text)).map(({ field: { place }, before, now }) => [place, before, now])).toEqual([['name', definitionOf(origin).name, 'x'], ['start.throttle', 0.124, 1], ['start.load', 0, 3]]);
  });

  it('自分のエンジンの値は、実験なら、組み替えの値と同じ。質量は合計', () => {
    for (const sample of SAMPLE_IDS) {
      const [{ mass, ...own }, { mass: whole, ...rest }] = [settingsFrom(build(sample).engine.definition), settingsOf(sample)];
      expect([sample, own]).toEqual([sample, rest]);
      expect(Math.abs(mass / whole - 1)).toBeLessThan(1e-12);
    }
    expect(() => settingsFrom({ ...full('six-1'), cylinders: full('six-1').cylinders.slice(0, 5) })).toThrow('動かせない並びです');
    const next = randomNumbers(5);
    for (const kind of KINDS) {
      const json = randomDefinition(kind, next);
      const settings = settingsFrom(json);
      for (const key of CONTROL_KEYS) expect(settings[key]).toBe(json.start[key]);
      expect([settings.inertia, settings.from, settings.octane, settings.slip, settings.wall]).toEqual([json.crankshaft.inertia, json.start.from, json.octane, json.belt?.slip, json.wallTemperature]);
    }
  });
});

describe('図の、止まった瞬間（11.5）', () => {
  it('部品ごとに決めた角度。1 サイクルの中', () => {
    const angles = (json: Json): Json => Object.fromEntries(PART_KEYS.map((part) => [part, sceneAngle(engineOf(json), part)]));
    expect(angles(full('idle-1'))).toMatchObject({ whole: 60, cylinder: 60, crank: 60, intake: 105, exhaust: 615, start: 350 });
    expect(angles(full('rotary-1'))).toMatchObject({ whole: 90, rotor: 90, crank: 90 });
    expect(angles(full('hydrogen-idle-1'))).toMatchObject({ extra: 615 });
    for (const json of SOURCES) {
      const engine = engineOf(json);
      for (const { key } of partsOf(json)) {
        const { state, events, elapsed } = sceneOf(engine, key);
        expect(state.angle >= 0 && state.angle < engine.period).toBe(true);
        expect([events, elapsed]).toEqual([[], null]);
      }
    }
  });

  it('ベルトは、当たるなら当たる角度、当たらないなら、すき間のいちばん狭い角度', () => {
    const near = (slip: number): number => sceneAngle(engineOf(belted(slip)), 'extra');
    const clearance = (slip: number): number => {
      const { valveTrain } = engineOf(belted(slip));
      return Math.min(...Object.values(valveTrain!.valleys).flat().map((each) => each.clearance));
    };
    expect([clearance(0) > 0, clearance(8) > 0]).toEqual([true, false]);
    const [contact] = engineOf(belted(8)).valveTrain!.contacts;
    expect(near(8)).toBe(((contact!.from.angle % 720) + 720) % 720);
    const lowest = Object.values(engineOf(belted(0)).valveTrain!.valleys).flat().find((each) => each.clearance === clearance(0));
    expect(near(0)).toBe(((lowest!.angle % 720) + 720) % 720);
  });
});

it('並びを替えた作りかけも、同じ道で読める（MODELS のどの実験からでも）', () => {
  for (const sample of Object.values(MODELS).flat()) {
    for (const layout of LAYOUT_IDS) expect(readJson(laidOut(changeLayout(full(sample), layout, true))).ok).toBe(true);
  }
});
