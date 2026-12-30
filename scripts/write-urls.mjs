// @ts-check
// CPU をまたぐ共有 URL の一覧を作る（docs/architecture.md 5.15・6.9・7.9・8.9・9.9・10.9・11.9、TST-04）。動かした CPU で計算する。
//
// 使い方: node scripts/write-urls.mjs tests/urls/v1.6.0-arm64.txt
// 公開した後は、前の一覧を書き直さず、次の版で足した実験の分を、別のファイルとして足す（SHR-01・TST-05）。
// いまの中身は、v1.6.0 で足した自分のエンジンの分（SHR-07）。1 気筒の分（arm64.txt・x64.txt）はタグ v1.0.0 の、多気筒の分（v1.1.0-*.txt）はタグ v1.1.0 の、
// 自然着火の分（v1.2.0-*.txt）はタグ v1.2.0 の、水素の分（v1.3.0-*.txt）はタグ v1.3.0 の、ベルトのずれの分（v1.4.0-*.txt）はタグ v1.4.0 の、ロータリーの分（v1.5.0-*.txt）はタグ v1.5.0 の、このファイルで作った。
import { writeFileSync } from 'node:fs';
import { createServer } from 'vite';

/** 進める区間の数、操作する間隔、選ぶ間隔。間隔は、1 サイクル（ピストンは 48 区間、ロータリーは 72 区間）と割り切れない数にして、いろいろな角度を選ぶ */
const [SECTIONS, CONTROL_EVERY, PICK_EVERY] = [400, 113, 67];
/** でたらめな定義は、台数を多くして、短く進める */
const RANDOM = { count: 2, sections: 60, pickEvery: 19 };
/** 初めてでなくても選ぶできごと */
const ALWAYS = ['reversed', 'stopped'];
/** 操作。燃料によって、無いものは使わない */
const CONTROLS = [{ throttle: 0.6, amount: 0.5 }, { load: 4 }, { advance: 23 }, { throttle: 1, amount: 0.9 }, { spark: false, injection: false }, { spark: true, injection: true }];

/** @typedef {any} Json */
const each = (/** @type {Json} */ json, /** @type {object} */ changes) => void json.cylinders.forEach((/** @type {object} */ one) => Object.assign(one, changes));
const LONG = { name: '長い名前のエンジン、'.repeat(10), ids: Array.from({ length: 6 }, (_, i) => `${i + 1} 番めに並んでいる、とても長い名前の気筒`.slice(0, 20)) };
/** 写した元の実験、その組み替えの値、写した後に変えること */
const ENGINES = /** @type {readonly (readonly [string, object, (json: Json) => void])[]} */ ([
  // 写したままと、案内の 24・25 にならって寸法を変えたもの
  ['idle-1', {}, () => {}],
  ['idle-1', {}, (json) => (each(json, { bore: 100, stroke: 60 }), void (json.name = '太いエンジン'))],
  ['idle-1', { inertia: 0.02, load: 3 }, (json) => each(json, { rod: 200, reciprocatingMass: 0.4 })],
  // 軸とキック、逆転と停止
  ['balancer-1', {}, (json) => void (json.balancer.shaft = 0.35)],
  ['kick-start-1', {}, (json) => (each(json, { compressionRatio: 12.5 }), void (json.start.rpm = 450))],
  ['light-flywheel-1', {}, (json) => void (json.crankshaft.frictionPerSpeed = 0.012)],
  ['early-spark-1', {}, (json) => void (json.crankshaft.friction = 3.3)],
  // 弁の時期と面積、名前と ID
  ['twin-1', {}, (json) => (Object.assign(json.intake, { open: -35, close: 255 }), void (json.name = 'V-twin ではない 2 気筒 🏍'))],
  ['four-1', { ratio: 8.7 }, (json) => (Object.assign(json.exhaust, { open: 505.5, area: 333.25 }), json.cylinders.forEach((/** @type {Json} */ one, /** @type {number} */ i) => void (one.id = 'ABCD'[i])))],
  ['six-1', {}, (json) => (json.cylinders.forEach((/** @type {Json} */ one, /** @type {number} */ i) => void (one.id = LONG.ids[i])), void (json.name = LONG.name))],
  // 燃料ごとの値
  ['knock-1', {}, (json) => (each(json, { bore: 82 }), void (json.octane = 91.5))],
  ['diesel-idle-1', {}, (json) => (each(json, { stroke: 91, rod: 150 }), void (json.wallTemperature = 120))],
  ['diesel-cold-1', { amount: 0.6 }, (json) => void (json.crankshaft.friction = 2.4)],
  ['hydrogen-idle-1', {}, (json) => (Object.assign(json, { hotSpot: 610 }), void (json.intake.close = 235))],
  ['backfire-1', {}, (json) => void (json.supply = 'direct')],
  ['belt-1', {}, (json) => (Object.assign(json.belt, { slip: 3, lift: 11.5 }), void (json.start.rpm = 1500))],
  ['belt-1', { slip: 0 }, (json) => void (json.belt.slip = 8)],
  // ロータリー
  ['rotary-1', {}, (json) => void Object.assign(json.rotor, { eccentricity: 15, radius: 105, width: 80 })],
  ['rotary-1', { ratio: 8 }, (json) => void Object.assign(json.intake, { open: -20.5, close: 290 })],
]);

const [, , file] = process.argv;
if (file === undefined) throw new Error('書き出すファイルを書いてください');

// 画面と同じコードを、Vite に読ませる
const server = await createServer({ configFile: false, appType: 'custom', logLevel: 'error', server: { middlewareMode: true, watch: null } });
const [{ parseEngine }, { build, settingsFrom, settingsOf }, { createPlayer }, { textOf }, { figuresFor, TABS, WAVES }, { KINDS, randomDefinition }, { randomNumbers }] = await Promise.all(
  ['src/engine/index', 'src/share/experiment', 'src/ui/model/player', 'src/ui/model/opened', 'src/share/look', 'tests/definitions', 'tests/helpers'].map((name) => server.ssrLoadModule(`/${name}.ts`)),
);
/** 写した元と、定義と、進め方 */
const jobs = [
  ...ENGINES.map(([sample, changes, edit]) => {
    const { settings, engine } = build(sample, { ...settingsOf(sample), ...changes });
    const json = { format: 'engine-lens-engine', version: 1, ...structuredClone(engine.definition) };
    edit(json);
    return { origin: { sample, settings }, json, sections: SECTIONS, pickEvery: PICK_EVERY };
  }),
  // 範囲の全部から選んだ定義（AD-65）。写した元は、標準のアイドルとする
  ...KINDS.flatMap((/** @type {string} */ kind, /** @type {number} */ i) => {
    const random = randomNumbers(20261230 + i);
    return Array.from({ length: RANDOM.count }, () => ({ origin: { sample: 'idle-1', settings: settingsOf('idle-1') }, json: randomDefinition(kind, random), ...RANDOM }));
  }),
];

const rooms = new Set();
const lines = [`# ${process.arch}（Node.js ${process.version}、${process.platform}）`];
for (const { origin, json, sections, pickEvery } of jobs) {
  const parsed = parseEngine(json);
  if (!parsed.ok) throw new Error(`${origin.sample}: ${JSON.stringify(parsed.diagnostics)}`);
  const { engine } = parsed;
  const settings = settingsFrom(engine.definition);
  const player = createPlayer(engine);
  const figures = figuresFor(engine.chambers.length);
  const controls = CONTROLS.map((changes) => Object.fromEntries(Object.entries(changes).filter(([key]) => key in player.record.state.controls)));
  const met = new Set();
  const write = () => {
    const at = lines.length;
    const look = { figure: figures[at % figures.length], wave: WAVES[at % WAVES.length], tab: TABS[at % TABS.length], cylinder: at % engine.chambers.length };
    const text = textOf({ sample: origin.sample, settings, origin, player, look });
    if (text === null) throw new Error('URL にできません');
    const { cause, events } = player.record;
    lines.push(`${text}\t${cause.type}\t${events.map(({ kind, angle, cylinder }) => [kind, angle, ...(cylinder === null ? [] : [cylinder + 1])].join('@')).join()}`);
  };
  write(); // 初めの状態
  for (let count = 1; count <= sections; count += 1) {
    const isControl = count % CONTROL_EVERY === 0;
    if (isControl) player.control(controls[(count / CONTROL_EVERY - 1) % controls.length]);
    else player.step();
    if (player.halt !== null) break;
    const { events } = player.record;
    // 速さが 0 になった区間はすべて、ほかのできごとは、そのエンジンで初めてのものと、部屋（気筒）ごとに初めてのものを、必ず選ぶ
    const names = events.map(({ kind, cylinder }) => `${settings.layout} ${kind} ${cylinder}`);
    const isNotable = events.some(({ kind }) => ALWAYS.includes(kind) || !met.has(kind)) || names.some((name) => !rooms.has(name));
    for (const { kind } of events) met.add(kind);
    for (const name of names) rooms.add(name);
    if (isControl || isNotable || count % pickEvery === 0) write();
  }
}
await server.close();
writeFileSync(file, `${lines.join('\n')}\n`);
console.log(`${file} に、${lines.length - 1} 行を書きました（${process.arch}）`);
