// 定義を入れた URL の長さ（SHR-06・SHR-07、付録 I.5）。使い方: node --import ./hooks.mjs check-length.mjs
import { sampleEngine } from '../../src/share/experiment.ts';
import { SAMPLE_IDS } from '../../src/samples/index.ts';
import { rows } from './rows.mjs';
import { deflated, listed, named } from './share.mjs';
import { definitionOf, KINDS, randomOf } from './random.mjs';

const WAYS = { named, listed, deflated };
console.log('実験\tJSON\t名前つき\t値だけ\t縮める');
for (const id of SAMPLE_IDS) {
  const { definition } = sampleEngine(id);
  console.log([id, JSON.stringify(definition).length, ...Object.values(WAYS).map((way) => way(definition).length)].join('\t'));
}

const most = {};
for (const [k, kind] of KINDS.entries()) {
  for (let i = 0; i < 200; i += 1) {
    const { json } = definitionOf(kind, randomOf(1000 * k + i + 1));
    for (const [key, way] of Object.entries(WAYS)) most[key] = Math.max(most[key] ?? 0, way(json).length);
  }
}
console.log('でたらめな 2,000 の定義の最大', JSON.stringify(most));

// 公開した URL の一覧の 1 行ずつを、自分のエンジンにしたとしたら。`&own=` の 5 文字も足す
const list = rows.map(({ row, definition }) => ({
  row: row.length, rooms: 'rotor' in definition ? 3 : definition.cylinders.length,
  ...Object.fromEntries(Object.entries(WAYS).map(([key, way]) => [key, row.length + 5 + way(definition).length])),
}));
console.log(`一覧の ${list.length} 行（いまの最大 ${Math.max(...list.map(({ row }) => row))}）に、定義を足した長さの最大`);
for (const key of Object.keys(WAYS)) {
  const longest = (rooms) => Math.max(...list.filter((each) => each.rooms === rooms).map((each) => each[key]));
  console.log(`${key}\t1 室 ${longest(1)}\t2 室 ${longest(2)}\t3 室 ${longest(3)}\t4 室 ${longest(4)}\t6 室 ${longest(6)}\t2,000 を超える ${list.filter((each) => each[key] > 2000).length} 行`);
}
