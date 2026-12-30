import type { ControlKey, FailureReason, Stroke, ValveName } from '../engine';
import type { Cost, Gain, Ignition, IgnitionMark, Milestone, Passing, Remaining, Wait } from '../explain';
import type { Model, SampleId } from '../samples';
import type { ShareProblem } from '../share';
import type { SettingKey, Settings } from '../share/experiment';
import type { LayoutId } from '../share/layout';
import type { Figure } from '../share/look';
import type { Quantity } from './format';
import type { AccountWords, DelayWords, HitWords, SectionWords, StrokeWords, Work, WorksWords } from './story';

// 画面の文（docs/architecture.md 5.9）。en.ts は、これと同じ形にする。
// 数値は、書き方をそろえるため、文字にしてから渡す。

const STROKES: Readonly<Record<Stroke, string>> = { intake: '吸気', compression: '圧縮', expansion: '膨張', exhaust: '排気' };
const VALVES: Readonly<Record<ValveName, string>> = { intake: '吸気弁', exhaust: '排気弁' };
/** 両方の弁なら「排気弁と吸気弁」 */
const valveNames = (valves: readonly ValveName[]): string => valves.map((valve) => VALVES[valve]).join('と');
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
/** 作動室と軸の呼び方。ロータリー（rotary-ja.ts）では、部屋と出力軸（10.6） */
export interface SeatNames {
  /** 1 つ。`n` は 1 から数えた番号 */
  readonly one: (n: number) => string;
  readonly others: string;
  readonly all: string;
  readonly shaft: string;
  /** 大気圧より低いガスの入った所が縮んで、勢いを渡したとき（3aD-01） */
  readonly shrunk: string;
}

/** 数字で始まる語だけ、両側に空白を置く */
const spaced = (word: string): string => (/^[-\d]/.test(word) ? ` ${word} ` : word);

/** 行程の収支。速さが 0 になったときは、「無くなりました」で終える */
function account(names: SeatNames, { extent, isPrevious, start, end, before, after, gas, others, resistance, ...words }: AccountWords): string {
  const name = `${isPrevious ? '1 つ前の' : ''}${strokeName(words)}`;
  const since = extent === 'part' ? `${start} で` : `${name}の初めに`;
  const scope = { whole: `${name}では、`, 'so-far': `${name}の初めからここまでに、`, part: `${start} から ${end} までに、` }[extent];
  const net = gas.type !== 'none' && gas.isNet ? '差し引き ' : ' ';
  const used = (verb: string): string => `摩擦と負荷に ${joined(resistance, verb, 'を')}`;
  const isNow = after === null ? 'また速さが 0 になりました。' : `勢いは ${joined(after, 'になりました。')}`;
  if (others !== null) {
    // 勢いは全体に 1 つなので、この気筒とほかの気筒に分ける（6.6）
    const why = gas.type === 'none' ? '' : gas.type === 'gain' ? { expand: 'ガスが膨らんで押して', atmosphere: names.shrunk }[gas.way] : COSTS[gas.way];
    const works = `${names.one(others.seat.number)}は${why}${net}${did(gas)}、${names.others}は ${did(others.work)}、`;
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

/** 呼び方の入る文 */
export function seated(names: SeatNames) {
  /** 書くトルクが全気筒の合計なら、そう書く */
  const allGas = (isTotal: boolean, particle: string): string => (isTotal ? `${names.all}のガス${particle}、合わせて` : `ガス${particle}`);
  return {
    held: (gas: string, limit: string, isTotal: boolean) => `止まっています。${allGas(isTotal, 'が')}${names.shaft}を回すトルクは ${gas} で、摩擦と負荷で支えられる ${limit} を越えません。`,
    account: (words: AccountWords) => account(names, words),
    torque: {
      'far-above': (gas: string, resistance: string, isTotal: boolean) => `いま、${allGas(isTotal, 'は')}回る向きに ${gas} で押し、摩擦と負荷の ${resistance} を大きく上回ります。`,
      above: (gas: string, resistance: string, isTotal: boolean) => `いま、${allGas(isTotal, 'は')}回る向きに ${gas} で押し、摩擦と負荷の ${resistance} を上回ります。`,
      even: (gas: string, _: string, isTotal: boolean) => `いま、${allGas(isTotal, 'が')}回る向きに押す ${gas} は、摩擦と負荷に、ほぼ釣り合っています。`,
      below: (gas: string, resistance: string, isTotal: boolean) => `いま、${allGas(isTotal, 'は')}回る向きに ${gas} で押していますが、摩擦と負荷の ${resistance} に足りません。`,
      against: (gas: string, resistance: string, isTotal: boolean) => `いま、${allGas(isTotal, 'は')}回る向きと逆に ${gas} で押し、摩擦と負荷の ${resistance} とともに、回転を妨げています。`,
      none: (_: string, resistance: string, isTotal: boolean) => `いま、${isTotal ? `${names.all}のガスのトルクは、合わせて` : 'ガスのトルクは'}ほぼ 0 で、摩擦と負荷の ${resistance} が、回転を妨げています。`,
      net: (net: string, isBackward: boolean) => `正味トルクは ${net}${isBackward ? '（負が逆向き）' : ' '}です。`,
    },
    /** 1 区間の、気筒ごとの仕事 */
    works: ({ seat, degrees, own, others, resistance }: WorksWords) => `この ${degrees} で、${names.one(seat.number)}は ${did(own)}、${names.others}は ${did(others)}、摩擦と負荷に ${joined(resistance, '使いました', 'を')}。`,
  };
}
const CYLINDERS = seated({ one: (n) => `${n} 番`, others: 'ほかの気筒', all: '全気筒', shaft: 'クランク', shrunk: '大気圧に押されて' });

/** 噴いてから、火が付くまで */
const waited = (injected: string, delay: DelayWords): string => `${delay.angle === null ? `噴いたのは ${injected} で` : `噴いた ${injected} から ${delay.angle} 先で`}、${delay.time} かかりました。`;

function section({ place, start, end, isBackward, isBurning, isWaiting, ending, stroke }: SectionWords): string {
  const name = `${place}${STROKES[stroke]}行程`;
  const range = `（${start} → ${end}）`;
  if (ending === 'stopped') return `${name}${isBackward ? 'の角度' : ''}で停止${range}`;
  if (ending === 'reversed') return `${name}${isBackward ? 'の角度で、正転に戻る' : 'で逆転'}${range}`;
  if (ending === 'collided') return `${name}${isBackward ? 'の角度' : ''}で衝突${range}`;
  if (isBackward) return `${name}の角度を、${isBurning ? '燃えながら' : isWaiting ? '火を待ちながら' : ''}逆向きに${range}`;
  return `${name}${isBurning ? '・燃焼中' : isWaiting ? '・着火待ち' : ''}${range}`;
}

/** 弁がピストンに当たったこと（9.6） */
function hit({ angle, valves, isBackward, lift, depth, isTop, isRising, slip, why }: HitWords): string {
  const name = valveNames(valves);
  const shifted = `ベルトが ${Math.abs(slip)} コマ${slip > 0 ? '遅れ' : '早く'}、`;
  const reason = { 'still-open': `${name}がまだ閉じていないためです。`, 'open-early': `そのぶん${name}が早く開いているためです。`, open: `ピストンが上死点に近いところで、${name}が開いているためです。` };
  return [
    `${angle} で、${isBackward ? '逆向きに回って、' : ''}${name}がピストンに当たりました。`,
    `弁は ${lift} 下がっていて、ピストンは${depth === null ? `${isTop ? '' : '、ほぼ'}上死点にあります` : `上死点の ${depth} 下${isRising ? 'まで来ています' : 'にあります'}`}。`,
    ...(why === null ? [] : [`${shifted}${reason[why]}`]),
  ].join('');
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
    'hydrogen-idle-1': '水素のアイドル',
    'backfire-1': 'バックファイア',
    'belt-1': 'ベルトのずれ',
    'rotary-1': 'ロータリーのアイドル',
  } satisfies Record<SampleId, string>,
  /** 実験を選ぶ欄の分け方 */
  models: { single: '単気筒', multi: '多気筒', diesel: 'ディーゼル', hydrogen: '水素', rotary: 'ロータリー' } satisfies Record<Model, string>,
  share: {
    copy: 'URL をコピー',
    copyNote: 'いまの状態を、図の見え方ごと開ける URL をコピーします。',
    copied: 'コピーしました',
    manual: '自動でコピーできませんでした。この URL を、選んでコピーしてください。',
    address: 'コピーする URL',
    tooFar: 'この状態は URL にできません。時間、サイクルの数、温度などが、URL で扱える範囲を超えています。',
    /** ここから 3 つは、自分のエンジンのときだけ（11.7） */
    tooLong: 'この状態は URL にできません。エンジンの名前や気筒の ID が長く、URL に書ける 2,000 文字を超えます。「作る」でファイルに書き出すと、エンジンを渡せます。',
    short: '長いので、直前の記録は入れていません。開いた人は、1 つ戻れません。',
    checking: '共有されたエンジンを調べています。',
    problems: {
      unreadable: '共有 URL を読めませんでした。途中で切れているか、書き換わっています。',
      newer: 'この共有 URL は、新しい版の Engine Lens で作られています。ページを読み直すと、開けることがあります。',
      'unknown-sample': 'この共有 URL の実験は、この版の Engine Lens にはありません。',
      'out-of-range': 'この共有 URL は、組み替えの値が範囲の外なので、開けません。',
      unfit: 'この共有 URL は、エンジンの値が検査を通らないので、開けません。',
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
  /** 選んで見る気筒。`n` は 1 から数えた番号。`short` は、ボタンと図に書く短い名前 */
  cylinder: { title: '気筒', name: (n: number) => `${n} 番`, short: (n: number) => String(n), detail: (n: number, detail: string) => `${n} 番、${detail}` },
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
    landmarks: { stopped: '止まった', reversed: '逆転', spark: '点火', knock: 'ノッキング', ignition: '自然着火', backfire: 'バックファイア', collision: '衝突' },
    beforeNotes: {
      stopped: '止まった区間の直前へ戻ります。',
      reversed: '逆転した区間の直前へ戻ります。',
      spark: '点火した区間の直前へ戻ります。',
      knock: 'ノッキングした区間の直前へ戻ります。火花より前の自然着火も探します。',
      ignition: '自然に火が付いた区間の直前へ戻ります。',
      backfire: '吸気中に火が付いた区間の直前へ戻ります。ガスが吸気側へ戻らなかったものも探します。',
      collision: '弁がピストンに当たった区間の直前へ戻ります。',
    },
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
    /** 次の行程まで進めている間と、直近の区間を計算し直している間（11.6） */
    working: '計算しています',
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
    held: CYLINDERS.held,
    account: CYLINDERS.account,
    partial: '行程の全体は、「Reset」で始めから動かすと見られます。途中で操作していれば、同じ動きにはなりません。',
    only: 'これは、直前の区間だけの収支です。',
    first: '動かし始めたところが、この行程の途中でした。',
    ignition: {
      off: '点火は切ってあります。',
      before: '点火の前です。',
      missed: (angle: string) => `この圧縮では、点火していません。いまの点火の角度（${angle}）は、もう通り過ぎています。`,
      /** `lately` は、同じ区間で火が付いたときに足す文 */
      after: (angle: string | null, highest: string, lately = '') => `${angle === null ? '' : `${angle} での`}点火の後です。${lately}圧力は ${highest} まで上がりました。`,
      'injection-off': '噴射は切ってあります。',
      'injection-none': '噴く量が 0% なので、噴射していません。',
      'injection-before': '噴射の前です。',
      'injection-missed': (angle: string) => `この圧縮では、噴射していません。いまの噴射の角度（${angle}）は、もう通り過ぎています。`,
      waiting: (angle: string) => `${angle} での噴射の後で、着火の前です。`,
      unlit: '噴いた軽油に、火は付いていません。',
      lit: (angle: string | null, highest: string, lately = '') => `${angle === null ? '' : `${angle} での`}着火の後です。${lately}圧力は ${highest} まで上がりました。`,
    } satisfies Record<Ignition, string | ((angle: string, highest: string) => string)>,
    worst: (words: StrokeWords, ago: string, among: string, before: string, lost: string | null) =>
      `直近の ${among} つの行程で、いちばん勢いを失ったのは、${ago} つ前の${strokeName(words)}です。${lost === null ? joined(before, 'を、すべて') : `${joined(before, 'のうち')}、${joined(lost, 'を')}`}失いました。`,
    changed: {
      names: { throttle: '絞り', amount: '噴く量', load: '負荷', advance: '進角', spark: '点火', injection: '噴射' } satisfies Record<ControlKey, string>,
      timing: '噴射の時期',
      spark: { on: 'オン', off: 'オフ' },
      one: (name: string, from: string | null, to: string) => `${name}を${from === null ? '' : `${spaced(from)}から`}${spaced(to)}に`,
      all: (changes: readonly string[]) => `${changes.join('、')}変えました。時間は進んでいません。`,
    },
    /** `mayKnock` は、ノッキングを計算する実験。起きれば、それより早く燃え切る */
    spark: (angle: string, duration: string | null, mayKnock: boolean) =>
      duration === null ? `${angle} で点火しましたが、燃える燃料がほとんどありません。` : `${angle} で点火しました。${mayKnock ? 'ノッキングしなければ、' : ''}${duration} かけて燃えます。`,
    /** ノッキングした分が燃え終わったなら、`duration` は null。`isLit` は、火花でなく、着火から数えたとき */
    burnt: (angle: string, duration: string | null, isLit: boolean) => `${angle} で燃え終わりました。${duration === null ? '' : `${isLit ? '火が付いて' : '点火'}から ${duration} です。`}`,
    knock: {
      lit: (angle: string, left: string) => `${angle} で、炎がまだ届いていない ${left} に、自然に火が付きました（ノッキング）。`,
      jumped: (from: string, to: string) => `圧力は ${from} から ${to} に跳ね上がりました。`,
      level: '膨張で下がるほうが速く、圧力は上がりませんでした。',
      rising: (from: string, to: string) => `圧力は ${from} から、この区間の終わりまでに ${to} に上がりました。残りは、まだ燃えています。`,
      burning: '残りは、まだ燃えています。',
    },
    early: (angle: string, isBeforeSpark: boolean) => `${isBeforeSpark ? '点火の前に' : '火花が無いのに'}、${angle} で、混合気の全部に、自然に火が付きました。`,
    /** `lit` は、同じ区間で火が付いたとき */
    injected: (angle: string, mass: string, air: string, lit: (DelayWords & { readonly at: string }) | null) =>
      lit === null
        ? `${angle} で、軽油を ${mass} 噴きました。噴いた瞬間の空気は ${air} でした。まだ燃えていません。`
        : `${angle} で、軽油を ${mass} 噴き、${lit.angle === null ? '' : `${lit.angle} 先の `}${lit.at} で火が付きました。${lit.time} かかりました。噴いた瞬間の空気は ${air} でした。`,
    lit: (angle: string, injected: string, delay: DelayWords, isBackward: boolean) =>
      `${angle} で、${isBackward ? '逆向きに回りながら、' : ''}火が付きました。${waited(injected, delay)}`,
    /** 速さが 0 になったのと同じ区間で、火が付いた。角度は、その前の文に書いてある */
    lately: {
      lit: waited,
      early: (isBeforeSpark: boolean) => `${isBeforeSpark ? '点火の前に' : '火花が無いのに'}、混合気の全部に、自然に火が付きました。`,
    },
    faint: '燃える燃料は、ほとんどありません。',
    /** 水素の、吸気中の着火・バックファイア・直噴（8.6） */
    hydrogen: {
      /** `count` は、1 区間に 2 回以上付いたときの回数。`angle` は、最後の角度 */
      lit: (angle: string, count: string | null) =>
        count === null ? `${angle} で、熱い所に触れた混合気に火が付きました。` : `この区間で ${count} 回、熱い所に触れた混合気に火が付きました。最後は ${angle} です。`,
      /** `closing` は、同じ区間で、この後に閉じた。`back` は、逆向きに回っている */
      valve: { open: '吸気弁は、まだ開いています。', closing: '吸気弁が閉じる前です。', back: '吸気弁は、開いています。' },
      backfire: (from: string, to: string, mass: string) => `圧力は ${from} から ${to} に上がり、${mass} のガスが吸気側へ戻りました（バックファイア）。`,
      jumped: (from: string, to: string) => `圧力は ${from} から ${to} に上がりました。`,
      rising: (to: string) => `圧力は、この区間の終わりまでに ${to} に上がりました。`,
      /** 0.1 mg に届かない。`mass` は「0.1 mg 未満」 */
      faint: (mass: string) => `吸気側へ戻ったガスは、${mass}です。`,
      low: (highest: string) => `圧力は ${highest} までで、大気圧を超えず、ガスは吸気側へ戻りませんでした。`,
      kept: 'ガスは、吸気側へ戻りませんでした。',
      returned: (mass: string) => `この区間で、${mass} のガスが吸気側へ戻りました（バックファイア）。`,
      injected: (angle: string, mass: string, from: string, to: string, air: string) =>
        `${angle} で吸気弁が閉じ、水素を ${mass} 噴きました。圧力は ${from} から ${to} に上がりました。空気は、もう ${air} 入っています。`,
      /** 吸気弁が閉じた。`lit` は、その吸気で火が付いていたとき。`plain` は、量だけを書く */
      closed: {
        port: (angle: string, air: string, share: string) => `${angle} で吸気弁が閉じました。空気は ${air} です。水素が体積の ${share} を占め、そのぶん空気が入れません。`,
        lit: (angle: string, air: string, share: string) => `${angle} で吸気弁が閉じました。吸気の間に火が付いて、空気も使いました。残った空気は ${air} です。水素は、体積の ${share} です。`,
        plain: (angle: string, air: string, share: string) => `${angle} で吸気弁が閉じました。空気は ${air} です。水素は、体積の ${share} です。`,
      },
      empty: (angle: string) => `${angle} で点火しましたが、燃える水素は、ほとんどありません。`,
      spent: '吸気の間に、もう燃えています。',
      assumed: '熱い所の温度は、仮の値です。',
      omitted: '吸気管の中の燃え広がりと、吸気弁が閉じた後の早すぎる着火は、計算していません。',
    },
    /** 弁とピストン（9.6） */
    belt: {
      /** `teeth` は、正なら弁が遅れる */
      slip: (teeth: number) => (teeth === 0 ? 'ベルトは、ずれていません。' : teeth > 0 ? `ベルトが ${teeth} コマ遅れています。` : `ベルトが ${-teeth} コマ早くなっています。`),
      tooth: (angle: string) => `1 コマは、クランクの ${angle} です。`,
      assumed: 'コマの角度、弁の揚程、弁とピストンの形（閉じた弁は天井とそろい、ピストンは平ら）は、仮のものです。',
      /** `hit` は、もう当たったとき */
      omitted: { start: '弁がピストンにぶつかる力と、その後の動きは、計算していません。', hit: 'ぶつかる力と、この後の動きは、計算していません。' },
      hit,
      blocked: (canGoBack: boolean) => `弁がピストンに当たっているので、進めません。操作を変えても同じです。${canGoBack ? '「◀ Step Back」で戻るか、' : ''}「組み替え」でずれを変えて、始めからやり直してください。`,
      narrow: (angle: string, valve: ValveName, clearance: string) => `この区間の ${angle} で、${VALVES[valve]}とピストンのすき間が ${joined(clearance, 'まで狭くなりました')}。`,
      /** `mass` は、差し引きの量 */
      flow: {
        'drawn-back': (mass: string) => `吸気弁がまだ開かず、開いたままの排気弁から、ガスを、差し引きで ${mass} 吸い戻しました。`,
        'pushed-back': (mass: string) => `吸気弁がまだ閉じていないので、ガスが、差し引きで ${mass}、吸気側へ押し戻されました。`,
        'let-out': (mass: string) => `排気弁はもう閉じ、開き始めた吸気弁から、ガスが、差し引きで ${mass}、吸気側へ出ました。`,
      },
      /** `lead` は、ずれの無いときより早い角度 */
      openedEarly: (angle: string, lead: string, pressure: string) => `${angle} で、排気弁が、ずれの無いときより ${lead} 早く、膨張の途中で開きました。圧力は、まだ ${pressure} あります。ピストンを押せるガスが、ここから排気側へ出ていきます。`,
    },
    unlit: {
      exhausted: (progress: string) => `噴いた軽油に、火は付きませんでした。着火の進みは ${progress} までで、燃えずに排気されます。`,
      turned: '逆転して、圧縮の始まる 180° まで戻ったので、火を待つのをやめました。噴いた軽油は、燃えずに残っています。',
    },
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
    torque: CYLINDERS.torque,
    energy: {
      alone: (angle: string, changed: string) => `この ${angle} で、動く部品の全体の勢いは${changed}。`,
      /** 2 気筒以上のとき。`works` の後に、`whole` が続く */
      works: CYLINDERS.works,
      whole: (changed: string) => `動く部品の全体の勢いは${changed}。`,
      gained: (amount: string, after: string) => ` ${joined(amount, '増え', 'だけ')}、${joined(after, 'になりました')}`,
      paid: (amount: string, after: string) => ` ${joined(amount, '減り', 'だけ')}、${joined(after, 'になりました')}`,
      same: (_: string, after: string) => `変わらず、${joined(after, 'のままでした')}`,
    },
    standing: (speed: string, energy: string) => `回転数は ${speed}、勢い（運動エネルギー）は ${joined(energy, 'です')}。`,
    provisional: '2 番から後の気筒は、仮の状態から始めています。落ち着くまで、何十サイクルもかかります。',
    /** ノッキングを、得なことのように見せないための 2 文（GEN-04）。「前と後」の欄にも書く */
    knocking: { real: '本物では、ノッキングが続くと、エンジンを傷めるおそれがあります。', omitted: 'この教材では、圧力の波も、音も、傷みも計算していません。' },
    governor: '本物のディーゼルは、調速機が噴く量を加減して回転を保ちます。この教材には無いので、負荷をかけると回転が下がります。',
    guide: '「Step ▶」を押すと、クランクが 15° 進みます。',
    latest: {
      spark: (place: string, angle: string) => `直近の点火は、${place} ${angle} です。`,
      injection: (place: string, angle: string) => `直近の噴射は、${place} ${angle} です。`,
      ignition: (place: string, angle: string) => `直近の着火は、${place} ${angle} です。`,
      early: (place: string, angle: string) => `直近の自然着火は、${place} ${angle} です。`,
      knock: (place: string, angle: string) => `直近のノッキングは、${place} ${angle} です。`,
      unlit: (place: string, angle: string) => `${place} ${angle} で噴いた軽油には、火が付きませんでした。`,
      reversed: (place: string, angle: string) => `直近の逆転は、${place} ${angle} です。`,
      stopped: (place: string, angle: string) => `直近に止まったのは、${place} ${angle} です。`,
      'intake-ignition': (place: string, angle: string) => `直近の吸気中の着火は、${place} ${angle} です。`,
      'hydrogen-injection': (place: string, angle: string) => `直近の水素の噴射は、${place} ${angle} です。`,
      collision: (place: string, angle: string) => `直近の衝突は、${place} ${angle} です。`,
    } satisfies Record<Milestone, (place: string, angle: string) => string>,
    firstStroke: '動かし始めてから、1 つ目の行程です。',
    less: (amount: string) => `${amount} ${LESS}`,
    events: (list: readonly string[]) => `できごと: ${list.join('、')}`,
    event: (angle: string, name: string) => `${angle} ${name}`,
    /** ほかの気筒の点火。角度は、気筒によって違うので書かない */
    otherSpark: (n: number) => `${n} 番が点火`,
    /** ロータリーで、次に点火する部屋（10.6）。`after` は点火の話題に、`beside` は、ほかの部屋の点火に続ける。操作で変わるので、言い切らない */
    nextSpark: {
      after: (room: string) => `3 つの部屋は、出力軸の 360° ずつずれています。このまま回り、点火の設定を変えなければ、この点火から出力軸が 360° 回ると、次は ${room}で点火します。`,
      beside: (spark: string, room: string) => `${spark}（このまま回ると、次は 360° 後に ${room}）`,
    },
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
      'hydrogen-injection': '水素の噴射',
      ignition: '自然着火',
      knock: 'ノッキング',
      'intake-ignition': '吸気中の着火',
      reversed: '逆転',
      stopped: '停止',
      collision: '衝突',
    } satisfies Record<Remaining['kind'], string>,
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
    /** 実際に火が付いた角度と、水素を噴いた角度と、弁がピストンに当たった角度の印。`early` は、火花より前の自然着火。`intake` は、吸気中の着火 */
    ignitions: { ignition: '着火', early: '自然着火', knock: 'ノッキング', intake: '吸気中の着火', injection: '水素の噴射', collision: '衝突' } satisfies Record<IgnitionMark['kind'], string>,
    /** 上の名前が、印のあいだに入らないとき（8.5） */
    shortIgnitions: { intake: '着火', injection: '噴射' },
    /** 噴いた軽油が、火を待っていた間。`unlit` は、付かずに終わった */
    waits: { lit: '着火の遅れ', waiting: '着火待ち', unlit: '着火せず' } satisfies Record<Wait['result'], string>,
    /** 読み上げの名前に足す。`isPast` は、前の 720° の印 */
    mark: (name: string, angle: string, isPast: boolean) => `${isPast ? '前の 720° の ' : ''}${angle} で${name}`,
    describe: (name: string, news: readonly string[]) => [name, ...news].join('、'),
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
    /** 図の大きさのこと。1 気筒の実験は、どれも同じ太さなので、書かない */
    enlarged: (isMulti: boolean): string | null => (isMulti ? '小さい気筒を、1 気筒のときと同じ大きさに拡大しています。' : null),
    /** 自然着火を計算する実験のときに足す */
    marks: '霧・炎・ノッキングの印も模式で、どこから火が付くかは計算していません。',
    /** 水素の実験のときに足す */
    hydrogenMarks: '排気弁の赤い点が、熱い所。ノズル・炎・噴射・逆流の印も模式です。',
    /** 吸気中に付いた火のために、吸気側へ戻ったガス（8.5）。1 行に入らなければ、名前と量に分ける */
    backfire: 'バックファイア',
    hydrogen: '水素',
    amount: (name: string, mass: string) => `${name} ${mass}`,
    /** 弁とピストン（9.5）。図の下の説明は、`note` の代わりに書く */
    belt: {
      note: '長さと動きは、弁とすき間も含めて計算のとおり。閉じた弁が天井とそろい、ピストンが平らなのは、仮の形。厚み、はずみ車とおもりの大きさは模式です。ごく狭いすき間は太く描くので、長さは数字で読みます。',
      /** 読み上げの名前に足す */
      gap: (valve: ValveName, clearance: string) => `${VALVES[valve]}のすき間 ${clearance}`,
      hit: (valves: readonly ValveName[]) => `${valveNames(valves)}がピストンに衝突`,
    },
  },
  /** ロータリーの断面図（10.5）。揺れの力と、逆転・停止の言葉は、`cutaway` と同じ */
  rotary: {
    /** 読み上げの名前。`rooms` は、A 室から順 */
    describe: (rooms: readonly string[]) => `断面図: ${rooms.join('')}`,
    room: (name: string, stroke: string, isBurning: boolean) => `${name}は${stroke}${isBurning ? '、燃焼中' : ''}。`,
    /** 行程の名前が入らない図で使う */
    shortStrokes: STROKES,
    intake: '吸気口',
    exhaust: '排気口',
    note: 'ハウジングとローターの形と動き、排気口の場所と幅は、計算のとおり。吸気口は横の壁にあり、点線の縁は、ローターの後ろに隠れています。吸気口の開き方は仮の式なので、見えている広さとは合いません。壁の厚み、歯の数、プラグの形は模式です。はずみ車とおもりは描いていません。',
  },
  /** 弁とピストン（9.5）。どの欄でも、同じ言葉で書く */
  valves: {
    title: '弁とピストン',
    names: valveNames,
    lifts: { intake: '吸気弁の揚程', exhaust: '排気弁の揚程' } satisfies Record<ValveName, string>,
    clearance: 'すき間',
    /** 当たっていないのに、書ける桁では 0 になるすき間 */
    under: (amount: string) => `${amount} ${LESS}`,
    collision: '衝突',
    /** 当たっているときの、すき間 */
    collided: '（衝突）',
  },
  /** 画面で変えられる値（5.11） */
  settings: {
    names: {
      layout: '気筒の並び',
      inertia: 'はずみ車の慣性',
      ratio: '圧縮比',
      octane: 'オクタン価',
      wall: '壁の温度',
      supply: '燃料の入れ方',
      spot: '熱い所の温度',
      slip: 'ベルトのずれ',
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
    /** ロータリーの、同じ場所の値と、ピストンとロータリーを並べるときの名前（10.4） */
    rotorMass: 'ローターの質量',
    eitherMass: '往復する部品かローターの質量',
    layouts: { '1': '1 気筒', '2-360': '直列 2 気筒（360°）', '2-180': '直列 2 気筒（180°）', '4': '直列 4 気筒', '6': '直列 6 気筒', rotary: 'ロータリー' } satisfies Record<LayoutId, string>,
    from: { running: '回転中から', kick: 'キックから' } satisfies Record<Settings['from'], string>,
    supplies: { port: '吸気管への噴射', direct: '直噴' } satisfies Record<NonNullable<Settings['supply']>, string>,
    /** ベルトのずれ。`teeth` は、正なら弁が遅れる */
    slip: (teeth: number) => (teeth === 0 ? 'ずれなし' : `${Math.abs(teeth)} コマ${teeth > 0 ? '遅れ' : '早い'}`),
    /** 選ぶ欄に出す、くわしい書き方 */
    fromChoices: { running: '回転中から（吸気の上死点）', kick: 'キックから（圧縮の初め）' } satisfies Record<Settings['from'], string>,
    /** 上の `running` の代わり。ベルトのずれの実験は、始める所が違う（9.3） */
    fromExhaust: '回転中から（排気の初め）',
    /** 同じく、ロータリー。0° は、上死点ではなく、吸気の始まり（10.6） */
    fromIntake: '回転中から（吸気の始まり）',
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
    /** ロータリーの組（10.5）。1 室の大きさを、ピストンと比べられるように書く（DEF-17） */
    rotary: {
      title: 'ロータリー',
      swept: '部屋 1 つの容積の増減',
      sweptNote: 'いちばん大きいときと、いちばん小さいときの差。1 cc は 1 cm³',
      drawn: '出力軸の 2 回転に吸う量',
      drawnNote: '1 回転に、部屋 1 つぶんを吸うとして、容積から求めた値です。実際に吸うガスの量は、絞りや回転数で変わります。4 ストロークのピストンのエンジンでは、同じ数え方の 2 回転ぶんが、排気量と同じになります。',
      displacement: 'ふつうの書き方の排気量',
      displacementNote: '部屋 1 つの容積の増減 × ローターの数（1 つ）',
    },
    /** 2 気筒以上のときの名前。合計のトルクと、選んだ気筒の値 */
    totalGasTorque: 'ガスのトルク（合計）',
    of: {
      gasTorque: (n: number) => `${n} 番のガスのトルク`,
      volume: (n: number) => `${n} 番の容積`,
      gasMass: (n: number) => `${n} 番のガスの質量`,
      fuelMass: (n: number) => `${n} 番の燃料の質量`,
    },
    /** 自然着火の組（7.5） */
    ignition: {
      title: '自然着火',
      progress: '着火の進み',
      progressNote: '100% になると、自然に火が付きます。',
      delay: 'いまの着火の遅れ',
      delayNote: 'いまの圧力と温度が続くとして、着火の進みが 0% から 100% になるまでの時間',
      /** 遅れが長すぎて、数で書く意味が無いとき */
      long: '1 s 以上',
      endGas: '燃えていない混合気',
      endGasNote: '炎がまだ届いていない混合気の温度。炎が広がっている間だけ出ます。',
      knock: 'ノッキングの強さ',
      knockNote: '直近の 720° で、いちばん新しいノッキングのときに、燃えずに残っていた割合',
      injected: '噴いた軽油',
      injectedNote: '直近の 720° で、いちばん新しい噴射の、実際の量',
      /** いまは、その値が無い */
      nothing: '—',
    },
    /** 水素の組（8.5） */
    hydrogen: {
      title: '水素',
      share: '水素の割合',
      shareNote: '作動室のガスの体積のうち、水素が占める割合',
      charge: '吸気弁が閉じたときの空気',
      chargeNote: '直近の 720° で、いちばん新しく吸気弁が閉じたときに、作動室に入っていた空気',
      injected: (mass: string) => `水素 ${mass}`,
      lit: '吸気中に火が付いた',
      progress: '熱い所での着火の進み',
      progressNote: '100% になると、火が付きます。吸気弁が開いている間だけ進みます。',
      returned: '火が付いて戻ったガス',
      returnedNote: '直近の 720° で、吸気中に付いた火のために、吸気側へ戻ったガスの合計',
    },
    /** 弁とピストンの組（9.5）。揚程とすき間の名前は、`valves` にある */
    valves: {
      clearanceNote: 'すき間の狭いほうの弁と、ピストンの間',
      narrowest: 'この区間でいちばん狭いすき間',
      narrowestNote: '見せ終えた、いちばん新しい区間の中で、すき間がいちばん狭くなったところ',
    },
    /** その実験で、計算していないこと（SHR-05、9.5）。どれも計算している実験は無い */
    omitted: {
      gasoline: 'この実験では、ノッキングと、弁とピストンのすき間を、計算していません。',
      ignition: 'この実験では、弁とピストンのすき間を計算していません。',
      hydrogen: 'この実験では、水素のノッキング、吸気弁が閉じた後の早すぎる着火、弁とピストンのすき間を、計算していません。',
      belt: 'この実験では、ノッキングを計算していません。',
      rotary: 'この実験では、頂点と横のシールからの漏れ、横に長い部屋で炎の届くのが遅れること、2 本目のプラグ、ガスの流れで熱の伝わりやすさが変わること、ローターのくぼみ、ノッキングを、計算していません。',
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
      /** 行程と角度を読んだ気筒か部屋（いつも 1 つ目）。前と後で形が違うことがあるので、両方の名前を持つ */
      seats: { piston: '1 番', rotary: 'A 室' },
      /** `seat` は、1 気筒なら null */
      at: (cycle: string, seat: string | null, words: StrokeWords, angle: string, isReversed: boolean, ignition: string | null) =>
        `${cycle}${seat === null ? 'の' : `、${seat}の`}${strokeName(words)}の ${angle} で${isReversed ? '逆転' : '停止'}${ignition === null ? '' : `（${ignition}）`}`,
      /** 弁がピストンに当たるのと同時に、速さが 0 になった。その後は計算していないので、逆転とも停止とも書かない（9.5） */
      collided: (cycle: string, words: StrokeWords, angle: string) => `${cycle}の${strokeName(words)}の ${angle} で、弁が当たるのと同時に 0 になった`,
      ignition: {
        off: '点火は切ってある',
        before: '点火の前',
        missed: '点火の角度を過ぎていて、点火せず',
        after: '点火の後',
        'injection-off': '噴射は切ってある',
        'injection-none': '噴く量が 0%',
        'injection-before': '噴射の前',
        'injection-missed': '噴射の角度を過ぎていて、噴射せず',
        waiting: '噴射の後で、着火の前',
        unlit: '火は付かず',
        lit: '着火の後',
      } satisfies Record<Ignition, string>,
    },
    /** 直近の 720° の、いちばん新しいノッキング（7.5） */
    knock: { name: 'ノッキング', knock: (angle: string, left: string) => `${angle} で起きた（残り ${left}）`, early: (angle: string) => `${angle} で自然着火`, none: '起きていない' },
    /** 直近の 720° の、いちばん新しい着火の遅れ */
    delay: {
      name: '着火の遅れ',
      lit: (injected: string, angle: string, delay: DelayWords) => `${injected} → ${angle}（${delay.angle === null ? '' : `${delay.angle}・`}${delay.time}）`,
      exhausted: (progress: string) => `付いていない（進み ${progress}）`,
      turned: '付く前に逆転した',
      waiting: (injected: string) => `着火待ち（${injected} で噴射）`,
      none: '噴射していない',
    },
    /** 直近の 720° の、いちばん新しく吸気弁が閉じたとき（8.5）。\u200b は、折り返してよいところ */
    charge: {
      name: '閉じたときの\u200b空気',
      /** `rate` は、1 秒あたりの質量。求められないか、火が付いていれば null */
      closed: (mass: string, rate: string | null, isLit: boolean) => `1 回に ${mass}${isLit ? '（吸気中に火が付いた）' : rate === null ? '' : `（1 秒に ${rate}）`}`,
      open: '閉じていない',
    },
    /** 直近の 720° の、バックファイア */
    backfire: {
      name: 'バックファイア',
      /** `count` は、火の付いた回数。付いたのが、この範囲より前なら null */
      returned: (count: string | null, highest: string, mass: string) => `${count === null ? 'それより前に火が付いた' : `${count} 回火が付いた`}。最高圧力 ${highest}、戻ったガス ${mass}`,
      lit: (count: string, least: string | null) => `${count} 回火が付いた。${least === null ? 'ガスは戻っていない' : `${least} 以上戻った区間は無い`}`,
      none: '起きていない',
    },
    /** 弁とピストン（9.5）。行の名前は、`valves` にある */
    valves: {
      hit: (cycle: string, { stroke, isBackward }: StrokeWords, angle: string, valves: readonly ValveName[]) =>
        `${cycle}の${STROKES[stroke]}行程の ${angle} で、${isBackward ? '逆向きに回って、' : ''}${valveNames(valves)}が当たった`,
      apart: (clearance: string, valves: readonly ValveName[]) => `当たっていない。直近の 720° で、いちばん狭くて ${clearance}（${valveNames(valves)}）`,
    },
    speed: '平均の回転数',
    /** 並びを替えたときの、直近の 1 サイクルに燃えた熱の行き先（UI-22、10.5）。\u200b は、折り返してよいところ */
    heat: {
      work: '燃えた熱のうち、\u200b仕事になった割合',
      wall: '燃えた熱のうち、\u200b壁へ逃げた割合',
      little: '燃えた熱が、ほとんどありません',
      note: '仕事は、ガスがピストンかローターにした仕事で、摩擦や負荷に渡る前のもの。摩擦で消えるぶんも含みます。2 つを足しても 100% になりません。残りは、吸気と排気によるエネルギーの出入りと、中に残るエネルギーの増減です。',
    },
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
