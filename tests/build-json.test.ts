import { describe, expect, it } from 'vitest';
import type { Path } from '../src/engine';
import { settingsOf } from '../src/share/experiment';
import { beginDrafts, changeDraft, type Deed, type Draft, type Drafts, isWholeChange, KEPT, leaveField, readSaved, redoDraft, savedText, turnOf, undoDraft } from '../src/ui/model/draft';
import { fileNameFor } from '../src/ui/model/files';
import { bytesOf, changedAt, type JsonNode, laidOut, lineAt, MAX_BYTES, MAX_DEPTH, nearestNode, nodeAt, readJson, rewritten, valueAt } from '../src/ui/model/json-text';
import { full, put, SOURCES } from './definitions';
import { type Json, picker, randomNumbers } from './helpers';

// 「作る」の、JSON の文字・作りかけ・ファイルの名前（docs/architecture.md 11.4・11.9）。Watch Lens のものを写して直した。

const troubleOf = (text: string): unknown => {
  const read = readJson(text);
  return read.ok ? null : read.trouble;
};
const rootOf = (text: string): JsonNode => {
  const read = readJson(text);
  if (!read.ok) throw new Error(JSON.stringify(read.trouble));
  return read.root;
};
const parses = (text: string): boolean => {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
};
/** 値と、その位置を、奥まで並べる */
function placesOf(node: JsonNode, path: Path = []): readonly { readonly path: Path; readonly node: JsonNode }[] {
  const inner = node.kind === 'object' ? [...node.members] : node.kind === 'array' ? node.items.map((item, index): [number, JsonNode] => [index, item]) : [];
  return [{ path, node }, ...inner.flatMap(([step, each]) => placesOf(each, [...path, step]))];
}

describe('JSON の文字を読む（BLD-03・09）', () => {
  it('どの書き方でも、値の位置は、その値の文字を指す', () => {
    for (const json of SOURCES) {
      for (const text of [laidOut(json), JSON.stringify(json), JSON.stringify(json, null, '\t').replaceAll('\n', '\r\n')]) {
        const read = readJson(text);
        if (!read.ok) throw new Error(JSON.stringify(read.trouble));
        expect(read.value).toEqual(json);
        const places = placesOf(read.root);
        expect(places.length).toBeGreaterThan(30);
        for (const { path, node } of places) {
          expect(JSON.parse(text.slice(node.from, node.to))).toEqual(valueAt(read.value, path));
          expect(nodeAt(read.root, path)).toBe(node);
        }
      }
    }
  });

  it('写した文字は、1 つの部品と 1 つの気筒を 1 行に書く。無限大も、また同じに読める数で書く', () => {
    expect(laidOut(full('twin-1')).split('\n').slice(0, 9)).toEqual([
      '{',
      '  "format": "engine-lens-engine",',
      '  "version": 1,',
      expect.stringMatching(/^ {2}"name": ".+",$/),
      expect.stringMatching(/^ {2}"crankshaft": \{ "inertia": .+ \},$/),
      expect.stringMatching(/^ {2}"balancer": \{ .+ \},$/),
      '  "cylinders": [',
      expect.stringMatching(/^ {4}\{ "id": "1", .+ \},$/),
      expect.stringMatching(/^ {4}\{ "id": "2", .+ \}$/),
    ]);
    expect([laidOut({}), laidOut([1, 'a']), laidOut(null), laidOut({ a: [], b: { c: Infinity, d: -Infinity } })]).toEqual(['{}\n', '[1, "a"]\n', 'null\n', '{\n  "a": [],\n  "b": { "c": 1e999, "d": -1e999 }\n}\n']);
  });

  it('読めないときは、行と桁を出す（BLD-04）', () => {
    const at = (text: string): unknown => {
      const read = readJson(text);
      return read.ok || !('at' in read.trouble) ? null : [read.trouble.why, ...Object.values(lineAt(text, read.trouble.at))];
    };
    expect(at('{\n  "a": 1,\n  "b": 01\n}')).toEqual(['syntax', 3, 9]);
    expect(at('{\r\n  "a": 1,\r\n  "弁": }')).toEqual(['syntax', 3, 8]);
    expect(at('{\n  "a": 1\n')).toEqual(['end', 3, 1]);
    expect(at('{ "a": "𠮷野" x }')).toEqual(['syntax', 1, 13]);
    expect(at('{ "a": "とじない')).toEqual(['end', 1, 13]);
    expect(at('{ "a": 1, "b": 2, "a": 3 }')).toEqual(['duplicate', 1, 19]);
    expect(at('[1, 2] 3')).toEqual(['syntax', 1, 8]);
    expect(at("{ 'a': 1 }")).toEqual(['syntax', 1, 3]);
    expect(at('{ "a": 1, }')).toEqual(['syntax', 1, 11]);
    expect(at('{ "a": NaN }')).toEqual(['syntax', 1, 8]);
    expect([troubleOf(''), troubleOf(' \n '), troubleOf('```json\n```')]).toEqual([{ why: 'empty' }, { why: 'empty' }, { why: 'empty' }]);
  });

  it('同じ名前の項目は、書き方が違っても見つける。`__proto__` も、ただの名前として扱う', () => {
    expect(troubleOf('{ "fuel": 1, "f\\u0075el": 2 }')).toEqual({ why: 'duplicate', at: 13, name: 'fuel' });
    const read = readJson('{ "__proto__": 1, "constructor": 2 }');
    expect(read.ok && [valueAt(read.value, ['__proto__']), nodeAt(read.root, ['constructor'])?.kind, valueAt(read.value, ['toString'])]).toEqual([1, 'value', undefined]);
  });

  it('初めの BOM と、``` の囲みを外して読む。行と桁は、外す前の文字で数える', () => {
    const plain = '{ "a": [1, 2] }';
    for (const text of [`\uFEFF${plain}`, `\`\`\`json\n${plain}\n\`\`\``, `\n\`\`\`\r\n${plain}\r\n\`\`\`\n`, `\uFEFF\`\`\`\n${plain}`]) {
      const read = readJson(text);
      expect(read.ok && [read.value, text.slice(read.root.from, read.root.to)]).toEqual([{ a: [1, 2] }, plain]);
    }
    const broken = '```json\n{ "a": x }\n```';
    const read = readJson(broken);
    expect(!read.ok && 'at' in read.trouble && lineAt(broken, read.trouble.at)).toEqual({ line: 2, column: 8 });
    expect(readJson(`\uFEFF\uFEFF${plain}`).ok).toBe(false); // BOM が 2 つあれば、断る
  });

  it('16 KB を超えたものと、32 段より深いものは読まない', () => {
    const text = (bytes: number): string => `"${'a'.repeat(bytes - 2)}"`;
    expect(MAX_BYTES).toBe(16 * 1024);
    expect([troubleOf(text(MAX_BYTES)), troubleOf(text(MAX_BYTES + 1))]).toEqual([null, { why: 'large', bytes: MAX_BYTES + 1 }]);
    expect(troubleOf(`"${'弁'.repeat(MAX_BYTES / 3)}"`)).toMatchObject({ why: 'large' });
    const deep = (depth: number): string => '['.repeat(depth) + ']'.repeat(depth);
    expect([troubleOf(deep(MAX_DEPTH)), troubleOf(deep(MAX_DEPTH + 1)), troubleOf('['.repeat(16_000))]).toEqual([null, { why: 'deep', at: MAX_DEPTH }, { why: 'deep', at: MAX_DEPTH }]);
    for (const letters of ['', 'a', 'é', '弁', '𠮷', '\uD800', '\uDC00a', '\u07ff\u0800\uffff']) expect(bytesOf(letters)).toBe(new TextEncoder().encode(letters).length);
  });

  it('JSON.parse と、位置を求める読み取りの、合否が同じ（3bA-12）', () => {
    const next = randomNumbers(20261230);
    const pick = (list: string): string => [...list][Math.floor(next() * [...list].length)] ?? '';
    const source = JSON.stringify(full('hydrogen-idle-1'));
    const words = ['{', '}', '[', ']', ',', ':', '"a"', '"b"', '1', '-0', '1.5e3', '0', '.', '-', 'true', 'null', ' ', '\n', '"\\u00e9"', '"\\x"', '\u00a0'];
    let accepted = 0;
    for (let i = 0; i < 9000; i += 1) {
      // 初めの 1/3 は定義を壊したもの、残りは記号をでたらめに並べたもの
      let text = '';
      if (i % 3 === 0) {
        text = source;
        for (let n = 1 + Math.floor(next() * 3); n > 0; n -= 1) {
          const at = Math.floor(next() * text.length);
          text = text.slice(0, at) + (next() < 0.5 ? pick('{}[]",:\\0123.eE+-tfn \n\t\u0001弁') : '') + text.slice(at + (next() < 0.7 ? 1 : 0));
        }
      } else for (let n = 1 + Math.floor(next() * 12); n > 0; n -= 1) text += words[Math.floor(next() * words.length)];
      const read = readJson(text);
      const why = read.ok ? null : read.trouble.why;
      if (why === 'duplicate' || why === 'deep' || why === 'empty') continue;
      expect([text, read.ok]).toEqual([text, parses(text)]);
      if (read.ok) accepted += 1;
    }
    expect(accepted).toBeGreaterThan(300);
  });
});

describe('値のところだけを書き換える（BLD-03）', () => {
  const text = '\uFEFF{\r\n  "name" : "自分",\n\t"cylinders": [ {"id":"a" , "bore":  80, "x": 1.50 } ,{ } ], "extra": [1,2]\n}\n';

  it('ほかの文字（順番・空白・数の書き方・知らない項目）は変えない', () => {
    const root = rootOf(text);
    expect(rewritten(text, root, [{ path: ['cylinders', 0, 'bore'], written: '79' }])).toBe(text.replace('80', '79'));
    expect(rewritten(text, root, [{ path: ['name'], written: '"別"' }, { path: ['cylinders', 0, 'x'], written: '2' }, { path: ['extra', 1], written: '-3' }])).toBe(text.replace('"自分"', '"別"').replace('1.50', '2').replace('[1,2]', '[1,-3]'));
  });

  it('無い項目は、その部品の終わりに足す。部品が無ければ、何も変えない', () => {
    const root = rootOf(text);
    expect(rewritten(text, root, [{ path: ['cylinders', 0, 'rod'], written: '120' }])).toBe(text.replace('1.50', '1.50, "rod": 120'));
    expect(rewritten(text, root, [{ path: ['cylinders', 1, 'rod'], written: '120' }])).toBe(text.replace('{ }', '{ "rod": 120  }'));
    expect(rewritten('{}', rootOf('{}'), [{ path: ['octane'], written: '95' }])).toBe('{ "octane": 95 }');
    expect([rewritten(text, root, [{ path: ['cylinders', 7, 'rod'], written: '1' }]), rewritten(text, root, [{ path: ['cylinders', 7], written: '1' }]), rewritten(text, root, [{ path: ['name'], written: '1' }, { path: ['intake', 'open'], written: '1' }])]).toEqual([null, null, null]);
    expect(nearestNode(root, ['cylinders', 0, 'rod'])).toBe(nodeAt(root, ['cylinders', 0]));
    expect(nearestNode(root, ['intake', 'open'])).toBe(root);
  });

  it('"a.b" という名前の項目と、a の中の b を、分ける', () => {
    const [written, root] = ['{ "intake.area": 1, "intake": { "area": 2 } }', rootOf('{ "intake.area": 1, "intake": { "area": 2 } }')];
    expect(rewritten(written, root, [{ path: ['intake', 'area'], written: '3' }])).toBe('{ "intake.area": 1, "intake": { "area": 3 } }');
    expect(rewritten(written, root, [{ path: ['intake.area'], written: '3' }])).toBe('{ "intake.area": 3, "intake": { "area": 2 } }');
  });

  it('2 つの文字の、違うところの終わり', () => {
    expect([changedAt('abc', 'abXc'), changedAt('abXc', 'abc'), changedAt('aaa', 'aaaa'), changedAt('abc', 'abc'), changedAt('', 'x')]).toEqual([3, 2, 4, 3, 1]);
  });
});

describe('書き出すファイルの名前（BLD-08、3bB-16）', () => {
  it('使えない文字を - にし、両端の - と . と空白を除き、40 文字までにする。残らなければ engine-lens', () => {
    const cases: readonly (readonly [unknown, string])[] = [
      [' ..私の/エンジン. . ', '私の-エンジン'],
      ['a. .b', 'a. .b'],
      ['...', 'engine-lens'],
      ['?:*', 'engine-lens'],
      ['CON', 'engine-lens'],
      ['com1.txt', 'engine-lens'],
      ['a\u0000b\u202Ec\uD800d\u2028e', 'a-b-c-d-e'],
      ['時'.repeat(41), '時'.repeat(40)],
      ['𠮷'.repeat(41), '𠮷'.repeat(40)],
      [`${'a'.repeat(39)}. b`, 'a'.repeat(39)],
      [5, 'engine-lens'],
    ];
    for (const [name, expected] of cases) expect([name, fileNameFor({ name })]).toEqual([name, `${expected}.json`]);
    expect([fileNameFor(null), fileNameFor(undefined), fileNameFor([])]).toEqual(['engine-lens.json', 'engine-lens.json', 'engine-lens.json']);
  });
});

const IDLE = { sample: 'idle-1', settings: settingsOf('idle-1') } as const;
const draft = (text: string, origin: Draft['origin'] = IDLE): Draft => ({ text, origin });
const JSON_DEED: Deed = { kind: 'json' };
/** 欄か JSON を続けて打つ */
const type = (drafts: Drafts, text: string, typing: string | null = null, deed: Deed = JSON_DEED): Drafts => changeDraft(drafts, draft(text), deed, typing);

describe('元に戻す・やり直す（BLD-07）', () => {
  it('続けて打った文字は、欄を離れるまでを 1 回とする。ほかの操作とは混ぜない', () => {
    let drafts = beginDrafts(draft('0'));
    for (const text of ['1', '12', '123']) drafts = type(drafts, text, 'bore');
    drafts = leaveField(drafts);
    drafts = type(drafts, '1234', 'bore');
    drafts = type(drafts, '貼る');
    drafts = type(drafts, '貼る!', 'bore');
    const seen: string[] = [];
    while (drafts.past.length > 0) seen.push((drafts = undoDraft(drafts)).now.text);
    expect(seen).toEqual(['貼る', '1234', '123', '0']);
    expect(undoDraft(drafts).now.text).toBe('0');
    while (drafts.future.length > 0) seen.push((drafts = redoDraft(drafts)).now.text);
    expect(seen.slice(4)).toEqual(['123', '1234', '貼る', '貼る!']);
    expect(redoDraft(drafts).now.text).toBe('貼る!');
  });

  it('貼る・切る・置き換えるは、それだけで 1 回', () => {
    expect(['insertFromPaste', 'insertFromDrop', 'insertReplacementText', 'deleteByCut', 'deleteByDrag'].every(isWholeChange)).toBe(true);
    expect(['insertText', 'deleteContentBackward', 'insertLineBreak', ''].some(isWholeChange)).toBe(false);
  });

  it('何をしたかは、戻しても、やり直しても、同じもの', () => {
    const deeds: readonly Deed[] = [{ kind: 'copy' }, { kind: 'paste' }, { kind: 'file' }];
    let drafts = beginDrafts(draft('0'));
    deeds.forEach((deed, i) => (drafts = type(drafts, `${i + 1}`, null, deed)));
    expect(drafts.past.map(({ deed }) => deed)).toEqual(deeds);
    drafts = undoDraft(undoDraft(drafts));
    expect([drafts.past.map(({ deed }) => deed), drafts.future.map(({ deed }) => deed)]).toEqual([deeds.slice(0, 1), deeds.slice(1)]);
    expect(redoDraft(drafts).past.map(({ deed }) => deed)).toEqual(deeds.slice(0, 2));
  });

  it('打って元に戻したら、変えなかったことにする。戻した後に打つと、別の 1 回になり、やり直しは消える', () => {
    let drafts = beginDrafts(draft('0'));
    drafts = type(type(drafts, '01', 'bore'), '0', 'bore');
    expect([drafts.past, drafts.now.text]).toEqual([[], '0']);
    drafts = undoDraft(type(type(drafts, '02', 'bore'), '023', 'bore'));
    expect([drafts.now.text, drafts.future.length]).toEqual(['0', 1]);
    expect(type(drafts, '04', 'bore')).toMatchObject({ past: [{ draft: draft('0') }], future: [] });
  });

  it('文字が同じでも、写した元が替われば、1 回と数える', () => {
    const other = { sample: 'idle-1', settings: { ...settingsOf('idle-1'), ratio: 11 } } as const;
    const drafts = changeDraft(beginDrafts(draft('0')), draft('0', other), { kind: 'copy' });
    expect([drafts.past.length, drafts.now.origin]).toEqual([1, other]);
    expect(undoDraft(drafts).now.origin).toEqual(IDLE);
    expect(changeDraft(beginDrafts(draft('0')), draft('0', { sample: 'idle-1', settings: settingsOf('idle-1') }), { kind: 'copy' }).past).toEqual([]);
  });

  it('200 回ぶんたまった後で、打ってから元の値に打ち直しても、いちばん古いものを失わない。戻れるのは 200 回まで', () => {
    let drafts = beginDrafts(draft('0'));
    for (let i = 1; i <= KEPT; i += 1) drafts = type(drafts, `${i}`);
    const { past } = drafts;
    expect([KEPT, past.length, past[0]?.draft]).toEqual([200, KEPT, draft('0')]);
    const typed = type(type(drafts, '2000', 'bore'), '20', 'bore');
    expect(type(typed, `${KEPT}`, 'bore').past).toEqual(past);
    // 打ったまま欄を離れても、別の欄を打っても、そのまま戻しても、200 回まで
    for (const ended of [leaveField(typed), type(typed, 'x'), redoDraft(typed)]) expect(ended.past.length).toBe(KEPT);
    let steps = 0;
    for (let now = type(typed, 'y', 'stroke'); undoDraft(now).now !== now.now; now = undoDraft(now)) steps += 1;
    expect(steps).toBe(KEPT);
  });

  it('でたらめな順で変えて戻しても、別に書いた一覧と同じ', () => {
    const next = randomNumbers(7);
    let drafts = beginDrafts(draft('はじめ'));
    let list = [draft('はじめ')];
    let at = 0;
    let deepest = 0;
    for (let i = 0; i < 4000; i += 1) {
      const dice = next();
      if (dice < 0.62) {
        const made = draft(`${i}`, dice < 0.05 ? { sample: 'rotary-1', settings: settingsOf('rotary-1') } : IDLE);
        list = [...list.slice(0, at + 1), made].slice(-(KEPT + 1));
        at = list.length - 1;
        drafts = changeDraft(drafts, made, JSON_DEED);
      } else if (dice < 0.86) {
        at = Math.max(0, at - 1);
        drafts = undoDraft(drafts);
      } else {
        at = Math.min(list.length - 1, at + 1);
        drafts = redoDraft(drafts);
      }
      deepest = Math.max(deepest, at);
      expect([drafts.past.length, drafts.now, drafts.future.length]).toEqual([at, list[at], list.length - 1 - at]);
    }
    expect(deepest).toBe(KEPT);
  });
});

describe('ブラウザーに覚える形（BLD-08）', () => {
  it('文字も、写した元の組み替えの値も、番号も、そのまま戻る。読めない定義も残る', () => {
    const settings = { ...settingsOf('hydrogen-idle-1'), ratio: 9.5, supply: 'direct', throttle: 0.35 } as const;
    for (const text of [laidOut(full('six-1')), '{ "bore": ', '', '\uFEFF{}\r\n', '"\\ud800"', '\u2028"']) {
      const saved = { draft: draft(text, { sample: 'hydrogen-idle-1', settings }), turn: 12 };
      expect(readSaved(savedText(saved))).toEqual(saved);
    }
    expect(savedText({ draft: draft('a'), turn: 1 })).toBe('{"v":1,"turn":1,"e":"idle-1","set":{},"text":"a"}');
  });

  it('写した元が読めないか、組み立てられない値なら、標準のアイドルにする', () => {
    const text = (e: unknown, set: unknown): string => JSON.stringify({ v: 1, turn: 3, e, set, text: 'x' });
    for (const [e, set] of [['none', {}], ['__proto__', {}], [3, {}], ['idle-1', null], ['idle-1', { ratio: '10' }], ['idle-1', { ratio: 99 }], ['idle-1', { ratio: null }], ['idle-1', { amount: 1 }], ['idle-1', { layout: '5' }], ['idle-1', { layout: 'toString' }], ['six-1', { layout: '__proto__' }], ['six-1', { from: 'kick' }], ['idle-1', { ['__proto__x']: 1 }], ['light-flywheel-1', { layout: '4' }], ['diesel-idle-1', { layout: '2-360' }]] as const) {
      expect([e, set, readSaved(text(e, set))]).toEqual([e, set, { draft: draft('x'), turn: 3 }]);
    }
    expect(readSaved(text('idle-1', { ratio: 11, layout: '4' }))?.draft.origin).toEqual({ sample: 'idle-1', settings: { ...settingsOf('idle-1'), ratio: 11, layout: '4' } });
  });

  it('保存そのものが読めないか、知らない版なら null。番号が無ければ 0', () => {
    for (const written of ['', '{', 'null', '3', '[]', '{}', '{"v":2,"text":"x"}', '{"v":1}', '{"v":1,"text":3}']) expect([written, readSaved(written)]).toEqual([written, null]);
    for (const turn of [-1, 0.5, '3', null, 1e300]) expect(readSaved(JSON.stringify({ v: 1, turn, e: 'idle-1', set: {}, text: 'x' }))?.turn).toBe(0);
  });

  it('番号だけを読んでも、まるごと読んだときと同じ。保存が無ければ 0', () => {
    expect(turnOf(null)).toBe(0);
    for (const written of ['', '{', 'null', '[]', '{"v":2,"turn":7,"text":"x"}', '{"v":1,"turn":7}', '{"v":1,"turn":7,"text":"x"}', '{"v":1,"turn":-1,"text":"x"}', savedText({ draft: draft('x'), turn: 41 })]) expect([written, turnOf(written)]).toEqual([written, readSaved(written)?.turn ?? 0]);
    expect(turnOf(savedText({ draft: draft('x'), turn: 41 }))).toBe(41);
  });

  it('でたらめに壊した保存で、例外が出ない（BLD-09）', () => {
    const next = randomNumbers(38);
    const pick = picker(next);
    const written = savedText({ draft: draft(laidOut(full('belt-1')), { sample: 'belt-1', settings: { ...settingsOf('belt-1'), slip: 3 } }), turn: 5 });
    const saved = JSON.parse(written) as Json;
    let kept = 0;
    for (let i = 0; i < 3000; i += 1) {
      const at = Math.floor(pick(0, written.length));
      const broken = i % 2 === 0 ? written.slice(0, at) + '{}[]",:\\09'.charAt(Math.floor(next() * 10)) + written.slice(at + 1) : JSON.stringify(put(saved, [['v', 'turn', 'e', 'set', 'text'][i % 5] as string], [null, [], {}, 3, 'x', true, { slip: 99 }][Math.floor(next() * 7)]));
      if (readSaved(broken) !== null) kept += 1;
    }
    expect(kept).toBeGreaterThan(500);
  });
});
