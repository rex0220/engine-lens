// 結末（TST-07）。摩擦・発熱・着火の遅れを ±10% した 27 通り。使い方: … check-ends.mjs <0|1|2> <idle|backfire>
import { BACKFIRE, cases, firesOf, IDLE, KELVIN, runWith } from './engines.mjs';
const part = process.argv[2] === undefined ? undefined : Number(process.argv[2]);
const tell = (name, spec, changes, cycles, starts) => {
  const results = cases(part).map((each) => runWith(spec, { ...changes, ...each }, cycles, starts));
  const last = results.map(({ rows, halt }) => (halt === null ? `${rows.at(-1).rpm.toFixed(0)}` : `${halt}@${rows.length}`));
  const fires = results.map(({ rows }) => rows.map((row) => firesOf(row).length));
  console.log(name.padEnd(22), '結末', last.join(' '), '| 火の付いたサイクルの割合', [...new Set(fires.map((each) => (each.filter((n) => n > 0).length / each.length).toFixed(2)))].join(','));
};
if (process.argv[3] !== 'backfire') { tell('アイドル', IDLE, {}, 60); tell('アイドル 直噴', IDLE, { supply: 'direct' }, 60); }
if (process.argv[3] === 'idle') process.exit();
tell('バックファイア', BACKFIRE, {}, 40);
tell('バックファイア 直噴', BACKFIRE, { supply: 'direct' }, 40);
tell('バックファイア 400℃', BACKFIRE, { spot: 400 + KELVIN }, 40);
