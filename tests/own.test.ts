import { describe, expect, it } from 'vitest';
import { checkDefinition, FUELS } from '../src/engine';
import { changeFuel, changeLayout } from '../src/share/change';
import { LAYOUT_IDS } from '../src/share/layout';
import { pack, readOwn, unpack, writeOwn } from '../src/share/own';
import { full, KINDS, put, randomDefinition, SOURCES } from './definitions';
import { engineOf, type Json, randomNumbers } from './helpers';

// 自分のエンジンの定義を、共有 URL の文字にする・読む（SHR-07・SHR-02・06、AD-60、docs/architecture.md 11.7・11.9）。

/** 検査のすぐ済むところを通る JSON を書く。中身は、組み立てたエンジンの定義と同じ */
const write = (json: Json): string => {
  const checked = checkDefinition(json);
  if (!checked.ok) throw new Error(JSON.stringify(checked.diagnostics));
  return writeOwn(json);
};
/** 配列の `at` から `count` 個を、`more` に替えた、新しい配列 */
const spliced = (items: readonly string[], at: number, count: number, ...more: readonly string[]): string => [...items.slice(0, at), ...more, ...items.slice(at + count)].join();
const namesOf = (text: string): readonly string[] => text.split(',').map((item) => item.slice(0, item.indexOf(':')));
/** オブジェクトの項目の順を、逆にする */
const reversed = (value: Json): Json => {
  if (Array.isArray(value)) return value.map(reversed);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).reverse().map(([key, each]) => [key, reversed(each)]));
};
const [idle, rotary] = [full('idle-1'), full('rotary-1')];

describe('書く文字（11.7 の表）。公開した後は変えない', () => {
  const HEAD = ['name', 'fuel', 'inertia', 'friction', 'drag', 'weight', 'shaft', 'layout'];
  const PISTON = ['bore', 'stroke', 'rod', 'ratio', 'mass'];

  it('標準のアイドルは、設計書の例のとおり', () => {
    expect(write(idle)).toBe('name:44Ki44Kk44OJ44Or77yI5Y2Y5rCX562SIDI1MCBjY--8iQ,fuel:gasoline,inertia:0.05,friction:1.2,drag:0.006,weight:0.5,shaft:0,layout:1,bore:70,stroke:65,rod:120,ratio:10,mass:0.25,iopen:-10,iclose:220,iarea:400,ithrottle:50,eopen:500,eclose:730,earea:400,from:running,rpm:1000,throttle:0.124,load:0,advance:10,spark:1');
  });

  it.each([
    ['オクタン価のあるガソリン', full('knock-1'), [...HEAD, ...PISTON, 'iopen', 'iclose', 'iarea', 'ithrottle', 'eopen', 'eclose', 'earea', 'octane', 'from', 'rpm', 'throttle', 'load', 'advance', 'spark']],
    ['ベルト', full('belt-1'), [...HEAD, ...PISTON, 'iopen', 'iclose', 'iarea', 'ithrottle', 'eopen', 'eclose', 'earea', 'slip', 'lift', 'from', 'rpm', 'throttle', 'load', 'advance', 'spark']],
    ['軽油', full('diesel-idle-1'), [...HEAD, ...PISTON, 'iopen', 'iclose', 'iarea', 'eopen', 'eclose', 'earea', 'wall', 'from', 'rpm', 'amount', 'load', 'advance', 'injection']],
    ['水素', full('hydrogen-idle-1'), [...HEAD, ...PISTON, 'iopen', 'iclose', 'iarea', 'ithrottle', 'eopen', 'eclose', 'earea', 'supply', 'spot', 'from', 'rpm', 'throttle', 'load', 'advance', 'spark']],
    ['いつもと違う ID', put(full('twin-1'), ['cylinders', 1, 'id'], '後ろ'), [...HEAD, ...PISTON, 'ids', 'iopen', 'iclose', 'iarea', 'ithrottle', 'eopen', 'eclose', 'earea', 'from', 'rpm', 'throttle', 'load', 'advance', 'spark']],
    ['ロータリー', rotary, [...HEAD, 'eccentricity', 'radius', 'width', 'ratio', 'mass', 'iopen', 'iclose', 'iarea', 'ithrottle', 'eopen', 'eclose', 'earea', 'from', 'rpm', 'throttle', 'load', 'advance', 'spark']],
  ] as const)('項目の名前と順: %s', (_, json, names) => expect(namesOf(write(json))).toEqual(names));

  it('長さは 313〜419 文字（15 の実験）', () => {
    const lengths = SOURCES.map((json) => write(json).length);
    expect([Math.min(...lengths), Math.max(...lengths)]).toEqual([313, 419]);
  });
});

describe('往復（SHR-07）', () => {
  /** 書いて読むと同じ定義になり、書き戻すと同じ文字になる。項目の順を替えた JSON からも、同じ文字 */
  const goesAround = (json: Json): void => {
    const text = write(json);
    const read = readOwn(text) as Json;
    expect(read).toStrictEqual(json);
    expect(write(read)).toBe(text);
    expect(write(reversed(json))).toBe(text);
    expect(text).toMatch(/^[\w:,.-]+$/);
  };

  it('15 の実験と、並びと燃料を替えたもの', () => {
    for (const json of SOURCES) {
      goesAround(json);
      // 読んだ定義のエンジンも、もとのものと同じ
      expect(JSON.stringify(engineOf(readOwn(write(json)) as Json))).toBe(JSON.stringify(engineOf(json)));
      expect(writeOwn(engineOf(json).definition)).toBe(write(json));
    }
    for (const layout of LAYOUT_IDS) {
      for (const fuel of FUELS) {
        const json = changeFuel(changeLayout(idle, layout, true), fuel);
        if (checkDefinition(json).ok) goesAround(json);
      }
    }
  });

  it.each(KINDS)('でたらめな定義: %s', (kind) => {
    const random = randomNumbers(900 + KINDS.indexOf(kind));
    for (let i = 0; i < 100; i += 1) goesAround(randomDefinition(kind, random));
  });

  it('名前と ID の文字: 記号、改行の代わりの文字、4 バイトの文字、いちばん長いもの', () => {
    const twin = full('twin-1');
    for (const name of ['a', ' ', 'a:b,c.d&e=f%2C#', '日本語', 'é', '🏍️🔥', '\u2028', '\ufeffx', 'あ'.repeat(100), '🏍'.repeat(100)]) {
      if (!checkDefinition({ ...twin, name }).ok) throw new Error(JSON.stringify(name));
      goesAround({ ...twin, name });
      const id = [...name].slice(0, 20).join('');
      for (const ids of [[id, '2'], ['2', '1'], [id, `${[...id].slice(1).join('')}い`]]) goesAround({ ...twin, name, cylinders: twin.cylinders.map((each: Json, i: number) => ({ ...each, id: ids[i] })) });
    }
    goesAround(put(idle, ['cylinders', 0, 'id'], '7'));
  });

  it('とても小さい数や、指数で書く数も、1 ビットも変わらない', () => {
    for (const drag of [0.0001, 0.1 + 0.2 - 0.299, 1 / 30]) goesAround(put(idle, ['crankshaft', 'frictionPerSpeed'], drag));
    for (const load of [5e-324, 1e-7, 1.5e-300]) goesAround(put(idle, ['start', 'load'], load));
    // -0 は、検査が 0 にそろえる
    expect(writeOwn(engineOf(put(idle, ['start', 'load'], -0)).definition)).toContain(',load:0,');
  });
});

describe('断るもの（SHR-02・06）', () => {
  const text = write(idle);
  const twin = write(put(full('twin-1'), ['cylinders', 1, 'id'], 'b'));
  /** 1 つの項目を書き換えた文字 */
  const swapped = (from: string, name: string, value: string): string => from.split(',').map((item) => (item.startsWith(`${name}:`) ? `${name}:${value}` : item)).join();

  it('順の違い、足りない項目、重なった項目、余分な項目', () => {
    const items = text.split(',');
    for (const i of items.keys()) {
      expect(readOwn(spliced(items, i, 1)), `${items[i]} が無い`).toBeNull();
      expect(readOwn(spliced(items, i, 0, items[i] as string)), `${items[i]} が 2 つ`).toBeNull();
      if (i > 0) expect(readOwn(spliced(items, i - 1, 2, items[i] as string, items[i - 1] as string)), `${items[i]} が前`).toBeNull();
    }
    for (const more of ['', 'x:1', 'version:2', 'octane', 'wall:100', 'amount:0.3', 'supply:port', 'eccentricity:15', 'toString:1', '__proto__:1']) expect(readOwn(`${text},${more}`), more).toBeNull();
    for (const broken of ['', ',', ':', 'layout:1', 'layout:rotary', 'layout:__proto__', `${text},`, `,${text}`, text.toUpperCase(), text.replaceAll(':', '='), 'あ']) expect(readOwn(broken), broken).toBeNull();
  });

  it('数の別の書き方', () => {
    for (const value of ['70.0', '070', '7e1', '+70', '-0', ' 70', '70 ', '0x46', '', 'NaN', 'Infinity', '1e999', '70mm', '%37%30', '７０', '70.00000000000000001']) expect(readOwn(swapped(text, 'bore', value)), value).toBeNull();
    expect((readOwn(swapped(text, 'bore', '71')) as Json).cylinders[0].bore).toBe(71);
  });

  it('選ぶ値と真偽の別の書き方。別の形や燃料の項目が残るもの', () => {
    for (const [name, value] of [['fuel', 'diesel'], ['fuel', 'hydrogen'], ['fuel', 'water'], ['fuel', ''], ['from', 'walk'], ['spark', 'true'], ['spark', '2'], ['spark', ''], ['layout', '3'], ['layout', '01'], ['layout', 'rotary']] as const) expect(readOwn(swapped(text, name, value)), `${name}:${value}`).toBeNull();
  });

  it('base64url の余ったビット、埋めの `=`、正しくない UTF-8、使わない文字', () => {
    expect(pack('a')).toBe('YQ');
    for (const value of ['YR', 'YQ==', 'YQ=', 'Y', 'YQ+', 'Y Q', 'gA', 'wIA', '4ICA', '7aCA', '9JCAgA', '_w', 'w6', '%59%51']) expect(readOwn(swapped(text, 'name', value)), value).toBeNull();
    // 正しい書き方なら、中身が空でも読む。検査が断る
    const empty = readOwn(swapped(text, 'name', ''));
    expect(empty).toMatchObject({ name: '' });
    expect(checkDefinition(empty)).toMatchObject({ ok: false, diagnostics: [{ where: ['name'] }] });
  });

  it('ID: 書かなくてよいもの、数が違うもの、読めないもの', () => {
    const ids = (...each: readonly string[]): string => each.map(pack).join('.');
    expect(twin).toContain(`,ids:${ids('1', 'b')},`);
    for (const value of [ids('1', '2'), ids('1'), ids('1', 'b', '3'), 'YR.Yg', '']) expect(readOwn(swapped(twin, 'ids', value)), value).toBeNull();
    // 同じ ID が 2 つあるものは読めて、検査が断る
    expect(checkDefinition(readOwn(swapped(twin, 'ids', ids('b', 'b'))))).toMatchObject({ ok: false, diagnostics: [{ code: 'same-id' }] });
  });

  it('範囲は、読んだ後の検査が断る', () => {
    expect(checkDefinition(readOwn(swapped(text, 'bore', '7000')))).toMatchObject({ ok: false });
    expect(checkDefinition(readOwn(swapped(twin, 'shaft', '0.5')))).toMatchObject({ ok: false, diagnostics: [{ kind: 'unsupported' }] });
  });

  it('1 か所を書き換えても、例外が出ない。読めたものは、書き戻すと同じ文字（BLD-09）', () => {
    const random = randomNumbers(41);
    const letters = 'ABab019-_.,:%= é🏍\u0000';
    const sources = [text, twin, ...SOURCES.map(write)];
    let read = 0;
    for (let i = 0; i < 20000; i += 1) {
      const source = sources[i % sources.length] as string;
      const at = Math.floor(random() * source.length);
      const letter = [...letters][Math.floor(random() * [...letters].length)] as string;
      const broken = source.slice(0, at) + (random() < 0.7 ? letter : '') + source.slice(at + (random() < 0.7 ? 1 : 0));
      const json = readOwn(broken);
      if (json === null) continue;
      read += 1;
      if (checkDefinition(json).ok) expect(write(json)).toBe(broken);
    }
    expect(read).toBeGreaterThan(1000);
  });
});

describe('UTF-8 の base64url', () => {
  it('Node.js の変換と、同じ文字になる。読むと戻る', () => {
    const random = randomNumbers(42);
    for (let i = 0; i < 5000; i += 1) {
      const text = String.fromCodePoint(...Array.from({ length: Math.floor(random() * 6) }, () => {
        const code = Math.floor(random() * [0x80, 0x800, 0x10000, 0x110000][Math.floor(random() * 4)]!);
        return code >= 0xd800 && code < 0xe000 ? 0x3042 : code;
      }));
      expect(pack(text)).toBe(Buffer.from(text, 'utf8').toString('base64url'));
      expect(unpack(pack(text))).toBe(text);
    }
  });

  it('でたらめなバイトの合否が、Node.js の厳しい読み方と同じ', () => {
    const random = randomNumbers(43);
    const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
    const lead = [0x41, 0x80, 0xbf, 0xc0, 0xc2, 0xdf, 0xe0, 0xed, 0xef, 0xf0, 0xf4, 0xf5, 0xff];
    let ok = 0;
    for (let i = 0; i < 20000; i += 1) {
      const bytes = Uint8Array.from({ length: 1 + Math.floor(random() * 5) }, (_, k) => (k === 0 || random() < 0.3 ? lead[Math.floor(random() * lead.length)]! : 0x80 + Math.floor(random() * 64)));
      let expected: string | null = null;
      try {
        expected = strict.decode(bytes);
        ok += 1;
      } catch { /* 正しくない UTF-8 */ }
      const text = unpack(Buffer.from(bytes).toString('base64url'));
      // 長すぎる書き方（0xC0 など）は、読めても、書き戻すと違う文字になる。readOwn() が断る
      expect(text !== null && pack(text) === Buffer.from(bytes).toString('base64url') ? text : null).toBe(expected);
    }
    expect(ok).toBeGreaterThan(500);
  });
});
