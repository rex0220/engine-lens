import type { ControlKey, EventKind, FailureReason, Stroke } from '../engine';
import type { Cost, Gain, IgnitionMark, Milestone, Passing, Wait } from '../explain';
import type { Model, SampleId } from '../samples';
import type { ShareProblem } from '../share';
import type { SettingKey, Settings } from '../share/experiment';
import type { LayoutId } from '../share/layout';
import type { Figure } from '../share/look';
import type { Quantity } from './format';
import type { AccountWords, SectionWords, StrokeWords, Work, WorksWords } from './story';

// 画面の文（docs/architecture.md 5.9）。en.ts は、これと同じ形にする。
// 数値は、書き方をそろえるため、文字にしてから渡す。

const STROKES: Readonly<Record<Stroke, string>> = { intake: '吸気', compression: '圧縮', expansion: '膨張', exhaust: '排気' };
const strokeName = ({ stroke, isBackward }: StrokeWords): string => `${isBackward ? '逆向きの' : ''}${STROKES[stroke]}行程`;
const COSTS: Readonly<Record<Cost, string>> = {
  compress: 'ガスを押し縮めるのに',
  'push-out': 'ガスを押し出すのに',
  'push-against': '大気圧より高いガスを押すのに',
  stretch: '大気圧より低いガスを引き伸ばすのに',
  'draw-in': 'ガスを吸い込むのに',
  pull: '大気圧より低いガスを引くのに',
};
const GAINS: Readonly<Record<Gain, string>> = { expand: 'ガスが膨らんで押したぶんの', atmosphere: '大気圧に押されたぶんの' };

const LESS = '未満';
/**
 * 勢いや仕事の量に、語を続ける。「3.1 J 使い」のように、単位の後には空白を置く。
 * 「0.01 J 未満を使い」のように、「未満」の後には置かず、要るときは助詞 `particle` をはさむ（5.9）
 */
const joined = (amount: string, rest: string, particle = ''): string => (amount.endsWith(LESS) ? `${amount}${particle}${rest}` : `${amount} ${rest}`);
/** 1 つの気筒の仕事。ちょうど 0 なら、「渡した」「使った」とは書かない（2aR-06） */
const did = ({ type, amount }: Work): string => (type === 'none' ? joined(amount, 'で') : joined(amount, { gain: '渡し', cost: '使い' }[type], 'を'));
/** 書くトルクが全気筒の合計なら、そう書く */
const allGas = (isTotal: boolean, particle: string): string => (isTotal ? `全気筒のガス${particle}、合わせて` : `ガス${particle}`);

/** 数字で始まる語だけ、両側に空白を置く */
const spaced = (word: string): string => (/^[-\d]/.test(word) ? ` ${word} ` : word);

/** 行程の収支。速さが 0 になったときは、「無くなりました」で終える */
function account({ extent, isPrevious, start, end, before, after, gas, others, resistance, ...words }: AccountWords): string {
  const name = `${isPrevious ? '1 つ前の' : ''}${strokeName(words)}`;
  const since = extent === 'part' ? `${start} で` : `${name}の初めに`;
  const scope = { whole: `${name}では、`, 'so-far': `${name}の初めからここまでに、`, part: `${start} から ${end} までに、` }[extent];
  const net = gas.type !== 'none' && gas.isNet ? '差し引き ' : ' ';
  const used = (verb: string): string => `摩擦と負荷に ${joined(resistance, verb, 'を')}`;
  const isNow = after === null ? 'また速さが 0 になりました。' : `勢いは ${joined(after, 'になりました。')}`;
  if (others !== null) {
    // 勢いは全体に 1 つなので、この気筒とほかの気筒に分ける（6.6）
    const why = gas.type === 'none' ? '' : gas.type === 'gain' ? { expand: 'ガスが膨らんで押して', atmosphere: '大気圧に押されて' }[gas.way] : COSTS[gas.way];
    const works = `${others.seat.number} 番は${why}${net}${did(gas)}、ほかの気筒は ${did(others.work)}、`;
    if (before === null) return `${isPrevious ? `${name}では、` : ''}速さ 0 から、${works}${used('使い')}、${isNow}`;
    if (after === null) return `${since}、勢いは ${joined(before, 'ありました')}。${works}${used('使って')}、無くなりました。`;
    return `${scope}${works}${used('使い')}、勢いは ${joined(before, 'から')} ${joined(after, 'になりました')}。`;
  }
  /** `kept` は、受け取ったぶんの続け方 */
  const taken = (kept: string): string => {
    if (gas.type === 'none') return `ガスの仕事が ${joined(gas.amount, 'で')}、`;
    return gas.type === 'gain' ? `${GAINS[gas.way]}${net}${joined(gas.amount, kept)}、` : `${COSTS[gas.way]}${net}${gas.amount}、`;
  };
  if (before === null) return `${isPrevious ? `${name}では、` : ''}速さ 0 から、${taken('を受け取り')}${used('使い')}、${isNow}`;
  if (after !== null) return `${scope}${taken('を受け取り')}${used('使い')}、勢いは ${joined(before, 'から')} ${joined(after, 'になりました')}。`;
  return `${since} ${joined(before, 'あった')}勢いは、${taken('を足しても')}${used('使われて')}、無くなりました。`;
}

/** 1 区間の、気筒ごとの仕事 */
const works = ({ seat, degrees, own, others, resistance }: WorksWords): string => `この ${degrees} で、${seat.number} 番は ${did(own)}、ほかの気筒は ${did(others)}、摩擦と負荷に ${joined(resistance, '使いました', 'を')}。`;

function section({ place, start, end, isBackward, isBurning, ending, stroke }: SectionWords): string {
  const name = `${place}${STROKES[stroke]}行程`;
  const range = `（${start} → ${end}）`;
  if (ending === 'stopped') return `${name}${isBackward ? 'の角度' : ''}で停止${range}`;
  if (ending === 'reversed') return `${name}${isBackward ? 'の角度で、正転に戻る' : 'で逆転'}${range}`;
  if (isBackward) return `${name}の角度を、${isBurning ? '燃えながら' : ''}逆向きに${range}`;
  return `${name}${isBurning ? '・燃焼中' : ''}${range}`;
}

export const ja = {
  /** 文と文の間に置くもの */
  gap: '',
  language: '言語',
  title: 'Engine Lens',
  sample: '実験',
  samples: {
    'idle-1': '標準のアイドル',
    'light-flywheel-1': '軽いはずみ車',
    'kick-start-1': 'キックで始動',
    'early-spark-1': '早すぎる点火',
    'balancer-1': 'バランサーの有無',
    'twin-1': '直列 2 気筒',
    'four-1': '直列 4 気筒',
    'six-1': '直列 6 気筒',
    'knock-1': 'ノッキング',
    'diesel-idle-1': 'ディーゼルのアイドル',
    'diesel-cold-1': '圧縮比の足りない始動',
  } satisfies Record<SampleId, string>,
  /** 実験を選ぶ欄の分け方 */
  models: { single: '単気筒', multi: '多気筒', diesel: 'ディーゼル' } satisfies Record<Model, string>,
  share: {
    copy: 'URL をコピー',
    copyNote: 'いまの状態を、図の見え方ごと開ける URL をコピーします。',
    copied: 'コピーしました',
    manual: '自動でコピーできませんでした。この URL を、選んでコピーしてください。',
    address: 'コピーする URL',
    tooFar: 'この状態は URL にできません。時間、サイクルの数、温度などが、URL で扱える範囲を超えています。',
    problems: {
      unreadable: '共有 URL を読めませんでした。途中で切れているか、書き換わっています。',
      newer: 'この共有 URL は、新しい版の Engine Lens で作られています。ページを読み直すと、開けることがあります。',
      'unknown-sample': 'この共有 URL の実験は、この版の Engine Lens にはありません。',
      'out-of-range': 'この共有 URL は、組み替えの値が範囲の外なので、開けません。',
      impossible: 'この共有 URL は、ありえない状態を指しているので、開けません。',
    } satisfies Record<ShareProblem, string>,
    /** 開けなかったときに、代わりに出しているもの */
    instead: { start: '標準のアイドルを出しています。', same: '画面は、そのままです。' },
    dropped: '共有 URL の 1 つ前の記録は、いまの状態とつながらないので、使えませんでした。いまの状態だけを開きました。',
    close: '閉じる',
  },
  strokes: STROKES,
  burning: '燃焼中',
  /** 噴いた軽油に、まだ火が付いていない */
  waiting: '着火待ち',
  /** 選んで見る気筒。`n` は 1 から数えた番号 */
  cylinder: { title: '気筒', name: (n: number) => `${n} 番`, detail: (n: number, detail: string) => `${n} 番、${detail}` },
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
    /** 2 気筒以上のときの、点火の直前へ戻る説明 */
    beforeSpark: (n: number) => `${n} 番が点火した区間の直前へ戻ります。`,
    history: '履歴',
    /** `oldest` は、古い記録が捨てられた後の、戻れるいちばん古い番号 */
    historyText: (at: string, latest: string, oldest: string | null) => `${at} / ${latest}${oldest === null ? '' : `（${oldest} から）`}`,
    throttle: '絞り',
    amount: '噴く量',
    load: '負荷',
    advance: '進角',
    timing: '噴射の時期',
    timingNote: '上死点の何度前に噴くか',
    spark: '点火する',
    injection: '噴射する',
  },
  story: {
    title: '解説',
    skipping: (done: number, whole: number) => `まとめて進めています: ${done} / ${whole} サイクル`,
    /** 何サイクル目か。`before` は、始めた所より前へ逆転したとき */
    cycle: { nth: (count: string) => `${count} サイクル目`, before: (count: string) => `始めた所より ${count} サイクル前` },
    /** 何サイクル目の、どの気筒か。後ろに、行程の名前か角度が続く。1 気筒なら `n` は null */
    place: (cycle: string, n: number | null) => (n === null ? `${cycle}の` : `${cycle}、${n} 番の気筒の`),
    angleOf: (n: number, angle: string) => `${n} 番の気筒の ${angle}`,
    headline: {
      start: (angle: string) => `始まり（${angle}）`,
      opened: (angle: string) => `共有 URL で開いた状態（${angle}）`,
      oldest: (angle: string) => `残っている、いちばん古い記録（${angle}）`,
      control: (place: string, angle: string) => `${place} ${angle} で操作`,
      section,
      stroke: (place: string, words: StrokeWords) => `${place}${STROKES[words.stroke]}行程${words.isBackward ? 'の角度を、逆向きに' : ''}`,
    },
    failed: {
      'step-limit': '動きがごくゆっくりになり、決めた回数では計算しきれないので、ここで止めました。',
      'out-of-range': '回転数か状態の値が、この計算で扱える範囲を超えたので、ここで止めました。',
    } satisfies Record<FailureReason, string>,
    held: (gas: string, limit: string, isTotal: boolean) => `止まっています。${allGas(isTotal, 'が')}クランクを回すトルクは ${gas} で、摩擦と負荷で支えられる ${limit} を越えません。`,
    account,
    partial: '行程の全体は、「Reset」で始めから動かすと見られます。途中で操作していれば、同じ動きにはなりません。',
    only: 'これは、直前の区間だけの収支です。',
    first: '動かし始めたところが、この行程の途中でした。',
    ignition: {
      off: '点火は切ってあります。',
      before: '点火の前です。',
      missed: (angle: string) => `この圧縮では、点火していません。いまの点火の角度（${angle}）は、もう通り過ぎています。`,
      after: (angle: string | null, highest: string) => `${angle === null ? '' : `${angle} での`}点火の後です。圧力は ${highest} まで上がりました。`,
    },
    worst: (words: StrokeWords, ago: string, among: string, before: string, lost: string | null) =>
      `直近の ${among} つの行程で、いちばん勢いを失ったのは、${ago} つ前の${strokeName(words)}です。${lost === null ? joined(before, 'を、すべて') : `${joined(before, 'のうち')}、${joined(lost, 'を')}`}失いました。`,
    changed: {
      names: { throttle: '絞り', amount: '噴く量', load: '負荷', advance: '進角', spark: '点火', injection: '噴射' } satisfies Record<ControlKey, string>,
      timing: '噴射の時期',
      spark: { on: 'オン', off: 'オフ' },
      one: (name: string, from: string | null, to: string) => `${name}を${from === null ? '' : `${spaced(from)}から`}${spaced(to)}に`,
      all: (changes: readonly string[]) => `${changes.join('、')}変えました。時間は進んでいません。`,
    },
    spark: (angle: string, duration: string | null) => (duration === null ? `${angle} で点火しましたが、燃える燃料がほとんどありません。` : `${angle} で点火しました。${duration} かけて燃えます。`),
    burnt: (angle: string, duration: string) => `${angle} で燃え終わりました。点火から ${duration} です。`,
    passed: {
      'top-dead-center': (angle: string) => `${angle} で上死点に着きました。`,
      'bottom-dead-center': (angle: string) => `${angle} で下死点に着きました。`,
      'intake-open': (angle: string) => `${angle} で吸気弁が開きました。`,
      'intake-close': (angle: string) => `${angle} で吸気弁が閉じました。`,
      'exhaust-open': (angle: string) => `${angle} で排気弁が開きました。`,
      'exhaust-close': (angle: string) => `${angle} で排気弁が閉じました。`,
    } satisfies Record<Passing, (angle: string) => string>,
    pressure: {
      doing: {
        compress: (gas: string) => `${gas}を押し縮め`,
        'push-out': (gas: string) => `${gas}を押し出し`,
        'push-against': (gas: string) => `大気圧より高い${gas}を押し`,
        stretch: (gas: string) => `大気圧より低い${gas}を引き伸ばし`,
        'draw-in': (gas: string) => `${gas}を吸い込み`,
        pull: (gas: string) => `大気圧より低い${gas}を引き`,
        expand: (gas: string) => `${gas}が膨らんで押し`,
        atmosphere: () => '大気圧に押され',
      } satisfies Record<Cost | Gain, (gas: string) => string>,
      gas: 'ガス',
      burningGas: '燃えているガス',
      up: (doing: string, from: string, to: string) => `${doing}、圧力は ${from} から ${to} に上がりました。`,
      down: (doing: string, from: string, to: string) => `${doing}、圧力は ${from} から ${to} に下がりました。`,
      same: (doing: string, at: string) => `${doing}、圧力はほぼ ${at} のままでした。`,
    },
    torque: {
      'far-above': (gas: string, resistance: string, isTotal: boolean) => `いま、${allGas(isTotal, 'は')}回る向きに ${gas} で押し、摩擦と負荷の ${resistance} を大きく上回ります。`,
      above: (gas: string, resistance: string, isTotal: boolean) => `いま、${allGas(isTotal, 'は')}回る向きに ${gas} で押し、摩擦と負荷の ${resistance} を上回ります。`,
      even: (gas: string, _: string, isTotal: boolean) => `いま、${allGas(isTotal, 'が')}回る向きに押す ${gas} は、摩擦と負荷に、ほぼ釣り合っています。`,
      below: (gas: string, resistance: string, isTotal: boolean) => `いま、${allGas(isTotal, 'は')}回る向きに ${gas} で押していますが、摩擦と負荷の ${resistance} に足りません。`,
      against: (gas: string, resistance: string, isTotal: boolean) => `いま、${allGas(isTotal, 'は')}回る向きと逆に ${gas} で押し、摩擦と負荷の ${resistance} とともに、回転を妨げています。`,
      none: (_: string, resistance: string, isTotal: boolean) => `いま、${isTotal ? '全気筒のガスのトルクは、合わせて' : 'ガスのトルクは'}ほぼ 0 で、摩擦と負荷の ${resistance} が、回転を妨げています。`,
      net: (net: string, isBackward: boolean) => `正味トルクは ${net}${isBackward ? '（負が逆向き）' : ' '}です。`,
    },
    energy: {
      alone: (angle: string, changed: string) => `この ${angle} で、動く部品の全体の勢いは${changed}。`,
      /** 2 気筒以上のとき。`works` の後に、`whole` が続く */
      works,
      whole: (changed: string) => `動く部品の全体の勢いは${changed}。`,
      gained: (amount: string, after: string) => ` ${joined(amount, '増え', 'だけ')}、${joined(after, 'になりました')}`,
      paid: (amount: string, after: string) => ` ${joined(amount, '減り', 'だけ')}、${joined(after, 'になりました')}`,
      same: (_: string, after: string) => `変わらず、${joined(after, 'のままでした')}`,
    },
    standing: (speed: string, energy: string) => `回転数は ${speed}、勢い（運動エネルギー）は ${joined(energy, 'です')}。`,
    provisional: '2 番から後の気筒は、仮の状態から始めています。落ち着くまで、何十サイクルもかかります。',
    guide: '「Step ▶」を押すと、クランクが 15° 進みます。',
    latest: {
      spark: (place: string, angle: string) => `直近の点火は、${place} ${angle} です。`,
      reversed: (place: string, angle: string) => `直近の逆転は、${place} ${angle} です。`,
      stopped: (place: string, angle: string) => `直近に止まったのは、${place} ${angle} です。`,
    } satisfies Record<Milestone, (place: string, angle: string) => string>,
    firstStroke: '動かし始めてから、1 つ目の行程です。',
    less: (amount: string) => `${amount} ${LESS}`,
    events: (list: readonly string[]) => `できごと: ${list.join('、')}`,
    event: (angle: string, name: string) => `${angle} ${name}`,
    /** ほかの気筒の点火。角度は、気筒によって違うので書かない */
    otherSpark: (n: number) => `${n} 番が点火`,
    eventNames: {
      'top-dead-center': '上死点',
      'bottom-dead-center': '下死点',
      'intake-open': '吸気弁が開く',
      'intake-close': '吸気弁が閉じる',
      'exhaust-open': '排気弁が開く',
      'exhaust-close': '排気弁が閉じる',
      spark: '点火',
      'burn-end': '燃え終わり',
      injection: '軽油の噴射',
      ignition: '自然着火',
      knock: 'ノッキング',
      reversed: '逆転',
      stopped: '停止',
    } satisfies Record<EventKind, string>,
  },
  figures: {
    title: '大きく見る図',
    names: { section: '断面図', wave: '波形', row: '並び', pv: 'PV 線図' } satisfies Record<Figure, string>,
    /** 小さい図の題に、いま見えているものを添える */
    named: (figure: string, detail: string) => `${figure}: ${detail}`,
  },
  wave: {
    quantity: '波形の縦軸',
    quantities: { torque: '正味トルク', pressure: '圧力', temperature: '温度', speed: '回転数' } satisfies Partial<Record<Quantity, string>>,
    withUnit: (name: string, unit: string) => `${name}（${unit}）`,
    marks: { intake: '吸気弁', exhaust: '排気弁', spark: '点火', injection: '噴射' },
    /** 実際に火が付いた角度の印。`early` は、火花より前の自然着火 */
    ignitions: { ignition: '着火', early: '自然着火', knock: 'ノッキング' } satisfies Record<IgnitionMark['kind'], string>,
    /** 噴いた軽油が、火を待っていた間。`unlit` は、付かずに終わった */
    waits: { lit: '着火の遅れ', waiting: '着火待ち', unlit: '着火せず' } satisfies Record<Wait['result'], string>,
    /** 狭い図で使う、行程の名前 */
    shortStrokes: STROKES,
    note: '濃い線は直近の 720°、薄い線はその前の 720°。',
    torqueNote: '緑は正転の向きに、赤は逆の向きに回すトルクです。',
    /** 2 気筒以上のときに足す */
    cylinderNote: (n: number) => `細い青の線は、${n} 番のガスのトルクです。`,
  },
  row: {
    axis: 'クランクの角度',
    /** 一覧の、幅の足りないところで使う行程の名前 */
    shortStrokes: { intake: '吸', compression: '圧', expansion: '膨', exhaust: '排' } satisfies Record<Stroke, string>,
    note: '気筒を押すと選べます。▼は点火、炎の印は燃焼中。高さは計算のとおりで、間隔は模式です。',
    /** 読み上げの一覧。`spark` は、点火するクランクの角度。点火を切ってあれば null */
    item: (n: number, stroke: string, isBurning: boolean, angle: string, spark: string | null) =>
      `${n} 番: ${stroke}行程${isBurning ? '・燃焼中' : ''}、気筒の角度 ${angle}${spark === null ? '' : `、点火はクランクの ${spark}`}`,
  },
  pv: { atmosphere: '大気圧', note: '濃い線は直近の 720°、薄い線はその前の 720°。' },
  cutaway: {
    describe: (gas: string, news: readonly string[]) => `断面図: ${[gas, ...news].join('、')}`,
    intake: '吸気',
    exhaust: '排気',
    shaft: 'バランサー軸',
    shake: '揺らす力',
    reversed: '逆転',
    still: '速さ 0',
    stopped: '停止',
    /** 軽油の着火の遅れ。`angle` は、噴いてから進んだ角度。逆向きに回っていて付いたら null */
    delay: { title: '着火まで', text: (angle: string | null, time: string) => (angle === null ? time : `${angle}・${time}`) },
    knock: 'ノッキング',
    note: '長さと動きは計算のとおり。厚み、弁の動き、はずみ車とおもりの大きさは模式です。',
    /** 2 気筒以上のときに足す */
    enlarged: '小さい気筒を、1 気筒のときと同じ大きさに拡大しています。',
    /** 自然着火を計算する実験のときに足す */
    marks: '霧・炎・ノッキングの印も模式で、どこから火が付くかは計算していません。',
  },
  /** 画面で変えられる値（5.11） */
  settings: {
    names: {
      layout: '気筒の並び',
      inertia: 'はずみ車の慣性',
      ratio: '圧縮比',
      octane: 'オクタン価',
      wall: '壁の温度',
      mass: '往復する部品の質量',
      weight: '釣り合いおもり',
      shaft: 'バランサー軸',
      from: '始め方',
      rpm: '初めの回転数',
      throttle: '絞り',
      amount: '噴く量',
      load: '負荷',
      advance: '進角',
      spark: '点火',
      injection: '噴射',
    } satisfies Record<SettingKey, string>,
    /** 軽油の、進角 */
    timing: '噴射の時期',
    /** 2 気筒以上の、往復する部品の質量 */
    total: (name: string) => `${name}（合計）`,
    layouts: { '1': '1 気筒', '2-360': '直列 2 気筒（360°）', '2-180': '直列 2 気筒（180°）', '4': '直列 4 気筒', '6': '直列 6 気筒' } satisfies Record<LayoutId, string>,
    from: { running: '回転中から', kick: 'キックから' } satisfies Record<Settings['from'], string>,
    /** 選ぶ欄に出す、くわしい書き方 */
    fromChoices: { running: '回転中から（吸気の上死点）', kick: 'キックから（圧縮の初め）' } satisfies Record<Settings['from'], string>,
    spark: { on: 'オン', off: 'オフ' },
    /** 操作の値の、初めと終わり */
    start: (name: string) => `${name}の初めの値`,
    end: (name: string) => `${name}の終わりの値`,
  },
  changes: {
    title: '標準と違う値',
    none: 'なし',
    standard: (value: string) => `（標準 ${value}）`,
    restore: '戻す',
    restart: '戻して始めから',
    /** ボタンの読み上げの名前 */
    action: (label: string, name: string) => `${label}: ${name}`,
  },
  meters: {
    title: '計測',
    angle: '角度',
    speed: '回転数',
    pressure: '圧力',
    temperature: '温度',
    torque: '正味トルク',
    /** 2 気筒以上のときの、選んだ気筒の値の名前 */
    of: { angle: (n: number) => `${n} 番の角度`, pressure: (n: number) => `${n} 番の圧力`, temperature: (n: number) => `${n} 番の温度` },
    flywheel: 'はずみ車の残り',
    flywheelNote: 'いまの勢い（ピストンなども含む、動く部品の全体の運動エネルギー）が、このサイクルの初めの何 % か',
  },
  tabs: { title: '値の欄', names: { values: '値', rebuild: '組み替え', compare: '前と後', vibration: '振動' } },
  values: {
    // \u200b は、狭い窓で折り返してよいところ
    accounts: '行程ごとの\u200b勢い（J）',
    columns: ['初め', 'ガス', '摩擦と\u200b負荷', '終わり'],
    /** 2 気筒以上のとき */
    columnsOf: ['初め', 'この\u200b気筒', 'ほかの\u200b気筒', '摩擦と\u200b負荷', '終わり'],
    noAccounts: 'まだ進めていません。',
    between: (start: string, end: string) => `${start} → ${end}`,
    gasTorque: 'ガスのトルク',
    resistance: '摩擦と負荷',
    net: '正味トルク',
    reciprocating: '往復する部品',
    reciprocatingNote: 'ピストンなどを加速・減速するぶん。正味トルクには含めません。',
    volume: '容積',
    gasMass: 'ガスの質量',
    fuelMass: '燃料の質量',
    time: '時間',
    timeNote: '始めてからの、計算の中の時間',
    /** 2 気筒以上のときの名前。合計のトルクと、選んだ気筒の値 */
    totalGasTorque: 'ガスのトルク（合計）',
    of: {
      gasTorque: (n: number) => `${n} 番のガスのトルク`,
      volume: (n: number) => `${n} 番の容積`,
      gasMass: (n: number) => `${n} 番のガスの質量`,
      fuelMass: (n: number) => `${n} 番の燃料の質量`,
    },
  },
  rebuild: {
    apply: 'この値で、始めからやり直す',
    note: '押すまでは変わりません。いまの操作の値は引き継ぎ、いまの結果は「前と後」に残します。',
    singleOnly: '1 気筒のときだけ',
    range: (min: string, max: string) => `${min}〜${max}`,
    wrong: (min: string, max: string) => `${min}〜${max} の数を書いてください`,
  },
  compare: {
    title: '組み替えの前と後',
    none: 'まだ組み替えていません。「組み替え」で値を変えると、前と後の結果が、ここに並びます。',
    columns: { item: '項目', before: '前', after: '後' },
    controlled: { name: '途中で操作を変えたか', yes: '変えた', no: '変えていない', noKept: '残っている記録では、変えていない' },
    zero: {
      name: '速さが 0 になったか',
      none: 'なっていない',
      noneKept: '残っている記録では、なっていない',
      /** `n` は、2 気筒以上のときの、行程と角度を読んだ気筒の番号。1 気筒なら null */
      at: (cycle: string, n: number | null, words: StrokeWords, angle: string, isReversed: boolean, ignition: string | null) =>
        `${cycle}${n === null ? 'の' : `、${n} 番の`}${strokeName(words)}の ${angle} で${isReversed ? '逆転' : '停止'}${ignition === null ? '' : `（${ignition}）`}`,
      ignition: { off: '点火は切ってある', before: '点火の前', missed: '点火の角度を過ぎていて、点火せず', after: '点火の後' },
    },
    speed: '平均の回転数',
    pressure: '最高圧力',
    shake: '台を揺らす力の最大',
    swing: '回転の揺れ（速さの差 ÷ 平均）',
    couples: { first: '一次の偶力', second: '二次の偶力' },
    when: { name: 'いつの値か', text: (cycle: string, degrees: string) => `${cycle}までの ${degrees}`, start: '始めたところ' },
    unknown: 'まだ求められない',
    cyclesDiffer: '前と後で、サイクルの数が違います。',
  },
  vibration: {
    orders: '揺れの大きさ',
    columns: ['おもり無し', 'いま', '消えた割合'],
    rows: { first: '一次', second: '二次', vertical: '上下', horizontal: '横', name: (order: string, direction: string) => `${order}・${direction}` },
    basis: (degrees: string, speed: string) => `直近 ${degrees} の平均の ${speed} で、一定に回るときの値。一次は 1 回転に 1 回、二次は 2 回の揺れです。`,
    unknown: 'まだ求められません。進めると、直近の平均の回転数から求めます。',
    nothing: 'もともと 0',
    /** 2 気筒以上のときに足す、偶力の表 */
    couples: '偶力の大きさ',
    coupleNote: '偶力は、気筒の並びの真ん中のまわりに、台を傾けるように揺らします。気筒の間隔は、仮の値です。',
    now: { vertical: 'いまの力（上が正）', horizontal: 'いまの力（右が正）', size: 'いまの力の大きさ' },
    note: '断面図の矢印は、いまの力です。長さは、直近 2 サイクルの最大を基準にしています。トルクの反動（台をねじる力）は、求めていません。',
  },
};
