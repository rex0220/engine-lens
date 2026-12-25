import type { Halt, Stroke } from '../engine';
import type { SampleId } from '../samples';

// 画面の文（docs/architecture.md 5.9）。英語の辞書は、これと同じ形で足す（5.15 の 4）。
// 数値は、書き方をそろえるため、文字にしてから渡す。

export const ja = {
  title: 'Engine Lens',
  /** まだ作っていない欄に出す（5.6）。v1.0.0 には残さない */
  notYet: 'この欄は、まだ作っていません。',
  sample: '実験',
  samples: {
    'idle-1': '標準のアイドル',
    'light-flywheel-1': '軽いはずみ車',
    'kick-start-1': 'キックで始動',
    'early-spark-1': '早すぎる点火',
    'balancer-1': 'バランサーの有無',
  } satisfies Record<SampleId, string>,
  strokes: { intake: '吸気', compression: '圧縮', expansion: '膨張', exhaust: '排気' } satisfies Record<Stroke, string>,
  burning: '燃焼中',
  controls: {
    title: '操作',
    run: '▶ Run',
    pause: '⏸ Pause',
    end: '■ 止める',
    step: 'Step ▶',
    stepBack: '◀ Step Back',
    nextStroke: '次の行程',
    skip: (cycles: number) => `${cycles} サイクル`,
    skipNote: (cycles: number) => `${cycles} サイクルぶんを、まとめて進めます。速さが 0 になったら、そこで止まります。`,
    reset: 'Reset',
    resetNote: '初めの状態に戻します。',
    more: 'ほかの操作',
    speed: '速さ',
    speedNote: (slowness: number) => `実際の 1/${slowness} の速さ`,
    before: '直前へ',
    landmarks: { stopped: '止まった', reversed: '逆転', spark: '点火' },
    beforeNotes: { stopped: '止まった区間の直前へ戻ります。', reversed: '逆転した区間の直前へ戻ります。', spark: '点火した区間の直前へ戻ります。' },
    history: '履歴',
    historyText: (at: string, latest: string) => `${at} / ${latest}`,
    throttle: '絞り',
    load: '負荷',
    advance: '進角',
    spark: '点火する',
  },
  story: {
    title: '解説',
    skipping: (done: number, whole: number) => `まとめて進めています: ${done} / ${whole} サイクル`,
    halts: {
      stopped: '止まっています。ガスがクランクを回す力が、摩擦と負荷を越えません。',
      'step-limit': '動きがごくゆっくりになり、決めた回数では計算しきれないので、ここで止めました。',
      'out-of-range': '回転数か状態の値が、この計算で扱える範囲を超えたので、ここで止めました。',
    } satisfies Record<Halt, string>,
  },
  figures: { cutaway: '断面図', wave: '波形', pv: 'PV 線図' },
  cutaway: {
    describe: (gas: string) => `断面図: ${gas}`,
    intake: '吸気',
    exhaust: '排気',
    shaft: 'バランサー軸',
    reversed: '逆転',
    still: '速さ 0',
    stopped: '停止',
    note: '長さと動きは計算のとおり。厚み、弁の動き、はずみ車とおもりの大きさは模式です。',
  },
  changes: '標準と違う値',
  meters: {
    title: '計測',
    angle: '角度',
    speed: '回転数',
    pressure: '圧力',
    temperature: '温度',
    torque: '正味トルク',
    flywheel: 'はずみ車の残り',
    flywheelNote: 'いまの勢い（運動エネルギー）が、このサイクルの初めの何 % か',
  },
  values: '値',
};
