// コマの数ごとの、力の落ち方。衝突は見ない。使い方: … check-power.mjs idle|work <回転数> <絞り>
import { make, run } from './model.mjs';
const [, , mode, a, b] = process.argv;
const slips = [-8, -6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 8];
for (const slip of slips) {
  if (mode === 'idle') {
    const { rows, halt, state } = run(make({ slip }), 200);
    console.log('アイドル', String(slip).padStart(2), rows.length, halt ?? '回り続ける', rows.at(-1)?.rpm.toFixed(0), 'rpm', '1 サイクル目', rows[0]?.rpm.toFixed(0), state.angle.toFixed(1));
  } else {
    // ごく重いはずみ車で、回転数をほとんど変えずに 6 サイクル回す
    const { rows, halt } = run(make({ slip, inertia: 10, start: { rpm: Number(a), throttle: Number(b), load: 0 } }), 6);
    const last = rows.at(-1);
    console.log(a, 'rpm 絞り', b, String(slip).padStart(2), halt ?? '', '仕事', last?.work.toFixed(1), 'J 閉じたとき', ((last?.trapped ?? 0) * 1e6).toFixed(0), 'mg 最高', (last?.peak / 1e6).toFixed(2), 'MPa', last?.rpm.toFixed(0));
  }
}
