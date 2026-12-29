// 拡張子の無い読み込みと、型の付いたファイルを、Node.js だけで読むための決まり。使い方: node --import ./hooks.mjs check-….mjs
// CYCLE=1080 を付けると、製品の `src` の「1 サイクル 720°」を前提にした所を、読み込むときだけ書き替える（設計書 10.3）。ファイルは変えない。
import { registerHooks } from 'node:module';

const CYCLE = Number(process.env.CYCLE ?? 720);
const [STROKE, TURN] = [CYCLE / 4, CYCLE / 2];
/** ポートの開き方を、試作の側で決められるようにする。`shape` の無い弁とポートは、いままでどおり */
const OPENING = ['export function openingAt({ open, close }: Valve, angle: number): number {', 'export function openingAt(valve: Valve, angle: number): number {\n  if (valve.shape !== undefined) return valve.shape(angle);\n  const { open, close } = valve;', 1];
/** ファイルごとの、書き替える所。前の文字が、ちょうど書いた数だけ無ければ、止まる */
const PATCHES = {
  'engine/units.ts': [['export const CYCLE = 720;', `export const CYCLE = ${CYCLE};`, 1]],
  'engine/cylinders.ts': [['local % 180 === 0', `local % ${STROKE} === 0`, 1]],
  'engine/inspect.ts': [['Math.floor(angle / 180)', `Math.floor(angle / ${STROKE})`, 1]],
  'engine/section.ts': [
    ['snapAngle(360 - advance)', `snapAngle(${TURN} - advance)`, 1],
    ['angle % 180 === 0', `angle % ${STROKE} === 0`, 1],
    ['angle % 360 === 0', `angle % ${TURN} === 0`, 1],
    ['angle !== 180', `angle !== ${STROKE}`, 1],
  ],
  'engine/restore.ts': [['angle === 180 && fired) return false', `angle === ${STROKE} && fired) return false`, 1]],
  'engine/session.ts': [['% 180 === 0', `% ${STROKE} === 0`, 1]],
};
const patch = (url, source) => {
  const file = Object.keys(PATCHES).find((name) => url.endsWith(`/src/${name}`));
  const list = [...(url.endsWith('/src/engine/gas.ts') ? [OPENING] : []), ...(file === undefined || CYCLE === 720 ? [] : PATCHES[file])];
  return list.reduce((text, [from, to, count]) => {
    if (text.split(from).length - 1 !== count) throw new Error(`${url} に「${from}」が ${count} 個ありません`);
    return text.replaceAll(from, to);
  }, source);
};

registerHooks({
  resolve(name, context, next) {
    try {
      return next(name, context);
    } catch (error) {
      if (!name.startsWith('.')) throw error;
      try {
        return next(`${name}.ts`, context);
      } catch {
        return next(`${name}/index.ts`, context);
      }
    }
  },
  load(url, context, next) {
    if (url.endsWith('.json')) return next(url, { ...context, importAttributes: { type: 'json' } });
    const loaded = next(url, context);
    return url.includes('/src/') && loaded.source !== undefined && loaded.source !== null ? { ...loaded, source: patch(url, loaded.source.toString()) } : loaded;
  },
});
