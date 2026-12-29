// @ts-check
// CPU をまたぐ共有 URL の一覧を作る（docs/architecture.md 5.15・6.9・7.9・8.9・9.9・10.9、TST-04）。動かした CPU で計算する。
//
// 使い方: node scripts/write-urls.mjs tests/urls/v1.5.0-arm64.txt
// 公開した後は、前の一覧を書き直さず、次の版で足した実験の分を、別のファイルとして足す（SHR-01・TST-05）。
// いまの中身は、v1.5.0 で足したロータリーの分。1 気筒の分（arm64.txt・x64.txt）はタグ v1.0.0 の、多気筒の分（v1.1.0-*.txt）はタグ v1.1.0 の、
// 自然着火の分（v1.2.0-*.txt）はタグ v1.2.0 の、水素の分（v1.3.0-*.txt）はタグ v1.3.0 の、ベルトのずれの分（v1.4.0-*.txt）はタグ v1.4.0 の、このファイルで作った。
import { writeFileSync } from 'node:fs';
import { createServer } from 'vite';

/** 進める区間の数、操作する間隔、選ぶ間隔。間隔は、1 サイクル（ピストンは 48 区間、ロータリーは 72 区間）と割り切れない数にして、いろいろな角度を選ぶ */
const [SECTIONS, CONTROL_EVERY, PICK_EVERY] = [700, 113, 131];
/** 初めてでなくても選ぶできごと */
const ALWAYS = ['reversed', 'stopped'];
const CONTROLS = [{ throttle: 0.6 }, { load: 4 }, { advance: 23 }, { throttle: 1 }, { spark: false }, { spark: true }];
/** 見本のままと、組み替えたもの */
const ENGINES = /** @type {const} */ ([
  ['rotary-1', {}],
  // ピストンの実験から替えたもの。質量とおもりは、書いてなければ、もとの実験の値のまま（10.7）
  ['idle-1', { layout: 'rotary' }],
  ['idle-1', { layout: 'rotary', mass: 0.84, weight: 1 }],
  ['twin-1', { layout: 'rotary', mass: 0.84, weight: 0.5, ratio: 8 }],
  ['four-1', { layout: 'rotary', mass: 1.7, weight: 0, throttle: 1, load: 9, inertia: 0.2 }],
  ['six-1', { layout: 'rotary', ratio: 12.5, advance: 25, rpm: 2400, throttle: 0.5 }],
  // ピストンに替えたもの。軸とキックは、1 気筒のときだけ
  ['rotary-1', { layout: '1', mass: 0.25, weight: 0.5, shaft: 0.5, from: 'kick', rpm: 700, throttle: 1 }],
  ...['2-360', '2-180', '4', '6'].map((layout) => ['rotary-1', { layout, mass: 0.25, weight: 0.5 }]),
  // 圧縮比の両端と、おもり
  ['rotary-1', { ratio: 4 }],
  ['rotary-1', { ratio: 14 }],
  ['rotary-1', { weight: 0, throttle: 1, load: 12, rpm: 3000, inertia: 0.2 }],
  // 逆転するもの、止まるもの、吸気と排気が重なる所を長く通るもの
  ['rotary-1', { inertia: 0.005 }],
  ['rotary-1', { inertia: 0.01, advance: 60, throttle: 1, rpm: 700 }],
  ['rotary-1', { rpm: 200, load: 3 }],
  ['rotary-1', { inertia: 0.02, load: 20, throttle: 0 }],
  // 点火が遅いものと、点火しないもの
  ['rotary-1', { advance: -20, throttle: 0.4 }],
  ['rotary-1', { spark: false, throttle: 0.3, inertia: 0.31 }],
  // 桁の多い値
  ['rotary-1', { ratio: 11.3, inertia: 0.0731, mass: 0.63, weight: 0.35, rpm: 1234.5, load: 1.45, throttle: 0.423, advance: 11.7 }],
]);

const [, , file] = process.argv;
if (file === undefined) throw new Error('書き出すファイルを書いてください');

// 画面と同じコードを、Vite に読ませる
const server = await createServer({ configFile: false, appType: 'custom', logLevel: 'error', server: { middlewareMode: true, watch: null } });
const [{ build, settingsOf }, { createPlayer }, { textOf }, { figuresFor, TABS, WAVES }] = await Promise.all(
  ['share/experiment', 'ui/model/player', 'ui/model/opened', 'share/look'].map((name) => server.ssrLoadModule(`/src/${name}.ts`)),
);

const rooms = new Set();
const lines = [`# ${process.arch}（Node.js ${process.version}、${process.platform}）`];
for (const [sample, changes] of ENGINES) {
  const { settings, engine } = build(sample, { ...settingsOf(sample), ...changes });
  const player = createPlayer(engine);
  const figures = figuresFor(engine.chambers.length);
  const met = new Set();
  const write = () => {
    const at = lines.length;
    const look = { figure: figures[at % figures.length], wave: WAVES[at % WAVES.length], tab: TABS[at % TABS.length], cylinder: at % engine.chambers.length };
    const text = textOf({ sample, settings, player, look });
    if (text === null) throw new Error('URL にできません');
    const { cause, events } = player.record;
    lines.push(`${text}\t${cause.type}\t${events.map(({ kind, angle, cylinder }) => [kind, angle, ...(cylinder === null ? [] : [cylinder + 1])].join('@')).join()}`);
  };
  for (let count = 1; count <= SECTIONS; count += 1) {
    const isControl = count % CONTROL_EVERY === 0;
    if (isControl) player.control(CONTROLS[(count / CONTROL_EVERY - 1) % CONTROLS.length]);
    else player.step();
    if (player.halt !== null) break;
    const { events } = player.record;
    // 速さが 0 になった区間はすべて、ほかのできごとは、そのエンジンで初めてのものと、部屋（気筒）ごとに初めてのものを、必ず選ぶ
    const names = events.map(({ kind, cylinder }) => `${settings.layout} ${kind} ${cylinder}`);
    const isNotable = events.some(({ kind }) => ALWAYS.includes(kind) || !met.has(kind)) || names.some((name) => !rooms.has(name));
    for (const { kind } of events) met.add(kind);
    for (const name of names) rooms.add(name);
    if (isControl || isNotable || count % PICK_EVERY === 0) write();
  }
}
await server.close();
writeFileSync(file, `${lines.join('\n')}\n`);
console.log(`${file} に、${lines.length - 1} 行を書きました（${process.arch}）`);
