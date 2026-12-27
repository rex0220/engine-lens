// @ts-check
// CPU をまたぐ共有 URL の一覧を作る（docs/architecture.md 5.15・6.9・7.9・8.9、TST-04）。動かした CPU で計算する。
//
// 使い方: node scripts/write-urls.mjs tests/urls/v1.3.0-arm64.txt
// 公開した後は、前の一覧を書き直さず、次の版で足した実験の分を、別のファイルとして足す（SHR-01・TST-05）。
// いまの中身は、v1.3.0 で足した水素の分。1 気筒の分（arm64.txt・x64.txt）はタグ v1.0.0 の、多気筒の分（v1.1.0-*.txt）はタグ v1.1.0 の、自然着火の分（v1.2.0-*.txt）はタグ v1.2.0 の、このファイルで作った。
import { writeFileSync } from 'node:fs';
import { createServer } from 'vite';

/** 進める区間の数、操作する間隔、選ぶ間隔。間隔は、1 サイクル（48 区間）と割り切れない数にして、いろいろな角度を選ぶ */
const [SECTIONS, CONTROL_EVERY, PICK_EVERY] = [700, 113, 67];
/** 初めてでなくても選ぶできごと。火の付くところは、初めの何サイクルかだけ、すべて選ぶ */
const [ALWAYS, FIRES, FIRE_SECTIONS] = [['reversed', 'stopped'], ['injection', 'intake-ignition'], 100];
const CONTROLS = [{ load: 12 }, { throttle: 0.6 }, { advance: 23 }, { load: 16 }, { spark: false }, { throttle: 1 }, { spark: true }];
/** 見本のままと、組み替えたもの */
const ENGINES = /** @type {const} */ ([
  ['hydrogen-idle-1', {}],
  ['hydrogen-idle-1', { supply: 'direct' }],
  // 直噴のキック。空気だけが満ちたところから始める
  ['hydrogen-idle-1', { supply: 'direct', from: 'kick', rpm: 700, throttle: 1 }],
  // 逆転して、また開いた吸気弁のそばで火が付くもの。吸気管への噴射と、直噴
  ['hydrogen-idle-1', { from: 'kick', spot: 900, rpm: 100, inertia: 0.2, advance: 60 }],
  ['hydrogen-idle-1', { supply: 'direct', from: 'kick', spot: 900, rpm: 100, throttle: 1 }],
  ['backfire-1', {}],
  ['backfire-1', { supply: 'direct' }],
  // 噴いて、燃えずに残った水素に、次の吸気で火が付くもの
  ['backfire-1', { supply: 'direct', spark: false }],
  // 着火の進みの途中で、180° を通るもの
  ['backfire-1', { spot: 500 }],
  ['backfire-1', { spot: 716.5, ratio: 12.3, inertia: 0.31, mass: 0.63, load: 4.5, throttle: 0.42, advance: 11 }],
  // ゆっくり回って、1 つの区間に何度も火が付くもの
  ['backfire-1', { spot: 900, rpm: 100, inertia: 5 }],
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
