// 試作の画面（設計書 11 章、付録 I.2・I.6）。製品の部品をそのまま読み込む。製品のファイルは変えない。
// 使い方: npx vite --config prototypes/phase3b/vite.config.mjs（FIGURE=new を付けると、断面図の寸法の決め方を、案のものに替える）
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { FIGURES } from './patches.mjs';

const patch = {
  name: 'phase3b:patch',
  enforce: 'pre',
  transform(code, id) {
    const name = Object.keys(FIGURES).find((each) => id.endsWith(each));
    if (process.env.FIGURE !== 'new' || name === undefined) return null;
    return FIGURES[name].reduce((text, [from, to]) => {
      if (text.split(from).length !== 2) throw new Error(`${name} に「${from}」が 1 つありません`);
      return text.replace(from, () => to);
    }, code);
  },
};
export default {
  root: fileURLToPath(new URL('./page', import.meta.url)),
  plugins: [patch, react(), tailwindcss()],
  server: { port: 4963, strictPort: true, fs: { allow: [fileURLToPath(new URL('../..', import.meta.url))] } },
  cacheDir: process.env.CACHE,
  build: { outDir: process.env.OUT, emptyOutDir: true },
};
