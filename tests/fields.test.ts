import { describe, expect, it } from 'vitest';
import { FUELS } from '../src/engine';
import { changeFuel, changeLayout } from '../src/share/change';
import { type Difference, differencesOf, FIELDS, fieldsIn, PARTS, partsOf, pathOf, valueOf } from '../src/share/fields';
import { LAYOUT_IDS } from '../src/share/layout';
import { BUILD_TEXTS, nameField } from '../src/text';
import { at, full, KINDS, pathsIn, put, randomDefinition, SOURCES } from './definitions';
import { type Json, randomNumbers } from './helpers';

// 部品と欄の表（BLD-02・UI-08、docs/architecture.md 11.3・11.4・11.9）。

/** 圧縮比は、ピストンでもローターでも、同じ欄 */
const RATIO = /^(rotor|cylinders\.0)\.compressionRatio$/;
const placesOf = (json: Json): readonly string[] => partsOf(json).flatMap(({ fields }) => fields.map(({ place }) => place));
/** 違う値を「名前: 前 → 後」で書く。戻せるものには、しるしを付ける */
const show = (differences: readonly Difference[]): readonly string[] =>
  differences.map(({ field, form, cylinder, before, now, canRestore }) => `${nameField(BUILD_TEXTS.ja, field, form, cylinder)}: ${before === undefined ? '無し' : String(before)} → ${now === undefined ? '無し' : String(now)}${canRestore ? '［戻す］' : ''}`);

describe('欄の表（BLD-02）', () => {
  it('定義のどの値にも、欄がある。形式と版は見せるだけで、気筒の `delay` は「気筒の並び」が決める', () => {
    for (const json of [...SOURCES, ...KINDS.map((kind, i) => randomDefinition(kind, randomNumbers(500 + i)))]) {
      const shown = partsOf(json).flatMap(({ fields }) => fields).flatMap((field) => (field.place === 'layout' ? [] : (json.cylinders ?? [{}]).map((_: unknown, i: number) => pathOf(field.place as never, i).join('.'))));
      const written = pathsIn(json).map((path) => path.join('.'));
      expect(written.filter((path) => !shown.includes(path) && !/^(format|version|cylinders\.\d\.delay)$/.test(path)), json.name).toEqual([]);
      // 書いてある項目は、共有 URL にも書く
      expect(fieldsIn(json).filter(({ place }) => place !== 'layout').map((field) => valueOf(json, field)).includes(undefined), json.name).toBe(false);
    }
  });

  it('部品の表と、欄の表に、同じ欄が 1 回ずつある。URL の名前は、同じ形と燃料の中で重ならない（11.7）', () => {
    expect(Object.values(PARTS).flat().sort()).toEqual(FIELDS.map(({ place }) => place).sort());
    for (const json of [...SOURCES, { ...full('idle-1'), octane: 90, belt: { slip: 1, lift: 9 } }]) {
      const names = fieldsIn(json).map(({ own }) => own);
      expect(new Set(names).size).toBe(names.length);
      for (const name of names) expect(name).toMatch(/^[a-z]+$/);
    }
  });

  it('部品は、形と燃料に合うものだけを出す。追加の計算は、1 気筒のガソリン・軽油・水素だけ', () => {
    const partKeys = (json: Json): readonly string[] => partsOf(json).map(({ key }) => key);
    const all = ['whole', 'cylinder', 'crank', 'intake', 'exhaust', 'extra', 'start'];
    for (const id of ['idle-1', 'diesel-idle-1', 'hydrogen-idle-1'] as const) expect(partKeys(full(id)), id).toEqual(all);
    expect(partKeys(full('twin-1'))).toEqual(all.filter((key) => key !== 'extra'));
    expect(partKeys(full('rotary-1'))).toEqual(['whole', 'rotor', 'crank', 'intake', 'exhaust', 'start']);
    expect(placesOf(full('idle-1')).filter((place) => /^(octane|belt)/.test(place))).toEqual(['octane', 'belt.slip', 'belt.lift']);
    expect(placesOf(full('diesel-idle-1'))).not.toContain('intake.throttleArea');
    // 2 気筒以上でも、書いてあれば出す。「未対応」のわけを、その欄に出せるように
    expect(placesOf(put(full('twin-1'), ['octane'], 90))).toContain('octane');
  });

  it('壊れている部品は出さない。「全体」は、いつも出す。知らない燃料なら、ガソリンの欄（11.4）', () => {
    const idle = full('idle-1');
    const partKeys = (json: Json): readonly string[] => partsOf(json).map(({ key }) => key);
    for (const wrong of [undefined, null, [], 3, 'x']) {
      for (const [name, part] of [['intake', 'intake'], ['exhaust', 'exhaust'], ['start', 'start'], ['cylinders', 'cylinder']] as const) expect(partKeys(put(idle, [name], wrong)), `${name} ${JSON.stringify(wrong)}`).not.toContain(part);
      expect(placesOf(put(idle, ['balancer'], wrong)).filter((place) => /^(crankshaft|balancer)/.test(place))).toEqual(['crankshaft.inertia', 'crankshaft.friction', 'crankshaft.frictionPerSpeed']);
    }
    for (const cylinders of [[null], [idle.cylinders[0], 3], Array.from({ length: 7 }, () => idle.cylinders[0])]) expect(partKeys({ ...idle, cylinders })).not.toContain('cylinder');
    expect(partKeys({ ...idle, cylinders: undefined })).toEqual(['whole', 'crank', 'intake', 'exhaust', 'start']);
    expect(placesOf({})).toEqual(['name', 'layout', 'fuel']);
    expect(placesOf({ ...idle, fuel: 'water' })).toEqual(placesOf(idle));
  });
});

describe('写した元と違う値（UI-08、3bR-07）', () => {
  const [idle, kick, knock] = [full('idle-1'), full('kick-start-1'), full('knock-1')];

  it('同じ定義なら、違いは無い。どの数を変えても、その欄だけが違い、戻せる', () => {
    for (const json of SOURCES) {
      expect(differencesOf(json, structuredClone(json)), json.name).toEqual([]);
      for (const field of fieldsIn(json).filter(({ kind }) => kind === 'number' || kind === 'share')) {
        const changed = put(json, pathOf(field.place as never), 0.123);
        const isFixed = field.place === 'balancer.shaft' && json.cylinders?.length !== 1;
        expect(differencesOf(json, changed), `${json.name} ${field.place}`).toMatchObject([{ field: { place: field.place }, before: valueOf(json, field), now: 0.123, canRestore: !isFixed }]);
      }
    }
  });

  it('書き方だけが違う数は、違いにしない。型の違う値は、違い', () => {
    for (const load of ['-0', '0.0', '0e5']) expect(show(differencesOf(idle, put(idle, ['start', 'load'], JSON.parse(load)))), load).toEqual([]);
    expect(show(differencesOf(idle, put(idle, ['cylinders', 0, 'bore'], '70')))).toEqual(['内径: 70 → 70［戻す］']);
    expect(show(differencesOf(idle, put(idle, ['start', 'load'], [])))).toEqual(['負荷: 0 → ［戻す］']);
  });

  it('標準のアイドルを軽油にすると、進角と噴射の時期に分かれ、どちらも戻せない', () => {
    expect(show(differencesOf(idle, changeFuel(idle, 'diesel')))).toEqual([
      '燃料: gasoline → diesel', '壁の温度: 無し → 147', '噴く量: 無し → 0.3', '噴射の時期: 無し → 10', '噴射: 無し → true',
      '絞りの全開の面積: 50 → 無し', '絞り: 0.124 → 無し', '進角: 10 → 無し', '点火: true → 無し',
    ]);
    // 水素では、同じ点火の進角。写した元と違うので、戻せる
    expect(show(differencesOf(idle, changeFuel(idle, 'hydrogen')))).toEqual(['燃料: gasoline → hydrogen', '燃料の入れ方: 無し → port', '熱い所の温度: 無し → 400', '進角: 10 → 5［戻す］']);
  });

  it('形が違えば、弁と口、往復する部品とローターを比べない。圧縮比は、どちらの形でも同じもの', () => {
    const diesel = full('diesel-idle-1');
    const shown = show(differencesOf(diesel, changeLayout(diesel, 'rotary', true)));
    expect(shown).toContain('圧縮比: 18 → 10［戻す］');
    for (const each of ['内径: 70 → 無し', '頂点までの長さ: 無し → 60.2', '開く角度: 無し → 32', '開く角度: -10 → 無し', '往復する部品の質量: 0.25 → 無し', 'ローターの質量: 無し → 0.84', '釣り合いおもり: 無し → 1']) expect(shown).toContain(each);
    expect(shown.filter((each) => each.endsWith('［戻す］'))).toEqual(['圧縮比: 18 → 10［戻す］']);
  });

  it('2 気筒以上とロータリーの、始め方とバランサー軸は、値が 1 つに決まるので戻せない', () => {
    expect(show(differencesOf({ ...kick, balancer: { counterweight: 0.5, shaft: 0.5 } }, changeLayout(kick, '2-360', true)))).toEqual(['バランサー軸: 0.5 → 0', '気筒の並び: 1 → 2-360', '2 番の ID: 無し → 2', '始め方: kick → running']);
  });

  it('オクタン価とベルトは、写した元に無くても戻せる（項目を消す）。気筒の ID は、1 つずつ比べる', () => {
    expect(show(differencesOf(idle, { ...idle, octane: 95, belt: { slip: 2, lift: 9 } }))).toEqual(['オクタン価: 無し → 95［戻す］', 'ベルトのずれ: 無し → 2［戻す］', '弁の揚程: 無し → 9［戻す］']);
    const { octane: _octane, ...without } = knock;
    expect(show(differencesOf(knock, without))).toEqual(['オクタン価: 90 → 無し［戻す］']);
    const twin = full('twin-1');
    expect(show(differencesOf(twin, put(twin, ['cylinders', 1, 'id'], '後ろ')))).toEqual(['2 番の ID: 2 → 後ろ［戻す］']);
  });

  it('どの実験から、どの並びと燃料へ替えても、値の変わった項目は、どれも違いに入る（11.3 の知らせ）', () => {
    for (const source of SOURCES) {
      for (const layout of LAYOUT_IDS) {
        for (const fuel of FUELS) {
          const now = changeFuel(changeLayout(source, layout, false), fuel) as Json;
          const told = differencesOf(source, now).flatMap(({ field: { place }, cylinder }) => (place === 'layout' ? ['layout'] : [pathOf(place, cylinder ?? 0).join('.')]));
          const paths = new Set([...pathsIn(source), ...pathsIn(now)].map((path) => path.join('.')));
          const value = (json: Json, path: string): unknown => (RATIO.test(path) ? (json.rotor ?? json.cylinders[0]).compressionRatio : at(json, path.split('.')));
          // 寸法は、どの気筒も同じなので、欄は 1 番のものだけ。`delay` は「気筒の並び」に出る
          const changed = [...paths].filter((path) => value(source, path) !== value(now, path) && !/^cylinders\.[1-5]\.(?!id$|delay$)/.test(path)).map((path) => (/^cylinders\.\d\.delay$/.test(path) ? 'layout' : path));
          expect(changed.filter((path) => !told.some((each) => each === path || (RATIO.test(each) && RATIO.test(path)))), `${source.name} → ${layout} ${fuel}`).toEqual([]);
        }
      }
    }
  });
});
