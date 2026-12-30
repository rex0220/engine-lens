import type { Text } from './index';

// 自分のエンジンと、共有されたエンジンでだけ、替える文（BLD-06、docs/architecture.md 11.6）。公開済みの実験の文は、1 字も変えない（SHR-05）。
// `base` は、エンジンの形に合う組（ja.ts か rotary-ja.ts）。ここに無い文は、そのまま使う。

export const ownJa = (base: Text): Text => ({
  ...base,
  changes: { ...base.changes, title: '写した元と違う値', standard: (value) => `（写した元 ${value}）` },
  compare: { ...base.compare, title: '写した元と、いまの結果' },
  cutaway: { ...base.cutaway, enlarged: () => '気筒の太さをいつも同じにして描いています。' },
  rotary: { ...base.rotary, note: `${base.rotary.note}頂点までの長さをいつも同じにして描いています。` },
  story: {
    ...base.story,
    hydrogen: { ...base.story.hydrogen, assumed: '熱い所の温度は、設定した値です。' },
    belt: {
      ...base.story.belt,
      assumed: '弁の揚程は、設定した値です。コマの角度と、弁とピストンの形（閉じた弁は天井とそろい、ピストンは平ら）は、仮のものです。',
      blocked: (canGoBack) => `弁がピストンに当たっているので、進めません。操作を変えても同じです。${canGoBack ? '「◀ Step Back」で戻るか、' : ''}「作る」でずれを変えて、動かし直してください。`,
    },
  },
  values: { ...base.values, omitted: omittedFor(base.values.omitted) },
});

/** 計算していないことの一覧。中身は公開済みの実験と同じで、書き出しだけを替える */
const omittedFor = (omitted: Text['values']['omitted']): Text['values']['omitted'] =>
  Object.fromEntries(Object.entries(omitted).map(([key, text]) => [key, text.replace('この実験では', 'このエンジンでは')])) as typeof omitted;
