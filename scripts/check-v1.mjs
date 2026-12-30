// @ts-check
// 公開した版と、計算がビットまで同じかを調べる（TST-05、SHR-05、docs/architecture.md 6.9・7.9・8.9・9.9・10.9・11.9）。
//
// 使い方: node scripts/check-v1.mjs [比べるタグ]（書かなければ v1.0.0）
// v1.0.0 とは 1 気筒を、v1.1.0 からは多気筒も、v1.2.0 からは自然着火も、v1.3.0 からは水素も、v1.4.0 からはベルトのずれも、v1.5.0 からはロータリーも、v1.6.0 からは自分のエンジン（でたらめな定義。AD-65）も比べる。Git のタグから src/ の一部を取り出し、いまのものと並べて動かす。同じ CPU の上で比べるので、動かすのは 1 つの CPU でよい（6.9）。
// 1 つでも違えば、終わりの値を 1 にする。調べる組は、分けて同時に動かす。
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
/** 組み替えと途中の操作を調べる組の数と、1 組のエンジンの数、1 台を進める区間の数 */
const [GROUPS, ENGINES, SECTIONS] = [6, 80, 200];
const SINGLE_PARTS = ['idle-1', 'kick-start-1', 'balancer-1', 'stopping', 'urls', ...Array.from({ length: GROUPS }, (_, i) => `rebuilt-${i + 1}`)];
/** 多気筒の組。気筒が多いほど時間がかかるので、進める区間を減らす（1 組で 1 分ほど） */
const MULTI_SECTIONS = /** @type {const} */ ({ 'twin-1': 2400, 'four-1': 960, 'six-1': 480 });
const MULTI_ENGINES = { count: 12, sections: 120 };
const LAYOUTS = ['2-360', '2-180', '4', '6'];
const MULTI_PARTS = [...Object.keys(MULTI_SECTIONS), 'urls-multi', ...LAYOUTS.map((layout) => `divided-${layout}`)];
/** 自然着火の組。組み替えは、ノッキングとディーゼルを 2 つずつ */
const FIRED = ['knock-1', 'diesel-idle-1', 'diesel-cold-1'];
const FIRED_GROUPS = /** @type {Readonly<Record<string, readonly string[]>>} */ ({ 'fired-1': ['knock-1'], 'fired-2': ['diesel-idle-1', 'diesel-cold-1'], 'fired-3': ['knock-1'], 'fired-4': ['diesel-idle-1', 'diesel-cold-1'] });
const FIRED_PARTS = [...FIRED, 'urls-fired', ...Object.keys(FIRED_GROUPS)];
/** 水素の組。組み替えは、入れ方と熱い所の温度も変える */
const HYDROGEN = ['hydrogen-idle-1', 'backfire-1'];
const HYDROGEN_GROUPS = ['hydrogen-1', 'hydrogen-2', 'hydrogen-3'];
const HYDROGEN_PARTS = [...HYDROGEN, 'urls-hydrogen', ...HYDROGEN_GROUPS];
/** ベルトのずれの組。組み替えは、ずれも変える */
const BELT = ['belt-1'];
const BELT_GROUPS = ['slipped-1', 'slipped-2', 'slipped-3'];
const BELT_PARTS = [...BELT, 'urls-belt', ...BELT_GROUPS];
/** ロータリーの組。1 区間に時間がかかるので、進める区間を減らす。組み替えは、アイドルどうしで形も替える */
const ROTARY = ['rotary-1'];
const ROTARY_SECTIONS = 1440;
const ROTARY_GROUPS = ['turned-1', 'turned-2', 'turned-3', 'turned-4'];
const ROTARY_ENGINES = { count: 20, sections: 120 };
const ROTARY_PARTS = [...ROTARY, 'urls-rotary', ...ROTARY_GROUPS];
/** 自分のエンジンの組。形と燃料ごとに、範囲の全部から選んだ定義を、`own` の URL も通して比べる。重いものは台数を減らす（11.7） */
const OWN = /** @type {const} */ (['gasoline', 'octane', 'belt', 'diesel', 'hydrogen', '2-360', '2-180', '4', '6', 'rotary']);
const OWN_ENGINES = { count: 60, heavy: 16, sections: 60 };
const OWN_PARTS = ['urls-own', ...OWN.map((kind) => `own-${kind}`)];
/** 公開済みの URL の一覧の、ファイルの名前の頭 */
const ADDRESSES = /** @type {Readonly<Record<string, string>>} */ ({ urls: '', 'urls-multi': 'v1.1.0-', 'urls-fired': 'v1.2.0-', 'urls-hydrogen': 'v1.3.0-', 'urls-belt': 'v1.4.0-', 'urls-rotary': 'v1.5.0-', 'urls-own': 'v1.6.0-' });
/** 数えるもの。0 のままなら、調べたつもりで、調べていない */
const COUNTS = /** @type {const} */ (['区間', '逆転', '停止', '逆向きの区間', '負のサイクル', '途中の操作', '自然着火', '水素の着火', '弁の衝突', 'ロータリーの区間', '自分のエンジン', '違い']);

const [, , first = 'v1.0.0', folder] = process.argv;
if (folder === undefined) await checkAll(first);
else console.log(JSON.stringify(await checkPart(first, folder)));

/** タグの src/ を取り出し、組ごとに別のプロセスで調べて、まとめる。 @param {string} TAG */
async function checkAll(TAG) {
  const hasFired = !['v1.0.0', 'v1.1.0'].includes(TAG);
  const hasHydrogen = hasFired && TAG !== 'v1.2.0';
  const hasBelt = hasHydrogen && TAG !== 'v1.3.0';
  const hasRotary = hasBelt && TAG !== 'v1.4.0';
  const hasOwn = hasRotary && TAG !== 'v1.5.0';
  const PARTS = [...SINGLE_PARTS, ...(TAG === 'v1.0.0' ? [] : MULTI_PARTS), ...(hasFired ? FIRED_PARTS : []), ...(hasHydrogen ? HYDROGEN_PARTS : []), ...(hasBelt ? BELT_PARTS : []), ...(hasRotary ? ROTARY_PARTS : []), ...(hasOwn ? OWN_PARTS : [])];
  const place = mkdtempSync(join(tmpdir(), 'engine-lens-v1-'));
  try {
    mkdirSync(join(place, 'src'));
    const packed = execFileSync('git', ['archive', '--format=tar', TAG, 'src/engine', 'src/samples', 'src/share', ...(hasOwn ? ['tests/definitions.ts', 'tests/helpers.ts'] : [])], { cwd: ROOT, maxBuffer: 2 ** 28 });
    execFileSync('tar', ['-xf', '-', '-C', place], { input: packed });

    const waiting = [...PARTS];
    /** @type {Map<string, Record<string, number>>} */
    const found = new Map();
    const work = async () => {
      for (let name = waiting.shift(); name !== undefined; name = waiting.shift()) found.set(name, await runPart(name, place));
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(6, availableParallelism() - 2)) }, work));

    console.log(`${TAG} との比べ（${process.arch}、Node.js ${process.version}）`);
    const total = Object.fromEntries(COUNTS.map((key) => [key, 0]));
    const show = (/** @type {string} */ name, /** @type {Record<string, number>} */ counts) => console.log(name.padEnd(14), COUNTS.map((key) => `${key} ${counts[key]}`).join('、'));
    for (const name of PARTS) {
      const counts = found.get(name) ?? {};
      for (const key of COUNTS) total[key] = (total[key] ?? 0) + (counts[key] ?? NaN);
      show(name, counts);
    }
    show('合計', total);
    const empty = COUNTS.filter((key) => key !== '違い' && (hasFired || key !== '自然着火') && (hasHydrogen || key !== '水素の着火') && (hasBelt || key !== '弁の衝突') && (hasRotary || key !== 'ロータリーの区間') && (hasOwn || key !== '自分のエンジン') && !((total[key] ?? 0) > 0));
    if (empty.length > 0) console.log(`調べていないもの: ${empty.join('・')}`);
    if (total['違い'] !== 0 || empty.length > 0) process.exitCode = 1;
  } finally {
    rmSync(place, { recursive: true, force: true });
  }
}

/** @param {string} name @param {string} place @returns {Promise<Record<string, number>>} */
function runPart(name, place) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), name, place], { cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'] });
    let text = '';
    child.stdout.on('data', (chunk) => (text += chunk));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(JSON.parse(text)) : reject(new Error(`${name} が、${code} で終わりました`))));
  });
}

/**
 * 1 組を調べて、数えたものを返す。
 * @param {string} name @param {string} place
 */
async function checkPart(name, place) {
  // 拡張子の無い読み込みと JSON を、Node.js だけで読むための決まり
  registerHooks({
    resolve(specifier, context, next) {
      try {
        return next(specifier, context);
      } catch (error) {
        if (!specifier.startsWith('.')) throw error;
        try {
          return next(`${specifier}.ts`, context);
        } catch {
          return next(`${specifier}/index.ts`, context);
        }
      }
    },
    load: (url, context, next) => next(url, url.endsWith('.json') ? { ...context, importAttributes: { type: 'json' } } : context),
  });
  const load = async (/** @type {string} */ root) => {
    const [engine, samples, experiment, { decodeShare, encodeShare }, { FIRST_LOOK } = {}] = await Promise.all(
      ['engine/index', 'samples/index', 'share/experiment', 'share/index', ...(name.startsWith('own-') ? ['share/look'] : [])].map((file) => import(pathToFileURL(join(root, 'src', `${file}.ts`)).href)),
    );
    // v1.0.0 は、見本のエンジンを samples/ で作り、値を定義から読む。いまは、どちらも share/experiment.ts にある（AD-29）
    const { sampleEngine = experiment.sampleEngine } = samples;
    const settingsOf = (/** @type {string} */ id) => experiment.settingsOf(samples.sampleEngine === undefined ? id : sampleEngine(id).definition);
    return { ...engine, SAMPLES: samples.SAMPLES, sampleEngine, buildEngine: experiment.buildEngine, settingsOf, decodeShare, encodeShare, FIRST_LOOK };
  };
  const [old, now] = [await load(place), await load(ROOT)];
  /** v1.0.0 には、気筒の番号も、気筒ごとの収支も無い */
  const isOldest = old.mapCylinders === undefined;

  /** @type {Record<string, number>} */
  const counts = Object.fromEntries(COUNTS.map((key) => [key, 0]));
  const count = (/** @type {typeof COUNTS[number]} */ key) => void (counts[key] = (counts[key] ?? 0) + 1);
  /** 違いを数え、初めの 3 つは中身を書き出す */
  const compare = (/** @type {string} */ what, /** @type {unknown} */ before, /** @type {unknown} */ after, isExact = true) => {
    const where = differenceOf(before, after, isExact);
    if (where === null) return;
    count('違い');
    if ((counts['違い'] ?? 0) <= 3) console.error(`${name}: ${what} の ${where}`);
  };

  /** できごと。いまのものには気筒の番号がある（6.3）。1 気筒なら 0 で、速さが 0 になったときは null */
  const plainEvents = (/** @type {{ kind: string, angle: number, cylinder?: number | null }[]} */ events) =>
    !isOldest ? events : events.map(({ kind, angle, ...rest }) => {
      const expected = kind === 'reversed' || kind === 'stopped' ? null : 0;
      return 'cylinder' in rest && rest.cylinder !== expected ? { kind, angle, cylinder: rest.cylinder } : { kind, angle };
    });
  /** 収支。いまのものは、作動室の側を気筒ごとに持つ（6.3） */
  const plainBalance = (/** @type {any} */ balance) => {
    if (!isOldest) return balance;
    const { gasWork: total, resistanceWork, mechanical, chambers, ...others } = balance;
    const [{ gasWork, burnHeat, wallHeat, enthalpy, residual }, ...rest] = chambers;
    return { gasWork, resistanceWork, burnHeat, wallHeat, enthalpy, mechanical, chamber: residual, ...others, ...(Object.is(total, gasWork) && rest.length === 0 ? {} : { total, rest }) };
  };
  /** 状態。自然着火の項目は v1.2.0 で、水素の項目は v1.3.0 で足した。計算しない定義では null なので、無いものとして比べる（7.3・8.3） */
  const plainState = (/** @type {any} */ state) => ({
    ...state,
    chambers: state.chambers.map((/** @type {any} */ { autoignition = null, hydrogen = null, ...content }) => ({ ...content, ...(autoignition === null ? {} : { autoignition }), ...(hydrogen === null ? {} : { hydrogen }) })),
  });
  /** 進んだ結果。吸気側へ戻ったガスは、水素でなければ、どの気筒も null（8.3） */
  const plainResult = (/** @type {any} */ result) => {
    if (result.type !== 'moved') return result;
    const { returned = [], ...rest } = result;
    return { ...rest, next: plainState(rest.next), events: plainEvents(rest.events), balance: plainBalance(rest.balance), ...(returned.every((/** @type {unknown} */ each) => each === null) ? {} : { returned }) };
  };
  const plainRecord = (/** @type {any} */ record) => ({ ...record, state: plainState(record.state), events: plainEvents(record.events) });

  /** 両方を 1 区間進めて、結果・途中の値・読み取った値を比べ、次の状態を返す。進めなければ null */
  const step = (/** @type {[any, any]} */ [a, b], /** @type {[any, any]} */ [from, mine]) => {
    const [before, after] = [old.advance(a, from), now.advance(b, mine)];
    compare('advance()', isOldest ? before : plainResult(before), plainResult(after));
    const [traced, tracedNow] = [old.trace(a, from), now.trace(b, mine)];
    compare('trace()', traced, tracedNow === null ? null : { ...tracedNow, events: plainEvents(tracedNow.events), balance: plainBalance(tracedNow.balance) }, false);
    if (before.type !== 'moved' || after.type !== 'moved') return null;
    for (let i = 0; i < before.next.chambers.length; i += 1) compare('inspect()', old.inspect(a, before.next, i), now.inspect(b, after.next, i), false);
    compare('shake()', old.shake(a, before.next), now.shake(b, after.next), false);
    count('区間');
    if (a.definition.rotor !== undefined) count('ロータリーの区間');
    if (before.next.omega < 0) count('逆向きの区間');
    if (before.next.cycle < 0) count('負のサイクル');
    for (const { kind } of before.events) {
      if (kind === 'reversed' || kind === 'stopped') count(kind === 'reversed' ? '逆転' : '停止');
      if (kind === 'ignition' || kind === 'knock') count('自然着火');
      if (kind === 'intake-ignition') count('水素の着火');
      if (kind === 'collision') count('弁の衝突');
    }
    return /** @type {[any, any]} */ ([before.next, after.next]);
  };
  /** 作ったエンジンと、初めの状態を比べて返す。 */
  const start = (/** @type {[any, any]} */ engines) => {
    const [a, b] = engines;
    const both = /** @type {[any, any]} */ ([old.initialState(a), now.initialState(b)]);
    compare('定義', a.definition, b.definition);
    compare('initialState()', plainState(both[0]), plainState(both[1]));
    for (let i = 0; i < both[0].chambers.length; i += 1) compare('初めの inspect()', old.inspect(a, both[0], i), now.inspect(b, both[1], i), false);
    for (const rpm of [1, 937.5, 3000, 6000, -1200]) compare('shakeOrders()', old.shakeOrders(a, rpm), now.shakeOrders(b, rpm), false);
    return both;
  };
  const runSample = (/** @type {string} */ id, /** @type {number} */ sections) => {
    const engines = /** @type {[any, any]} */ ([old.sampleEngine(id), now.sampleEngine(id)]);
    let both = /** @type {[any, any] | null} */ (start(engines));
    for (let i = 0; i < sections && both !== null; i += 1) both = step(engines, both);
  };

  if (name === 'stopping') {
    for (const id of ['light-flywheel-1', 'early-spark-1']) runSample(id, 4800);
  } else if (ADDRESSES[name] !== undefined) {
    checkAddresses(ADDRESSES[name]);
  } else if (name.startsWith('own-')) {
    await checkOwn(name.slice('own-'.length));
  } else if (HYDROGEN_GROUPS.includes(name)) {
    checkRebuilt(30 + HYDROGEN_GROUPS.indexOf(name), null, ENGINES, SECTIONS, HYDROGEN);
  } else if (BELT_GROUPS.includes(name)) {
    checkRebuilt(40 + BELT_GROUPS.indexOf(name), null, ENGINES, SECTIONS, BELT);
  } else if (ROTARY_GROUPS.includes(name)) {
    checkRebuilt(50 + ROTARY_GROUPS.indexOf(name), 'rotary', ROTARY_ENGINES.count, ROTARY_ENGINES.sections, ROTARY);
  } else if (name.startsWith('fired-')) {
    checkRebuilt(20 + Number(name.slice('fired-'.length)), null, ENGINES, SECTIONS, FIRED_GROUPS[name]);
  } else if (name.startsWith('rebuilt-')) {
    checkRebuilt(Number(name.slice('rebuilt-'.length)), null, ENGINES, SECTIONS);
  } else if (name.startsWith('divided-')) {
    const layout = name.slice('divided-'.length);
    checkRebuilt(GROUPS + 1 + LAYOUTS.indexOf(layout), layout, MULTI_ENGINES.count, MULTI_ENGINES.sections);
  } else runSample(name, ROTARY.includes(name) ? ROTARY_SECTIONS : (/** @type {Record<string, number>} */ (MULTI_SECTIONS)[name] ?? 4800));
  return counts;

  function plainShared(/** @type {any} */ { opening: { state, before }, ...others }) {
    return { ...others, engine: null, state: plainState(state), before: before === undefined ? null : plainState(before) };
  }
  /** 公開済みの URL。開いた履歴と書き直した文字を比べ、直前の記録からの計算し直しと、いまの状態からの続きを見る。 */
  function checkAddresses(/** @type {string} */ version) {
    for (const cpu of ['arm64', 'x64']) {
      for (const line of readFileSync(join(ROOT, 'tests', 'urls', `${version}${cpu}.txt`), 'utf8').split('\n')) {
        if (!line.startsWith('v=')) continue;
        const [text = ''] = line.split('\t');
        const [a, b] = [old.decodeShare(text), now.decodeShare(text)];
        if (!a.ok || !b.ok) {
          compare('開けるか', [true, true], [a.ok, b.ok]);
          continue;
        }
        const engines = /** @type {[any, any]} */ ([a.shared.engine, b.shared.engine]);
        compare('URL の中身', plainShared(a.shared), plainShared(b.shared), false);
        compare('書き直した文字', old.encodeShare(a.shared), now.encodeShare(b.shared));
        const [before, after] = [old.createSession(engines[0], { opening: a.shared.opening }), now.createSession(engines[1], { opening: b.shared.opening })];
        compare('記録の数', before.latest, after.latest);
        for (let at = 0; at <= before.latest; at += 1) compare('開いた記録', isOldest ? before.record(at) : plainRecord(before.record(at)), plainRecord(after.record(at)));
        if (a.shared.opening.before !== undefined) step(engines, [a.shared.opening.before, b.shared.opening.before]);
        let both = /** @type {[any, any] | null} */ ([a.shared.opening.state, b.shared.opening.state]);
        for (let i = 0; i < 12 && both !== null; i += 1) both = step(engines, both);
      }
    }
  }

  /** 自分のエンジン。前の版で検査を通った定義が、いまも通り、同じに動き、同じ URL になるか。断る定義が減るのはよい（AD-65） */
  async function checkOwn(/** @type {string} */ kind) {
    // 前の版の検査を通るものを作る。いまの検査で作ると、範囲を狭めても気づかない
    const { randomDefinition } = await import(pathToFileURL(join(place, 'tests', 'definitions.ts')).href);
    const random = numbersFrom(20261230 + OWN.findIndex((each) => each === kind) * 7919);
    const isHeavy = ['4', '6', 'rotary'].includes(kind);
    for (let n = 0; n < (isHeavy ? OWN_ENGINES.heavy : OWN_ENGINES.count); n += 1) {
      const json = randomDefinition(kind, random);
      const [a, b] = [old.parseEngine(json), now.parseEngine(json)];
      if (!a.ok) continue;
      compare('検査を通るか', true, b.ok);
      if (!b.ok) continue;
      count('自分のエンジン');
      const engines = /** @type {[any, any]} */ ([a.engine, b.engine]);
      let both = /** @type {[any, any] | null} */ (start(engines));
      let last = both;
      for (let i = 1; i <= OWN_ENGINES.sections && both !== null; i += 1) {
        if (i % 23 === 0) {
          const next = { load: random() * 25, advance: random() * 80 - 20 };
          both = [old.withControls(both[0], next), now.withControls(both[1], next)];
          count('途中の操作');
        }
        const next = step(engines, both);
        if (next !== null) last = both;
        both = next;
        if (next === null || i % 20 !== 0) continue;
        const shared = [old, now].map(({ settingsOf, FIRST_LOOK: look }, at) => ({ sample: 'idle-1', settings: settingsOf('idle-1'), engine: engines[at], opening: { state: next[at], before: last?.[at] }, look, isOwn: true }));
        const texts = [old.encodeShare(shared[0]), now.encodeShare(shared[1])];
        compare('own の URL', texts[0], texts[1]);
        if (typeof texts[0] !== 'string') continue;
        const [before, after] = [old.decodeShare(texts[0]), now.decodeShare(texts[0])];
        compare('own を開けるか', [true, true], [before.ok, after.ok]);
        if (!before.ok || !after.ok) continue;
        compare('own の中身', plainShared(before.shared), plainShared(after.shared), false);
        // 上の比べは、エンジンを外している。読み直したエンジンの定義と、そこから進めた区間も比べる（3bC-04）
        const reread = /** @type {[any, any]} */ ([before.shared.engine, after.shared.engine]);
        compare('own の定義', reread[0].definition, reread[1].definition);
        step(reread, [before.shared.opening.state, after.shared.opening.state]);
      }
    }
  }

  /** 組み替えの値と、途中の操作。値は決まった並びのでたらめで、4 回に 1 回は範囲の端にする。`layout` があれば、標準のアイドルをその並びにする。`fired` は、自然着火か水素かベルトのずれかロータリーの実験。 */
  function checkRebuilt(/** @type {number} */ group, /** @type {string | null} */ layout, /** @type {number} */ engineCount, /** @type {number} */ sections, /** @type {readonly string[]} */ fired = []) {
    const random = numbersFrom(20261226 + group * 7919);
    const kinds = new Set();
    const between = (/** @type {number} */ min, /** @type {number} */ max) => {
      const way = random();
      if (way < 0.125) return min;
      return way < 0.25 ? max : min + (max - min) * random();
    };
    const isDiesel = fired.some((id) => id.startsWith('diesel'));
    const isHydrogen = fired === HYDROGEN;
    const isBelt = fired === BELT;
    const isRotary = fired === ROTARY;
    const controls = () => {
      const { throttle, spark, ...common } = { throttle: between(0, 1), load: random() < 0.6 ? 0 : between(0, 25), advance: between(-20, 60), spark: random() < 0.85 };
      return isDiesel ? { ...common, amount: throttle, injection: spark } : { ...common, throttle, spark };
    };
    const plain = Object.keys(old.SAMPLES).filter((id) => (old.SAMPLES[id].layout ?? '1') === '1' && !FIRED.includes(id) && !HYDROGEN.includes(id) && !BELT.includes(id));
    // ロータリーへは、標準のアイドルからも替えられる。ロータリーから、ピストンの並びへ替えたものも混ぜる（10.4）
    const ids = isRotary ? [...ROTARY, 'idle-1'] : fired.length > 0 ? fired : layout === null ? plain : ['idle-1'];
    for (let n = 0; n < engineCount; n += 1) {
      const id = ids[Math.floor(random() * ids.length)];
      const changes = {
        inertia: random() < 0.2 ? between(0.001, 10) : 0.004 * 100 ** random(),
        ratio: between(4, 25),
        mass: random() < 0.2 ? 5 : between(0.01, 2),
        weight: between(0, 1),
        shaft: between(0, 1),
        from: random() < 0.3 ? 'kick' : 'running',
        rpm: between(100, 6000),
        ...controls(),
        ...(layout === null ? {} : { layout: isRotary && id !== 'idle-1' && random() < 0.3 ? LAYOUTS[Math.floor(random() * LAYOUTS.length)] : layout, shaft: 0, from: 'running' }),
        // 自然着火は火が付きやすい値を、ベルトのずれは弁が当たりやすい値を多めにする
        ...(isRotary ? { ratio: between(4, 14) } : fired.length === 0 ? {} : { ratio: between(random() < 0.6 ? 12 : 4, 25), ...(isDiesel ? { wall: between(0, 250) } : isHydrogen ? { supply: random() < 0.5 ? 'port' : 'direct', spot: between(random() < 0.7 ? 500 : 200, 900) } : isBelt ? { slip: Math.floor(random() * 17) - 8 } : { octane: between(80, 100) }) }),
      };
      const built = [old, now].map(({ buildEngine, settingsOf }) => buildEngine(id, { ...settingsOf(id), ...changes }));
      if (!built.every(({ ok }) => ok)) throw new Error(JSON.stringify(built));
      kinds.add(JSON.stringify([id, changes]));
      const engines = /** @type {[any, any]} */ (built.map(({ engine }) => engine));
      let both = /** @type {[any, any] | null} */ (start(engines));
      for (let i = 1; i <= sections && both !== null; i += 1) {
        if (i % 23 === 0 || both[0].omega === 0) {
          const next = controls();
          both = [old.withControls(both[0], next), now.withControls(both[1], next)];
          count('途中の操作');
        }
        both = step(engines, both);
      }
    }
    if (kinds.size !== engineCount) throw new Error(`${engineCount} 台のうち、違うものは ${kinds.size} 台だけです`);
  }
}

/** 決まった順のでたらめな数。tests/helpers.ts の randomNumbers() と同じ。大きな数の掛け算で作ると、桁が落ちて短い周期に入り、同じ条件を何度も調べてしまう。 @param {number} seed */
function numbersFrom(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 違うところの場所。同じなら null。数は `Object.is` で比べる。JSON の文字で比べると、-0 と 0 の違いを見逃す（2aA-03）。
 * `isExact` でなければ、`before` に無い項目が `after` にあってもよい（後の版で足した項目）。配列の長さは、いつも比べる。
 * @param {any} before @param {any} after @param {boolean} isExact @returns {string | null}
 */
function differenceOf(before, after, isExact, where = '') {
  if (Object.is(before, after)) return null;
  if (typeof before !== 'object' || typeof after !== 'object' || before === null || after === null) return `${where || '全体'}: ${String(before)} と ${String(after)}`;
  const [keys, others] = [Object.keys(before), Object.keys(after)];
  if ((isExact || Array.isArray(before)) && keys.length !== others.length) return `${where || '全体'}: 項目が ${keys.join()} と ${others.join()}`;
  for (const key of keys) {
    if (!Object.hasOwn(after, key)) return `${where}.${key}: 項目が無い`;
    const found = differenceOf(before[key], after[key], isExact, `${where}.${key}`);
    if (found !== null) return found;
  }
  return null;
}
