// @ts-check
// CPU をまたぐ共有 URL の一覧を作る（docs/architecture.md 5.15・6.9、TST-04）。動かした CPU で計算する。
//
// 使い方: node scripts/write-urls.mjs tests/urls/v1.1.0-arm64.txt
// 公開した後は、前の一覧を書き直さず、次の版で足した実験の分を、別のファイルとして足す（SHR-01・TST-05）。
// いまの中身は、v1.1.0 で足した多気筒の分。1 気筒の分（arm64.txt・x64.txt）は、タグ v1.0.0 のこのファイルで作った。
import { writeFileSync } from 'node:fs';
import { createServer } from 'vite';

/** 進める区間の数、操作する間隔、選ぶ間隔。間隔は、1 サイクル（48 区間）と割り切れない数にして、いろいろな角度を選ぶ */
const [SECTIONS, CONTROL_EVERY, PICK_EVERY] = [1000, 113, 67];
const CONTROLS = [{ load: 1.7 }, { throttle: 0.31 }, { advance: 23 }, { load: 0 }, { spark: false }, { throttle: 1 }, { spark: true }, { load: 6.5 }];
/** 見本のままと、組み替えたもの */
const ENGINES = /** @type {const} */ ([
  ['twin-1', {}],
  ['four-1', {}],
  ['six-1', {}],
  ['idle-1', { layout: '2-180' }],
  ['idle-1', { layout: '4', inertia: 0.021, ratio: 8.3, rpm: 1430, throttle: 0.47, advance: 17 }],
  // 何度か逆転して止まるもの
  ['twin-1', { inertia: 0.0031, rpm: 640 }],
  ['idle-1', { layout: '2-180', inertia: 0.01, rpm: 900, throttle: 1, advance: 45 }],
  ['four-1', { inertia: 0.01, rpm: 900, advance: 45 }],
  ['four-1', { layout: '1', from: 'kick', rpm: 730, throttle: 1, weight: 0.5, shaft: 0.5 }],
  ['six-1', { weight: 0.35, mass: 0.83, throttle: 1, rpm: 2900, advance: 31 }],
]);

const [, , file] = process.argv;
if (file === undefined) throw new Error('書き出すファイルを書いてください');

// 画面と同じコードを、Vite に読ませる
const server = await createServer({ configFile: false, appType: 'custom', logLevel: 'error', server: { middlewareMode: true, watch: null } });
const [{ build, settingsOf }, { createPlayer }, { textOf }, { figuresFor, TABS, WAVES }] = await Promise.all(
  ['share/experiment', 'ui/model/player', 'ui/model/opened', 'share/look'].map((name) => server.ssrLoadModule(`/src/${name}.ts`)),
);

const lines = [`# ${process.arch}（Node.js ${process.version}、${process.platform}）`];
for (const [sample, changes] of ENGINES) {
  const { settings, engine } = build(sample, { ...settingsOf(sample), ...changes });
  const player = createPlayer(engine);
  const figures = figuresFor(engine.chambers.length);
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
    const look = { figure: figures[at % figures.length], wave: WAVES[at % WAVES.length], tab: TABS[at % TABS.length], cylinder: at % engine.chambers.length };
    const text = textOf({ sample, settings, player, look });
    if (text === null) throw new Error('URL にできません');
    lines.push(`${text}\t${cause.type}\t${events.map(({ kind, angle, cylinder }) => [kind, angle, ...(cylinder === null ? [] : [cylinder + 1])].join('@')).join()}`);
  }
}
await server.close();
writeFileSync(file, `${lines.join('\n')}\n`);
console.log(`${file} に、${lines.length - 1} 行を書きました（${process.arch}）`);
