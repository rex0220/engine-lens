// @ts-check
// 公開した版と、図の文字（SVG）が同じかを調べる（TST-05、SHR-05、AD-63、docs/architecture.md 11.5・11.9）。
//
// 使い方: node scripts/check-figures.mjs [比べるタグ]（書かなければ v1.5.0）
// Git のタグから src/ を取り出し、いまのものと並べて、断面図と並びの図を描いて比べる。「作る」で押したときの部品の印（`data-pick`）は、見えないので除く。
// 比べる図は 3 つ。公開済みの実験と、組める並びの、1 サイクルの 15° おき。バランサー軸と圧縮比を替えた 1 気筒。公開済みの実験を、始めから動かしている間（火花、着火、ノッキング、逆火、衝突の印も出る）。
// 1 つでも違えば、終わりの値を 1 にする。同じ CPU の上で比べるので、動かすのは 1 つの CPU でよい（6.9）。
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const LANGUAGES = ['ja', 'en'];
/** 大きい図、低い窓の大きい図、小さい図（ピクセル） */
const [LARGE, LOW, SMALL] = [{ width: 420, height: 480 }, { width: 340, height: 200 }, { width: 150, height: 170 }];
/** 本物の画面で、大きい図がとる大きさ（付録 I.10）。低い窓、縦に長い窓、終わりの 2 つは、文字を 200% にしたスマートフォン。低いほど、文字が図に比べて大きくなる */
const WINDOWS = [[1162, 782.5], [558, 260.5], [470, 350.5], [300, 330], [282, 208], [282, 169.2], [340, 132], [368, 808.5], [316, 100], [286, 24]].map(([width, height]) => ({ width, height }));
/** 間の大きさ。低いほど文字の場所が詰まり、境目のある決まりが効くので、細かく変える */
const BETWEEN = [282, 420].flatMap((width) => Array.from({ length: 24 }, (_, i) => ({ width, height: 25 + 15 * i })));
/** 台を揺らす力の矢印の基準（N）。`null` は、矢印と文字を出さない */
const SHAKES = [null, 5000];
/** 始めから進める区間の数。10 サイクルまでに起きる、ノッキングと逆火も入る */
const SECTIONS = 480;
/** 動かしている図に、出るはずの印。1 つでも出なければ、調べたつもりで、調べていない */
const MARKS = ['spark', 'burning', 'flame', 'ignition', 'knock', 'mist', 'plume', 'hot-spot', 'intake-ignition', 'backflow', 'port-news', 'news', 'closeup-gap', 'collision', 'shake', 'shaft', 'arrow', 'turning', 'letter', 'hidden-port', 'exhausting'];
const SOURCES = /** @type {const} */ ({
  'engine/index.ts': ['initialState', 'advance', 'trace'],
  'samples/index.ts': ['SAMPLES'],
  'share/experiment.ts': ['buildEngine', 'sampleEngine', 'settingsOf'],
  'share/layout.ts': ['LAYOUT_IDS'],
  'text/index.ts': ['textFor'],
  'ui/model/reel.ts': ['shownIn'],
  'ui/panels/Cutaway.tsx': ['Cutaway'],
  'ui/panels/RotaryFigure.tsx': ['RotaryFigure'],
  'ui/panels/RowFigure.tsx': ['RowFigure', 'StrokesFigure'],
});

const [, , first = 'v1.5.0', part, place] = process.argv;
if (part === undefined || place === undefined) await checkAll(first);
else console.log(JSON.stringify(await checkPart(first, part, place)));

/** タグの src/ を取り出し、いまのものと、それぞれ 1 つのファイルにまとめて、組ごとに別のプロセスで比べる。 @param {string} tag */
async function checkAll(tag) {
  const folder = mkdtempSync(join(tmpdir(), 'engine-lens-figures-'));
  try {
    const packed = execFileSync('git', ['archive', '--format=tar', tag, 'src'], { cwd: ROOT, maxBuffer: 2 ** 28 });
    execFileSync('tar', ['-xf', '-', '-C', folder], { input: packed });
    await Promise.all([bundle('old', join(folder, 'src'), folder), bundle('now', join(ROOT, 'src'), folder)]);
    const { SAMPLES } = await import(pathToFileURL(join(folder, 'built', 'old.mjs')).href);
    const waiting = LANGUAGES.flatMap((language) => Object.keys(SAMPLES).map((id) => ({ language, id })));
    /** @type {Record<string, number>} */
    const total = {};
    const marks = new Set();
    const work = async () => {
      for (let next = waiting.shift(); next !== undefined; next = waiting.shift()) {
        const { counts, seen } = await runPart(next.language, next.id, folder);
        for (const [key, value] of Object.entries(counts)) total[key] = (total[key] ?? 0) + value;
        for (const mark of seen) marks.add(mark);
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(6, availableParallelism() - 2)) }, work));
    console.log(`${tag} との、図の文字の比べ（${process.arch}、Node.js ${process.version}）`);
    console.log(Object.entries(total).map(([key, value]) => `${key} ${value}`).join('、'));
    const missing = MARKS.filter((mark) => !marks.has(mark));
    if (missing.length > 0) console.log(`図に出なかった印: ${missing.join('・')}`);
    if (total['違い'] !== 0 || missing.length > 0) process.exitCode = 1;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** 図を描くのに要るものを、1 つのファイルにまとめる。React は、いま入っているもの。 @param {string} name @param {string} source @param {string} folder */
async function bundle(name, source, folder) {
  const { build } = await import('vite');
  const { default: react } = await import('@vitejs/plugin-react');
  const entry = join(folder, `${name}.js`);
  const from = Object.entries(SOURCES).map(([file, names]) => `export { ${names.join(', ')} } from ${JSON.stringify(join(source, file))};`);
  writeFileSync(entry, [...from, "export { createElement } from 'react';", "export { renderToStaticMarkup } from 'react-dom/server';"].join('\n'));
  await build({
    configFile: false,
    root: folder,
    logLevel: 'error',
    plugins: [react()],
    resolve: { alias: ['react', 'react-dom'].map((each) => ({ find: each, replacement: join(ROOT, 'node_modules', each) })) },
    ssr: { noExternal: true },
    build: { ssr: entry, outDir: join(folder, 'built'), emptyOutDir: false, rolldownOptions: { output: { entryFileNames: '[name].mjs', codeSplitting: false } } },
  });
}

/** @param {string} language @param {string} id @param {string} folder @returns {Promise<{ counts: Record<string, number>, seen: string[] }>} */
function runPart(language, id, folder) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), language, id, folder], { cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'] });
    let text = '';
    child.stdout.on('data', (chunk) => (text += chunk));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(JSON.parse(text)) : reject(new Error(`${language} の ${id} が、${code} で終わりました`))));
  });
}

/** 1 つの言語の、1 つの実験を調べる。 @param {string} language @param {string} id @param {string} folder */
async function checkPart(language, id, folder) {
  const [old, now] = await Promise.all(['old', 'now'].map((name) => import(pathToFileURL(join(folder, 'built', `${name}.mjs`)).href)));
  const counts = { 並び: 0, 組み替え: 0, 動かしている間: 0, 違い: 0 };
  const seen = new Set();
  /** @param {string} markup */
  const plain = (markup) => markup.replace(/ data-pick="[^"]*"/g, '');
  /**
   * 両方の版で同じものを描いて比べる。
   * @param {'並び' | '組み替え' | '動かしている間'} kind @param {string} where
   * @param {[any, any]} engines @param {[any, any]} shown @param {string} figure @param {Record<string, unknown>} props
   */
  const compare = (kind, where, engines, shown, figure, props) => {
    const [before, after] = [old, now].map((side, i) =>
      side.renderToStaticMarkup(side.createElement(side[figure], { engine: engines[i], shown: shown[i], cylinder: 0, isSmall: false, strongest: null, returned: null, onChoose: () => {}, ...props, text: side.textFor(language, engines[i]) })),
    );
    counts[kind] += 1;
    for (const [, mark] of after.matchAll(/data-part="([^"]*)"/g)) seen.add(mark);
    if (plain(before) === plain(after)) return;
    counts.違い += 1;
    if (counts.違い > 3) return;
    const at = [...plain(before)].findIndex((letter, i) => letter !== plain(after)[i]);
    console.error(`${language} ${where}: ${plain(before).slice(Math.max(at - 60, 0), at + 40)}\n  → ${plain(after).slice(Math.max(at - 60, 0), at + 40)}`);
  };
  /** 組み立てられない組み合わせなら null。 @param {(side: any) => any} make @returns {[any, any] | null} */
  const enginesFrom = (make) => {
    const [before, after] = [old, now].map((side) => {
      try {
        const result = make(side);
        return result.ok === undefined ? result : result.ok ? result.engine : null;
      } catch {
        return null;
      }
    });
    if ((before === null) !== (after === null)) throw new Error(`${id}: 片方の版だけで組み立てられます`);
    return before === null ? null : [before, after];
  };
  /** 初めの状態の、角度だけを変えたもの。 @param {[any, any]} engines @param {number} angle @returns {[any, any]} */
  const turned = (engines, angle) => /** @type {[any, any]} */ ([old, now].map((side, i) => ({ position: 0, state: { ...side.initialState(engines[i]), angle }, elapsed: null, events: [] })));

  const own = old.settingsOf(id);
  for (const layout of ['own', ...old.LAYOUT_IDS]) {
    const engines = enginesFrom((side) => (layout === 'own' ? side.sampleEngine(id) : side.buildEngine(id, { ...own, layout })));
    if (engines === null) continue;
    const { rotor, chambers, period } = engines[0];
    const shape = layout === 'own' ? own.layout : layout;
    for (let angle = 0; angle < period; angle += 15) {
      const shown = turned(engines, angle);
      // 並びの図は、気筒を選び替えても枠の色が変わるだけなので、1 番だけ
      if (chambers.length > 1) for (const [size, isSmall] of /** @type {const} */ ([[LARGE, false], [LOW, false], [SMALL, true], ...(angle % 90 === 15 ? WINDOWS.map((each) => [each, false]) : []), ...(angle === 105 ? BETWEEN.map((each) => [each, false]) : [])])) compare('並び', `${id} ${layout} 並びの図 ${angle}°`, engines, shown, rotor === null ? 'RowFigure' : 'StrokesFigure', { size, isSmall, layout: shape });
      for (let cylinder = 0; cylinder < chambers.length; cylinder += 1) for (const [size, isSmall] of /** @type {const} */ ([[LARGE, false], [SMALL, true]])) compare('並び', `${id} ${layout} 断面図 ${cylinder} ${angle}°`, engines, shown, rotor === null ? 'Cutaway' : 'RotaryFigure', { size, isSmall, cylinder });
    }
  }

  if (own.layout === '1') {
    for (const shaft of [0, 0.5, 1]) for (const ratio of [4, 12, 25]) {
      const engines = enginesFrom((side) => side.buildEngine(id, { ...own, shaft, ratio }));
      if (engines === null) continue;
      for (const size of WINDOWS) for (const strongest of SHAKES) for (let angle = 15; angle < 720; angle += 90) compare('組み替え', `${id} 軸 ${shaft} 圧縮比 ${ratio} ${size.width}×${size.height} ${angle}°`, engines, turned(engines, angle), 'Cutaway', { size, strongest });
      for (const [i, size] of BETWEEN.entries()) for (const strongest of SHAKES) compare('組み替え', `${id} 軸 ${shaft} 圧縮比 ${ratio} ${size.width}×${size.height}`, engines, turned(engines, 15 + 90 * (i % 8)), 'Cutaway', { size, strongest });
    }
  }

  // 直噴の印は、公開済みの実験の初めの値では出ないので、「組み替え」で替えたものも動かす
  for (const change of own.supply === undefined ? [{}] : [{}, { supply: 'direct' }]) {
    const engines = /** @type {[any, any]} */ (enginesFrom((side) => side.buildEngine(id, { ...own, ...change })));
    const { rotor, chambers, period } = engines[0];
    let states = [old, now].map((side, i) => side.initialState(engines[i]));
    for (let position = 1; position <= SECTIONS; position += 1) {
      const results = [old, now].map((side, i) => side.advance(engines[i], states[i]));
      if (results.some(({ type }) => type !== 'moved')) break;
      const cylinder = position % chambers.length;
      // 区間の途中と、着いたところ
      for (const spent of [0.6, null]) {
        const shown = /** @type {[any, any]} */ ([old, now].map((side, i) => {
          const { next: state, events } = results[i];
          return spent === null ? { position, state, events, elapsed: null } : side.shownIn({ position, points: side.trace(engines[i], states[i]).points, events, seconds: 1, isBackward: false }, spent, period);
        }));
        const props = { size: WINDOWS[position % WINDOWS.length], strongest: SHAKES[position % 2], cylinder };
        compare('動かしている間', `${id} ${position} 区間目`, engines, shown, rotor === null ? 'Cutaway' : 'RotaryFigure', { ...props, returned: spent === null && position % 7 === 0 ? 2e-6 : null });
        if (chambers.length > 1) compare('動かしている間', `${id} ${position} 区間目の並びの図`, engines, shown, rotor === null ? 'RowFigure' : 'StrokesFigure', { ...props, layout: own.layout });
      }
      states = results.map(({ next }) => next);
    }
  }
  return { counts, seen: [...seen] };
}
