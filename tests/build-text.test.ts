import { describe, expect, it } from 'vitest';
import { type Diagnostic, parseEngine, type Problem, type UnsupportedReason, writePath } from '../src/engine';
import { FIELDS, formOf, PART_KEYS, partsOf, spotOf } from '../src/share/fields';
import { buildEngine, settingsOf } from '../src/share/experiment';
import { BUILD_TEXTS, LANGUAGES, type Language, nameField, namePart, namePlace } from '../src/text';
import { extreme, full, put } from './definitions';
import type { Json } from './helpers';

// 検査の知らせの文と、場所の名前（BLD-04、DEF-03、AD-61、docs/architecture.md 11.3・11.4・11.9）。

const BOTH = Object.keys(LANGUAGES) as Language[];
const found = (json: unknown): readonly Diagnostic[] => {
  const result = parseEngine(json);
  return result.ok ? [] : result.diagnostics;
};
const [idle, twin, rotary, diesel, hydrogen] = [full('idle-1'), full('twin-1'), full('rotary-1'), full('diesel-idle-1'), full('hydrogen-idle-1')];
const both = { ...idle, rotor: rotary.rotor };
/** 種類ごとの、起こし方、JSON の場所、日本語の文、画面に出す場所。文は v1.5.0 のものを写した（`letters` は新しい）。数だけは、11.3 の範囲 */
const CASES: readonly (readonly [code: string, json: unknown, where: string, ja: string, place: string])[] = [
  ['not-object', null, '', '定義は、JSON のオブジェクトにしてください。', '定義の全体'],
  ['format', put(idle, ['format'], 'x'), 'format', '形式は "engine-lens-engine" にしてください。', '形式（format）'],
  ['version', put(idle, ['version'], 2), 'version', '読める版は 1 だけです。', '版（version）'],
  ['missing', put(idle, ['exhaust', 'close'], undefined), 'exhaust.close', '項目がありません。', '排気弁 › 閉じる角度'],
  ['missing', put(idle, ['intake'], undefined), 'intake', '項目がありません。', '吸気弁'],
  ['unknown', put(idle, ['intake', 'color'], 1), 'intake.color', '知らない項目です。', 'intake.color'],
  ['unknown', put(idle, ['intake.area'], 1), '["intake.area"]', '知らない項目です。', '["intake.area"]'],
  ['unknown', put(idle, ['cylinders', 0, '色'], 1), 'cylinders[0]["色"]', '知らない項目です。', 'cylinders[0]["色"]'],
  ['unknown', put(idle, ['layout'], '1'), 'layout', '知らない項目です。', 'layout'],
  ['other-fuel', put(diesel, ['octane'], 90), 'octane', 'ガソリンの定義だけに書ける項目です。', '追加の計算 › オクタン価'],
  ['other-fuel', put(diesel, ['start', 'spark'], true), 'start.spark', 'ガソリンと水素の定義だけに書ける項目です。', '始め方と操作 › 点火'],
  ['other-fuel', put(idle, ['hotSpot'], 400), 'hotSpot', '水素の定義だけに書ける項目です。', '追加の計算 › 熱い所の温度'],
  ['other-fuel', put(idle, ['wallTemperature'], 27), 'wallTemperature', '軽油の定義だけに書ける項目です。', '追加の計算 › 壁の温度'],
  ['type object', put(idle, ['balancer'], 3), 'balancer', 'オブジェクトにしてください。', 'クランク'],
  ['type array', put(idle, ['cylinders'], {}), 'cylinders', '配列にしてください。', '全体 › 気筒の並び'],
  ['type number', put(idle, ['cylinders', 0, 'bore'], '70'), 'cylinders[0].bore', '数にしてください。', '気筒 › 内径'],
  ['choice', put(idle, ['fuel'], 'water'), 'fuel', '"gasoline"・"diesel"・"hydrogen" のどれかにしてください。', '全体 › 燃料'],
  ['choice', put(idle, ['start', 'from'], 'push'), 'start.from', '"running" か "kick" にしてください。', '始め方と操作 › 始め方'],
  ['choice', put(hydrogen, ['supply'], 'x'), 'supply', '"port" か "direct" にしてください。', '追加の計算 › 燃料の入れ方'],
  ['choice', put(diesel, ['start', 'injection'], 1), 'start.injection', 'true か false にしてください。', '始め方と操作 › 噴射'],
  ['text', put(idle, ['name'], ''), 'name', '1〜100 文字の文字列にしてください。', '全体 › 名前'],
  ['text', put(twin, ['cylinders', 1, 'id'], 'x'.repeat(21)), 'cylinders[1].id', '1〜20 文字の文字列にしてください。', '気筒 › 2 番の ID'],
  ['letters', put(idle, ['name'], 'a\u202eb'), 'name', '使えない文字（U+202E）が入っています。制御文字、文字の向きを変える文字、壊れた文字は使えません。', '全体 › 名前'],
  ['range', put(idle, ['cylinders', 0, 'bore'], 201), 'cylinders[0].bore', '20 以上 200 以下にしてください。', '気筒 › 内径'],
  ['range', put(idle, ['intake', 'area'], 0), 'intake.area', '0 より大きい数にしてください。', '吸気弁 › 通り道の面積'],
  ['range', put(twin, ['cylinders', 1, 'delay'], 720), 'cylinders[1].delay', '0 以上 720 未満にしてください。', '全体 › 気筒の並び'],
  ['range', put(full('belt-1'), ['belt', 'slip'], 0.5), 'belt.slip', '-8 以上 8 以下の整数にしてください。', '追加の計算 › ベルトのずれ'],
  ['range', put(diesel, ['start', 'advance'], 61), 'start.advance', '-20 以上 60 以下にしてください。', '始め方と操作 › 噴射の時期'],
  ['range', put(rotary, ['crankshaft', 'friction'], 0), 'crankshaft.friction', '0.1 以上 100 以下にしてください。', '出力軸 › 一定の摩擦'],
  ['count', put(idle, ['cylinders'], []), 'cylinders', '気筒は 1〜6 個にしてください。', '全体 › 気筒の並び'],
  ['same-id', put(twin, ['cylinders', 1, 'id'], '1'), 'cylinders[1].id', '"1" という気筒が 2 つあります。', '気筒 › 2 番の ID'],
  ['first-delay', put(idle, ['cylinders', 0, 'delay'], 180), 'cylinders[0].delay', '1 番の気筒の遅れは 0 にしてください。', '全体 › 気筒の並び'],
  ['times stroke', put(idle, ['cylinders', 0, 'rod'], 64), 'cylinders[0].rod', '行程（65 mm）の 1〜5 倍にしてください。', '気筒 › コンロッドの長さ'],
  ['times eccentricity', put(rotary, ['rotor', 'radius'], 42), 'rotor.radius', '偏心量（8.6 mm）の 5〜11 倍にしてください。', 'ローター › 頂点までの長さ'],
  ['piston-share', put(idle, ['intake', 'throttleArea'], 0.1), 'intake.throttleArea', 'cylinders[0] のピストンの面積（3848.5 mm²）の 0.01〜30% にしてください。', '吸気弁 › 絞りの全開の面積'],
  ['exhaust-close', put(rotary, ['exhaust', 'close'], 1090), 'exhaust.close', '排気口が開く角度（735°）の 365〜450° 後（1100 以上 1185 以下）にしてください。', '排気口 › 閉じる角度'],
  ['flank touching', put(rotary, ['rotor', 'compressionRatio'], 15), 'rotor.compressionRatio', 'この形では 14.09 までにしてください。それより高いと、ローターの横腹がハウジングに当たります。', 'ローター › 圧縮比'],
  ['flank flat', { ...rotary, rotor: { ...rotary.rotor, eccentricity: 12, compressionRatio: 5 } }, 'rotor.compressionRatio', 'この形では 5.69 からにしてください。それより低いと、ローターの横腹がへこみます。', 'ローター › 圧縮比'],
  ['port-area least', put(rotary, ['intake', 'throttleArea'], 0.1), 'intake.throttleArea', '0.3 mm² 以上（1 室の壁の、弦 × 幅の 0.005% 以上）にしてください。', '吸気口 › 絞りの全開の面積'],
  ['port-area most', put(rotary, ['intake', 'area'], 900), 'intake.area', '727.2 mm² 以下（1 室の壁の、弦 × 幅の 15% 以下）にしてください。', '吸気口 › 通り道の面積'],
  ['port-area mouth', put(rotary, ['exhaust', 'area'], 438), 'exhaust.area', 'この時期の口は 437.6 mm² までです。それ以下にしてください。', '排気口 › 通り道の面積'],
  ['both-shapes', both, 'rotor', 'cylinders と一緒には書けません。ピストンなら cylinders、ロータリーなら rotor だけを書いてください。', '全体 › 気筒の並び'],
  ['unsupported rotary-fuel', { ...rotary, fuel: 'diesel', wallTemperature: 27, intake: { open: 32, close: 310, area: 252 }, start: diesel.start }, 'fuel', 'ロータリーには、まだ軽油を使えません。', '全体 › 燃料'],
  ['unsupported rotary-fuel', { ...rotary, fuel: 'hydrogen', supply: 'port', hotSpot: 400 }, 'fuel', 'ロータリーには、まだ水素を使えません。', '全体 › 燃料'],
  ['unsupported rotary-octane', put(rotary, ['octane'], 90), 'octane', 'ロータリーでは、まだノッキングを計算できません。', '追加の計算 › オクタン価'],
  ['unsupported rotary-belt', put(rotary, ['belt'], { slip: 1, lift: 9 }), 'belt', 'ロータリーには弁が無いので、ベルトのずれは計算できません。', '追加の計算'],
  ['unsupported rotary-kick', put(rotary, ['start', 'from'], 'kick'), 'start.from', 'ロータリーは、まだキックでは始められません。', '始め方と操作 › 始め方'],
  ['unsupported rotary-shaft', put(rotary, ['balancer', 'shaft'], 1), 'balancer.shaft', 'ロータリーには、まだバランサー軸を付けられません。', '出力軸 › バランサー軸'],
  ['unsupported multi-fuel', { ...diesel, cylinders: twin.cylinders, balancer: twin.balancer }, 'fuel', '気筒が 2 つ以上のエンジンには、まだ軽油を使えません。', '全体 › 燃料'],
  ['unsupported multi-fuel', { ...hydrogen, cylinders: twin.cylinders }, 'fuel', '気筒が 2 つ以上のエンジンには、まだ水素を使えません。', '全体 › 燃料'],
  ['unsupported multi-octane', put(twin, ['octane'], 90), 'octane', '気筒が 2 つ以上のエンジンでは、まだノッキングを計算できません。', '追加の計算 › オクタン価'],
  ['unsupported multi-belt', put(twin, ['belt'], { slip: 1, lift: 9 }), 'belt', '気筒が 2 つ以上のエンジンでは、まだベルトのずれを計算できません。', '追加の計算'],
  ['unsupported multi-kick', put(twin, ['start', 'from'], 'kick'), 'start.from', '気筒が 2 つ以上のエンジンは、まだキックでは始められません。', '始め方と操作 › 始め方'],
  ['unsupported multi-shaft', put(twin, ['balancer', 'shaft'], 1), 'balancer.shaft', '気筒が 2 つ以上のエンジンには、まだバランサー軸を付けられません。', 'クランク › バランサー軸'],
  ['unsupported layout', put(twin, ['cylinders', 1, 'delay'], 90), 'cylinders', 'この気筒の数と遅れの並びは、まだ動かせません。', '全体 › 気筒の並び'],
  ['unsupported unequal', put(twin, ['cylinders', 1, 'reciprocatingMass'], 1), 'cylinders', '寸法や質量の違う気筒を並べたエンジンは、まだ動かせません。', '気筒'],
  ['unsupported octane-belt', { ...idle, octane: 90, belt: { slip: 1, lift: 9 } }, 'belt', 'ノッキングとベルトのずれは、まだ一緒に計算できません。', '追加の計算'],
  ['unsupported piston-start', extreme(), 'cylinders', 'この値の組み合わせでは、2 番から後の気筒の、初めの状態を計算できません。', '気筒'],
];
const nameOf = (each: Diagnostic): string => [each.code, ...('reason' in each ? [each.reason] : 'fault' in each ? [each.fault] : 'type' in each ? [each.type] : 'base' in each ? [each.base] : [])].join(' ');

describe('検査の知らせ（BLD-04、AD-61、3bA-09）', () => {
  it.each(CASES)('%s: %#', (code, json, where, ja, place) => {
    const all = found(json);
    const diagnostic = all.find((each) => nameOf(each) === code && writePath(each.where) === where) as Diagnostic;
    expect(diagnostic, JSON.stringify(all)).toBeDefined();
    expect(BUILD_TEXTS.ja.problem(diagnostic)).toBe(ja);
    expect(namePlace(BUILD_TEXTS.ja, diagnostic, json)).toBe(place);
    // 英語の文にも、日本語の文と同じ数が出る。場所の名前もある
    const numbersIn = (text: string): readonly string[] => (text.match(/\d+(?:\.\d+)?/g) ?? []).sort();
    const en = BUILD_TEXTS.en.problem(diagnostic);
    expect(numbersIn(en), en).toEqual(numbersIn(ja.replace('1 室', '室')));
    for (const text of [en, namePlace(BUILD_TEXTS.en, diagnostic, json)]) {
      expect(text).not.toBe('');
      if (!where.includes('色')) expect(text).not.toMatch(/[ぁ-んァ-ヶ一-龠、。（）「」]|undefined|null|NaN/);
    }
  });

  it('組み替えが作る 2 つと、作りにくい 1 つも、文と場所がある（3bA-09）', () => {
    const settings = settingsOf('rotary-1');
    const show = (diagnostic: Diagnostic, json: unknown): readonly string[] => BOTH.flatMap((language) => [BUILD_TEXTS[language].problem(diagnostic), namePlace(BUILD_TEXTS[language], diagnostic, json)]);
    const wrong = (changes: Partial<typeof settings>, id: 'rotary-1' | 'idle-1'): Diagnostic => {
      const result = buildEngine(id, { ...settingsOf(id), ...changes });
      if (result.ok) throw new Error('通りました');
      return result.diagnostics[0]!;
    };
    expect(show(wrong({ ratio: 15 }, 'rotary-1'), rotary)).toEqual(['ロータリーの圧縮比は、4 以上 14 以下にしてください。', 'ローター › 圧縮比', 'The compression ratio of a rotary engine must be from 4 to 14.', 'Rotor › Compression ratio']);
    expect(show(wrong({ mass: 6 }, 'idle-1'), idle)).toEqual(['往復する部品の質量の合計は、0.01 以上 5 以下にしてください。', '気筒 › 往復する部品の質量', 'The total reciprocating mass must be from 0.01 to 5.', 'Cylinder › Reciprocating mass']);
    // ロータリーの初めの状態を作れない定義は、見つかっていない（付録 H.8・I.1）。断る道だけを残してある
    expect(show({ kind: 'unsupported', where: ['rotor'], code: 'unsupported', reason: 'rotary-start' }, rotary)).toEqual([
      'この値の組み合わせでは、B 室と C 室の、初めの状態を計算できません。', 'ローター', 'With this combination of values, the starting state of chambers B and C cannot be calculated.', 'Rotor',
    ]);
  });

  it('表に、すべての種類が入っている', () => {
    const codes: Readonly<Record<Problem['code'], true>> = {
      'not-object': true, format: true, version: true, missing: true, unknown: true, 'other-fuel': true, type: true, choice: true, text: true, letters: true, range: true, count: true, 'same-id': true, 'first-delay': true,
      times: true, 'piston-share': true, 'exhaust-close': true, flank: true, 'port-area': true, 'both-shapes': true, unsupported: true, 'rebuild-ratio': true, 'rebuild-mass': true,
    };
    const reasons: Readonly<Record<UnsupportedReason | 'rotary-fuel' | 'multi-fuel', true>> = {
      'rotary-fuel': true, 'rotary-octane': true, 'rotary-belt': true, 'rotary-kick': true, 'rotary-shaft': true, 'multi-fuel': true, 'multi-octane': true, 'multi-belt': true, 'multi-kick': true, 'multi-shaft': true,
      layout: true, unequal: true, 'octane-belt': true, 'rotary-start': true, 'piston-start': true,
    };
    const told = CASES.map(([code]) => code);
    expect(Object.keys(codes).filter((code) => !code.startsWith('rebuild-') && !told.some((each) => each.split(' ')[0] === code))).toEqual([]);
    expect(Object.keys(reasons).filter((reason) => !told.includes(`unsupported ${reason}`))).toEqual(['rotary-start']);
  });

  it('`["intake.area"]` という名前の項目と、`intake` の中の `area` は、別の場所になる', () => {
    const [named, inner] = [put(idle, ['intake.area'], 1), put(idle, ['intake', 'area'], '1')].map((json) => found(json)[0]!);
    expect([named!.where, inner!.where]).toEqual([['intake.area'], ['intake', 'area']]);
    expect([spotOf(named!), spotOf(inner!)?.field?.place]).toEqual([null, 'intake.area']);
  });

  it('使えない文字は、名前と気筒の ID で断る。ほかの文字は、いままでどおり通す（P48）', () => {
    for (const letter of ['\0', '\n', '\t', '\x1b', '\x7f', '\x85', '\u061c', '\u200e', '\u200f', '\u202a', '\u202e', '\u2066', '\u2069', '\ud800', '\udfff']) {
      for (const path of [['name'], ['cylinders', 0, 'id']] as const) {
        for (const text of [letter, `あ${letter}`, `${letter}a`]) expect(found(put(idle, path, text)), JSON.stringify(text)).toEqual([{ kind: 'error', where: path, code: 'letters', letter: letter.codePointAt(0) }]);
      }
    }
    for (const text of ['エンジン 1', '😀', '👨‍👩‍👧', 'é', 'العربية', 'עברית', '\u3000', '<b>&amp;', '"\\', '名'.repeat(20)]) for (const path of [['name'], ['cylinders', 0, 'id']] as const) expect(found(put(idle, path, text)), text).toEqual([]);
  });
});

describe('部品と欄の名前（BLD-04・BLD-10）', () => {
  it('名前は、設計書 11.3 の表のとおり', () => {
    const show = (json: Json): readonly string[] => partsOf(json).map(({ key, fields }) => `${namePart(BUILD_TEXTS.ja, key, formOf(json))}: ${fields.map((field) => nameField(BUILD_TEXTS.ja, field, formOf(json))).join('、')}`);
    const valve = '開く角度、閉じる角度、通り道の面積';
    const crank = (name: string): string => `${name}: はずみ車の慣性、一定の摩擦、速さに比例する摩擦、釣り合いおもり、バランサー軸`;
    expect(show(idle)).toEqual([
      '全体: 名前、気筒の並び、燃料', '気筒: 内径、行程、コンロッドの長さ、圧縮比、往復する部品の質量、気筒の ID', crank('クランク'), `吸気弁: ${valve}、絞りの全開の面積`, `排気弁: ${valve}`,
      '追加の計算: オクタン価、ベルトのずれ、弁の揚程', '始め方と操作: 始め方、初めの回転数、絞り、負荷、進角、点火',
    ]);
    expect(show(rotary).slice(1, 5)).toEqual(['ローター: 偏心量、頂点までの長さ、幅、圧縮比、ローターの質量', crank('出力軸'), `吸気口: ${valve}、絞りの全開の面積`, `排気口: ${valve}`]);
    expect(show(diesel).slice(-3)).toEqual([`排気弁: ${valve}`, '追加の計算: 壁の温度', '始め方と操作: 始め方、初めの回転数、噴く量、負荷、噴射の時期、噴射']);
    expect(show(hydrogen).at(-2)).toBe('追加の計算: 燃料の入れ方、熱い所の温度');
  });

  it('どの部品と欄にも、2 つの言語の名前がある。1 つの部品の中では、どれも違う', () => {
    for (const language of BOTH) {
      const text = BUILD_TEXTS[language];
      for (const json of [idle, twin, rotary, diesel, hydrogen]) {
        const form = formOf(json);
        const parts = PART_KEYS.map((key) => namePart(text, key, form));
        expect(new Set(parts).size).toBe(parts.length);
        for (const each of [...parts, ...FIELDS.map((field) => nameField(text, field, form))]) expect(each.trim()).not.toBe('');
      }
    }
    expect(Object.keys(BUILD_TEXTS.ja.fields).sort()).toEqual(FIELDS.map(({ place }) => place).sort());
  });

  it('形と燃料で、名前が替わるもの', () => {
    const text = BUILD_TEXTS.ja;
    const field = (place: string) => FIELDS.find((each) => each.place === place)!;
    expect([idle, rotary].map((json) => (['crank', 'intake', 'exhaust'] as const).map((part) => namePart(text, part, formOf(json))))).toEqual([['クランク', '吸気弁', '排気弁'], ['出力軸', '吸気口', '排気口']]);
    expect([idle, diesel, hydrogen].map((json) => nameField(text, field('start.advance'), formOf(json)))).toEqual(['進角', '噴射の時期', '進角']);
    expect([nameField(text, field('cylinders.id'), formOf(idle), 0), nameField(text, field('cylinders.id'), formOf(twin), 1)]).toEqual(['気筒の ID', '2 番の ID']);
  });
});
