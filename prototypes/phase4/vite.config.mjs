// 「エンジンと実験」のタブの見本（設計書 12.3、付録 J.3）。製品の部品を読み込む。製品のファイルは変えない。
// 使い方: CACHE=… OUT=… npx vite build --config prototypes/phase4/vite.config.mjs（1 つのフォルダーに書き出して、測る）
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';

export default {
  root: fileURLToPath(new URL('./page', import.meta.url)),
  base: './',
  plugins: [react(), tailwindcss()],
  cacheDir: process.env.CACHE,
  build: { outDir: process.env.OUT, emptyOutDir: true },
};
