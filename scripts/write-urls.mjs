// @ts-check
// CPU をまたぐ共有 URL の一覧を作る（docs/architecture.md 5.15・6.9、TST-04）。動かした CPU で計算する。
//
// 使い方: node scripts/write-urls.mjs tests/urls/v1.2.0-arm64.txt
// 公開した後は、前の一覧を書き直さず、次の版で足した実験の分を、別のファイルとして足す（SHR-01・TST-05）。
// いまの中身は、v1.2.0 で足した自然着火の分。1 気筒の分（arm64.txt・x64.txt）はタグ v1.0.0 の、多気筒の分（v1.1.0-*.txt）はタグ v1.1.0 の、このファイルで作った。
import { writeFileSync } from 'node:fs';
import { createServer } from 'vite';

/** 進める区間の数、操作する間隔、選ぶ間隔。間隔は、1 サイクル（48 区間）と割り切れない数にして、いろいろな角度を選ぶ */
const [SECTIONS, CONTROL_EVERY, PICK_EVERY] = [700, 113, 67];
/** 初めてでなくても選ぶできごと。火の付くところは、初めの何サイクルかだけ、すべて選ぶ */
const [ALWAYS, FIRES, FIRE_SECTIONS] = [['reversed', 'stopped'], ['injection', 'ignition', 'knock'], 200];
const CONTROLS = {
  gasoline: [{ load: 12 }, { throttle: 0.6 }, { advance: 23 }, { load: 16 }, { spark: false }, { throttle: 1 }, { spark: true }],
  diesel: [{ load: 2 }, { amount: 0.6 }, { advance: 20 }, { load: 0 }, { injection: false }, { amount: 1 }, { injection: true }],
};
/** 見本のままと、組み替えたもの */
const ENGINES = /** @type {const} */ ([
  ['knock-1', {}],
  // 火が付いた後、燃え切る前に、区間が終わるもの
  ['knock-1', { advance: 17 }],
  // 火花より前に、自然に火が付くもの
  ['knock-1', { ratio: 25, octane: 80, advance: -20 }],
  ['knock-1', { octane: 96.5, ratio: 14.2, inertia: 0.11, mass: 0.63, load: 9.5 }],
  ['diesel-idle-1', {}],
  ['diesel-idle-1', { ratio: 21.5, wall: 88, amount: 0.75, load: 9, advance: 17, rpm: 1480 }],
  ['diesel-cold-1', {}],
  ['diesel-cold-1', { ratio: 18 }],
  // 待つ間に逆転して、逆向きに回りながら付くもの。付かずに、180° に戻るもの
  ['diesel-cold-1', { ratio: 18, rpm: 274, advance: 60 }],
  ['diesel-cold-1', { rpm: 200, advance: 60 }],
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
  const controls = CONTROLS[settings.amount === undefined ? 'gasoline' : 'diesel'];
  const figures = figuresFor(engine.chambers.length);
  const met = new Set();
  for (let count = 1; count <= SECTIONS; count += 1) {
    const isControl = count % CONTROL_EVERY === 0;
    if (isControl) player.control(controls[(count / CONTROL_EVERY - 1) % controls.length]);
    else player.step();
    if (player.halt !== null) break;
    const { cause, events } = player.record;
    // 速さが 0 になった区間と、初めのうちに火の付いた区間はすべて、ほかのできごとは初めてのものを、必ず選ぶ
    const isNotable = events.some(({ kind }) => ALWAYS.includes(kind) || (FIRES.includes(kind) && count <= FIRE_SECTIONS) || !met.has(kind));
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
