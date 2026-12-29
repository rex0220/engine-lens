import type { Text } from './index';
import { ja, seated } from './ja';

// ロータリーのときの文（docs/architecture.md 10.5・10.6）。気筒・クランク・弁を、部屋・出力軸・ポートに置き換える。ここに無い文は、ピストンと同じ。
// ロータリーでは出ない話題（自然着火、水素、弁とピストン）の文は、ピストンの言葉のまま残る（DEF-12）。

const LETTERS = ['A', 'B', 'C'] as const;
/** 部屋の文字。`n` は 1 から数えた番号 */
const letter = (n: number): string => LETTERS[n - 1] ?? String(n);
const room = (n: number): string => `${letter(n)} 室`;

const ROOMS = seated({ one: room, others: 'ほかの部屋', all: '3 つの部屋', shaft: '出力軸', shrunk: '大気圧より低い圧力で縮んで' });

export const rotaryJa: Text = {
  ...ja,
  cylinder: { title: '部屋', name: room, short: letter, detail: (n, detail) => `${room(n)}、${detail}` },
  controls: { ...ja.controls, beforeSpark: (n) => `${room(n)}が点火した区間の直前へ戻ります。` },
  story: {
    ...ja.story,
    place: (cycle, n) => (n === null ? `${cycle}の` : `${cycle}、${room(n)}の`),
    angleOf: (n, angle) => `${room(n)}の ${angle}`,
    held: ROOMS.held,
    account: ROOMS.account,
    // ローターのまわりは 3 つの部屋のガスだけで、大気圧が直に押す面は無い（3aD-01）
    pressure: { ...ja.story.pressure, doing: { ...ja.story.pressure.doing, atmosphere: () => '大気圧より低いガスを押し' } },
    torque: ROOMS.torque,
    energy: { ...ja.story.energy, works: ROOMS.works },
    passed: {
      'top-dead-center': (angle) => `${angle} で、容積がいちばん小さくなりました。`,
      'bottom-dead-center': (angle) => `${angle} で、容積がいちばん大きくなりました。`,
      'intake-open': (angle) => `${angle} で吸気口が開きました。`,
      'intake-close': (angle) => `${angle} で吸気口が閉じました。`,
      'exhaust-open': (angle) => `${angle} で排気口が開きました。`,
      'exhaust-close': (angle) => `${angle} で排気口が閉じました。`,
    },
    provisional: '3 つの部屋が、別々の行程を同時に進めます。1 行程は、出力軸の 270° です。ローターは、出力軸の 3 分の 1 の速さで回ります。B 室と C 室は、仮の状態から始めています。落ち着くまで、何十サイクルもかかります。',
    guide: '「Step ▶」を押すと、出力軸が 15° 進みます。ローターは、その間に 5° 回ります。',
    otherSpark: (n) => `${room(n)}が点火`,
    eventNames: {
      ...ja.story.eventNames,
      'top-dead-center': '容積がいちばん小さくなる',
      'bottom-dead-center': '容積がいちばん大きくなる',
      'intake-open': '吸気口が開く',
      'intake-close': '吸気口が閉じる',
      'exhaust-open': '排気口が開く',
      'exhaust-close': '排気口が閉じる',
    },
  },
  figures: { ...ja.figures, names: { ...ja.figures.names, row: '行程の一覧' } },
  wave: {
    ...ja.wave,
    marks: { ...ja.wave.marks, intake: '吸気口', exhaust: '排気口' },
    note: '濃い線は直近の 1,080°、薄い線はその前の 1,080°。',
    cylinderNote: (n) => `細い青の線は、${room(n)}のガスのトルクです。`,
  },
  row: {
    ...ja.row,
    axis: '出力軸の角度',
    note: '行を押すと、部屋を選べます。▼は点火。1 行程は、出力軸の 270° です。',
    item: (n, stroke, isBurning, angle, spark) => `${room(n)}: ${stroke}行程${isBurning ? '・燃焼中' : ''}、部屋の角度 ${angle}${spark === null ? '' : `、点火は出力軸の ${spark}`}`,
  },
  pv: { ...ja.pv, note: '濃い線は直近の 1,080°、薄い線はその前の 1,080°。' },
  meters: {
    ...ja.meters,
    of: { angle: (n) => `${room(n)}の角度`, pressure: (n) => `${room(n)}の圧力`, temperature: (n) => `${room(n)}の温度` },
    flywheelNote: 'いまの勢い（ローターも含む、動く部品の全体の運動エネルギー）が、このサイクルの初めの何 % か',
  },
  values: {
    ...ja.values,
    columnsOf: ['初め', 'この\u200b部屋', 'ほかの\u200b部屋', '摩擦と\u200b負荷', '終わり'],
    of: {
      gasTorque: (n) => `${room(n)}のガスのトルク`,
      volume: (n) => `${room(n)}の容積`,
      gasMass: (n) => `${room(n)}のガスの質量`,
      fuelMass: (n) => `${room(n)}の燃料の質量`,
    },
  },
};
