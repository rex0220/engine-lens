// @ts-check
// CPU をまたぐ共有 URL の一覧を作る（docs/architecture.md 5.15・6.9・7.9・8.9・9.9、TST-04）。動かした CPU で計算する。
//
// 使い方: node scripts/write-urls.mjs tests/urls/v1.4.0-arm64.txt
// 公開した後は、前の一覧を書き直さず、次の版で足した実験の分を、別のファイルとして足す（SHR-01・TST-05）。
// いまの中身は、v1.4.0 で足したベルトのずれの分。1 気筒の分（arm64.txt・x64.txt）はタグ v1.0.0 の、多気筒の分（v1.1.0-*.txt）はタグ v1.1.0 の、
// 自然着火の分（v1.2.0-*.txt）はタグ v1.2.0 の、水素の分（v1.3.0-*.txt）はタグ v1.3.0 の、このファイルで作った。
import { writeFileSync } from 'node:fs';
import { createServer } from 'vite';

/** 進める区間の数、操作する間隔、選ぶ間隔。間隔は、1 サイクル（48 区間）と割り切れない数にして、いろいろな角度を選ぶ */
const [SECTIONS, CONTROL_EVERY, PICK_EVERY] = [700, 113, 67];
/** 初めてでなくても選ぶできごと */
const ALWAYS = ['reversed', 'stopped', 'collision'];
const CONTROLS = [{ load: 12 }, { throttle: 0.6 }, { advance: 23 }, { load: 16 }, { spark: false }, { throttle: 1 }, { spark: true }];
/** 弁がピストンに当たった後の操作。当たったままなので、時間は進まない（9.5） */
const AFTER_COLLISION = [{ load: 3 }, { spark: false }];
/** 見本のままと、組み替えたもの */
const ENGINES = /** @type {const} */ ([
  // 当たるもの。排気弁と、吸気弁
  ['belt-1', {}],
  ['belt-1', { slip: -5 }],
  // 逆転した後に、当たる範囲の終わりの側から当たるもの
  ['belt-1', { slip: 4, ratio: 14, inertia: 0.02, from: 'kick', rpm: 400, advance: 45, load: 0 }],
  // ちょうど 0° で当たるもの
  ['belt-1', { slip: -5, ratio: 9.58483698 }],
  // 当たるか当たらないかの境目の近くで、浅く当たるもの
  ...[[2, 23], [2, 22.968597737], [5, 9.2899299603], [7, 8.2222222215]].flatMap(([slip = 0, ratio]) => [['belt-1', { slip, ratio }], ['belt-1', { slip: -slip, ratio }]]),
  // 当たらないもの
  ...[0, 1, -1, 2, -3, 4].map((slip) => ['belt-1', { slip }]),
  // 低い圧縮比で、いちばん大きくずらしたもの。絞ったままのもの。値を変えたもの
  ['belt-1', { slip: 8, ratio: 8 }],
  ['belt-1', { slip: -8, ratio: 8, from: 'kick', rpm: 900 }],
  ['belt-1', { slip: 4, throttle: 0.124, load: 0, rpm: 900 }],
  ['belt-1', { slip: -2, ratio: 11.3, inertia: 0.31, mass: 0.63, weight: 0.35, shaft: 0.45, rpm: 1234.5, load: 4.5, throttle: 0.42, advance: 11 }],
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
    // 速さが 0 になった区間と、弁がピストンに当たった区間はすべて、ほかのできごとは初めてのものを、必ず選ぶ
    const isNotable = events.some(({ kind }) => ALWAYS.includes(kind) || !met.has(kind));
    for (const { kind } of events) met.add(kind);
    if (isControl || isNotable || count % PICK_EVERY === 0) write();
    if (!events.some(({ kind }) => kind === 'collision')) continue;
    for (const control of AFTER_COLLISION) {
      player.control(control);
      write();
    }
    break;
  }
}
await server.close();
writeFileSync(file, `${lines.join('\n')}\n`);
console.log(`${file} に、${lines.length - 1} 行を書きました（${process.arch}）`);
