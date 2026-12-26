// @ts-check
// CPU をまたぐ共有 URL の一覧を作る（docs/architecture.md 5.15、TST-04）。動かした CPU で計算する。
//
// 使い方: node scripts/write-urls.mjs tests/urls/arm64.txt
// 公開した後は、前の一覧を書き直さず、別のファイルとして足す（SHR-01）。
import { writeFileSync } from 'node:fs';
import { createServer } from 'vite';

/** 進める区間の数、操作する間隔、選ぶ間隔。間隔は、1 サイクル（48 区間）と割り切れない数にして、いろいろな角度を選ぶ */
const [SECTIONS, CONTROL_EVERY, PICK_EVERY] = [1000, 113, 41];
const CONTROLS = [{ load: 1.7 }, { throttle: 0.31 }, { advance: 23 }, { load: 0 }, { spark: false }, { throttle: 1 }, { spark: true }, { load: 6.5 }];
/** 見本のままと、組み替えたもの */
const ENGINES = /** @type {const} */ ([
  ['idle-1', {}],
  ['light-flywheel-1', {}],
  ['kick-start-1', {}],
  ['early-spark-1', {}],
  ['balancer-1', {}],
  ['idle-1', { inertia: 0.021, ratio: 8.3, rpm: 1430, throttle: 0.47, advance: 17 }],
  ['kick-start-1', { rpm: 500, inertia: 0.013 }],
  ['kick-start-1', { ratio: 12.7, mass: 0.61, load: 2.9 }],
  ['early-spark-1', { inertia: 0.37, rpm: 1100 }],
  ['balancer-1', { weight: 0.35, shaft: 0.9, mass: 0.83, advance: 31 }],
]);

const [, , file] = process.argv;
if (file === undefined) throw new Error('書き出すファイルを書いてください');

// 画面と同じコードを、Vite に読ませる
const server = await createServer({ configFile: false, appType: 'custom', logLevel: 'error', server: { middlewareMode: true, watch: null } });
const [{ buildEngine, settingsOf }, { sampleEngine }, { createPlayer }, { textOf }, { FIGURES, TABS, WAVES }] = await Promise.all(
  ['share/experiment', 'samples/index', 'ui/model/player', 'ui/model/opened', 'share/look'].map((name) => server.ssrLoadModule(`/src/${name}.ts`)),
);

const lines = [`# ${process.arch}（Node.js ${process.version}、${process.platform}）`];
for (const [sample, changes] of ENGINES) {
  const built = buildEngine(sample, { ...settingsOf(sampleEngine(sample).definition), ...changes });
  if (!built.ok) throw new Error(JSON.stringify(built.diagnostics));
  const player = createPlayer(built.engine);
  const met = new Set();
  for (let count = 1; count <= SECTIONS; count += 1) {
    const isControl = count % CONTROL_EVERY === 0;
    if (isControl) player.control(CONTROLS[(count / CONTROL_EVERY - 1) % CONTROLS.length]);
    else player.step();
    if (player.halt !== null) break;
    const { cause, events } = player.record;
    // 速さが 0 になった区間はすべて、ほかのできごとは初めてのものを、必ず選ぶ
    const isNotable = events.some(({ kind }) => kind === 'reversed' || kind === 'stopped' || !met.has(kind));
    for (const { kind } of events) met.add(kind);
    if (!isControl && !isNotable && count % PICK_EVERY !== 0) continue;
    const at = lines.length;
    const text = textOf(sample, player, { figure: FIGURES[at % FIGURES.length], wave: WAVES[at % WAVES.length], tab: TABS[at % TABS.length] });
    if (text === null) throw new Error('URL にできません');
    lines.push(`${text}\t${cause.type}\t${events.map(({ kind, angle }) => `${kind}@${angle}`).join()}`);
  }
}
await server.close();
writeFileSync(file, `${lines.join('\n')}\n`);
console.log(`${file} に、${lines.length - 1} 行を書きました（${process.arch}）`);
