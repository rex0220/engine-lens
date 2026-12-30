import type { Diagnostic, FuelName } from '../engine';
import type { PartKey, Place } from '../share/fields';
import { ja } from './ja';

// 「作る」の文（docs/architecture.md 11.3・11.4）。部品と欄の名前と、検査の知らせ。知らせの文は、書く数のほかは v1.5.0 と同じ。

const { names, rotorMass, timing } = ja.settings;
const FUELS: Readonly<Record<FuelName, string>> = { gasoline: 'ガソリン', diesel: '軽油', hydrogen: '水素' };
/** 選べる値を、JSON に書く形で並べる */
const choices = (values: readonly (string | boolean)[]): string => {
  const written = values.map((value) => JSON.stringify(value));
  return written.length > 2 ? `${written.join('・')} のどれか` : `${written.join(' か ')} `;
};
/** 割合を % にする */
const percent = (share: number): number => share * 100;
/** 使えない文字は、そのままでは見えないので、番号で書く */
const letterCode = (letter: number): string => `U+${letter.toString(16).toUpperCase().padStart(4, '0')}`;

function unsupported(problem: Extract<Diagnostic, { readonly code: 'unsupported' }>): string {
  switch (problem.reason) {
    case 'rotary-fuel':
      return `ロータリーには、まだ${FUELS[problem.fuel]}を使えません。`;
    case 'rotary-octane':
      return 'ロータリーでは、まだノッキングを計算できません。';
    case 'rotary-belt':
      return 'ロータリーには弁が無いので、ベルトのずれは計算できません。';
    case 'rotary-kick':
      return 'ロータリーは、まだキックでは始められません。';
    case 'rotary-shaft':
      return 'ロータリーには、まだバランサー軸を付けられません。';
    case 'multi-fuel':
      return `気筒が 2 つ以上のエンジンには、まだ${FUELS[problem.fuel]}を使えません。`;
    case 'multi-octane':
      return '気筒が 2 つ以上のエンジンでは、まだノッキングを計算できません。';
    case 'multi-belt':
      return '気筒が 2 つ以上のエンジンでは、まだベルトのずれを計算できません。';
    case 'multi-kick':
      return '気筒が 2 つ以上のエンジンは、まだキックでは始められません。';
    case 'multi-shaft':
      return '気筒が 2 つ以上のエンジンには、まだバランサー軸を付けられません。';
    case 'layout':
      return 'この気筒の数と遅れの並びは、まだ動かせません。';
    case 'unequal':
      return '寸法や質量の違う気筒を並べたエンジンは、まだ動かせません。';
    case 'octane-belt':
      return 'ノッキングとベルトのずれは、まだ一緒に計算できません。';
    case 'rotary-start':
      return 'この値の組み合わせでは、B 室と C 室の、初めの状態を計算できません。';
    case 'piston-start':
      return 'この値の組み合わせでは、2 番から後の気筒の、初めの状態を計算できません。';
  }
}

/** 決まった範囲。`min` と `max` の、どちらかはある */
function range({ min, max, excluded, isWhole }: Extract<Diagnostic, { readonly code: 'range' }>): string {
  const noun = isWhole ? 'の整数' : '';
  if (max === null) return excluded === 'min' ? `${min} より大きい数` : `${min} 以上${noun}`;
  const most = `${max} ${excluded === 'max' ? '未満' : '以下'}${noun}`;
  if (min === null) return most;
  return `${min} ${excluded === 'min' ? 'より大きく' : '以上'} ${most}`;
}

/** 知らせの文（DEF-03）。場所の名前は付けない */
function problem(diagnostic: Diagnostic): string {
  switch (diagnostic.code) {
    case 'not-object':
      return '定義は、JSON のオブジェクトにしてください。';
    case 'format':
      return `形式は "${diagnostic.format}" にしてください。`;
    case 'version':
      return `読める版は ${diagnostic.version} だけです。`;
    case 'missing':
      return '項目がありません。';
    case 'unknown':
      return '知らない項目です。';
    case 'other-fuel':
      return `${diagnostic.fuels.map((fuel) => FUELS[fuel]).join('と')}の定義だけに書ける項目です。`;
    case 'type':
      return `${{ object: 'オブジェクト', array: '配列', number: '数' }[diagnostic.type]}にしてください。`;
    case 'choice':
      return `${choices(diagnostic.choices)}にしてください。`;
    case 'text':
      return `1〜${diagnostic.max} 文字の文字列にしてください。`;
    case 'letters':
      return `使えない文字（${letterCode(diagnostic.letter)}）が入っています。制御文字、文字の向きを変える文字、壊れた文字は使えません。`;
    case 'range':
      return `${range(diagnostic)}にしてください。`;
    case 'count':
      return `気筒は 1〜${diagnostic.max} 個にしてください。`;
    case 'same-id':
      return `"${diagnostic.id}" という気筒が 2 つあります。`;
    case 'first-delay':
      return '1 番の気筒の遅れは 0 にしてください。';
    case 'times':
      return `${diagnostic.base === 'stroke' ? '行程' : '偏心量'}（${diagnostic.value} mm）の ${diagnostic.min}〜${diagnostic.max} 倍にしてください。`;
    case 'piston-share':
      return `cylinders[${diagnostic.cylinder}] のピストンの面積（${diagnostic.piston.toFixed(1)} mm²）の ${percent(diagnostic.min)}〜${percent(diagnostic.max)}% にしてください。`;
    case 'exhaust-close':
      return `排気口が開く角度（${diagnostic.open}°）の ${diagnostic.min}〜${diagnostic.max}° 後（${diagnostic.least} 以上 ${diagnostic.most} 以下）にしてください。`;
    case 'flank':
      return diagnostic.fault === 'touching'
        ? `この形では ${diagnostic.limit} までにしてください。それより高いと、ローターの横腹がハウジングに当たります。`
        : `この形では ${diagnostic.limit} からにしてください。それより低いと、ローターの横腹がへこみます。`;
    case 'port-area':
      if (diagnostic.fault === 'mouth') return `この時期の口は ${diagnostic.limit} mm² までです。それ以下にしてください。`;
      return diagnostic.fault === 'least'
        ? `${diagnostic.limit} mm² 以上（1 室の壁の、弦 × 幅の ${percent(diagnostic.share)}% 以上）にしてください。`
        : `${diagnostic.limit} mm² 以下（1 室の壁の、弦 × 幅の ${percent(diagnostic.share)}% 以下）にしてください。`;
    case 'both-shapes':
      return 'cylinders と一緒には書けません。ピストンなら cylinders、ロータリーなら rotor だけを書いてください。';
    case 'unsupported':
      return unsupported(diagnostic);
    case 'rebuild-ratio':
      return `ロータリーの圧縮比は、${diagnostic.min} 以上 ${diagnostic.max} 以下にしてください。`;
    case 'rebuild-mass':
      return `往復する部品の質量の合計は、${diagnostic.min} 以上 ${diagnostic.max} 以下にしてください。`;
  }
}

const VALVE = { open: '開く角度', close: '閉じる角度', area: '通り道の面積' };

export const buildJa = {
  problem,
  /** 部品の名前。ロータリーでは、クランクと弁の代わりに、出力軸と口がある */
  parts: { whole: '全体', cylinder: '気筒', rotor: 'ローター', crank: 'クランク', intake: '吸気弁', exhaust: '排気弁', extra: '追加の計算', start: '始め方と操作' } satisfies Record<PartKey, string>,
  rotaryParts: { crank: '出力軸', intake: '吸気口', exhaust: '排気口' } satisfies Partial<Record<PartKey, string>>,
  /** 欄の名前。「動かす」の画面と同じものは、同じ名前にする */
  fields: {
    name: '名前',
    layout: names.layout,
    fuel: '燃料',
    'cylinders.bore': '内径',
    'cylinders.stroke': '行程',
    'cylinders.rod': 'コンロッドの長さ',
    'cylinders.compressionRatio': names.ratio,
    'cylinders.reciprocatingMass': names.mass,
    'cylinders.id': '気筒の ID',
    'rotor.eccentricity': '偏心量',
    'rotor.radius': '頂点までの長さ',
    'rotor.width': '幅',
    'rotor.compressionRatio': names.ratio,
    'rotor.mass': rotorMass,
    'crankshaft.inertia': names.inertia,
    'crankshaft.friction': '一定の摩擦',
    'crankshaft.frictionPerSpeed': '速さに比例する摩擦',
    'balancer.counterweight': names.weight,
    'balancer.shaft': names.shaft,
    'intake.open': VALVE.open,
    'intake.close': VALVE.close,
    'intake.area': VALVE.area,
    'intake.throttleArea': '絞りの全開の面積',
    'exhaust.open': VALVE.open,
    'exhaust.close': VALVE.close,
    'exhaust.area': VALVE.area,
    octane: names.octane,
    'belt.slip': names.slip,
    'belt.lift': '弁の揚程',
    wallTemperature: names.wall,
    supply: names.supply,
    hotSpot: names.spot,
    'start.from': names.from,
    'start.rpm': names.rpm,
    'start.throttle': names.throttle,
    'start.amount': names.amount,
    'start.load': names.load,
    'start.advance': names.advance,
    'start.spark': names.spark,
    'start.injection': names.injection,
  } satisfies Record<Place, string>,
  /** 軽油の `start.advance` */
  timing,
  /** 2 気筒以上の、気筒ごとの ID。`n` は 1 から数えた番号 */
  idOf: (n: number) => `${n} 番の ID`,
  /** 欄に無い場所。JSON の項目の名前を添える */
  places: { all: '定義の全体', format: '形式（format）', version: '版（version）' },
  /** 時期の図（11.5） */
  timingChart: {
    strokes: '行程',
    intake: '吸気',
    exhaust: '排気',
    between: (open: string, close: string) => `${open}〜${close}`,
    spark: (angle: string) => `点火 ${angle}`,
    injection: (angle: string) => `噴射 ${angle}`,
    /** 読み上げの名前。`fired` は、点火か噴射。切ってあれば null */
    describe: (intake: string, exhaust: string, fired: string | null) => `時期の図: ${[`吸気 ${intake}`, `排気 ${exhaust}`, ...(fired === null ? [] : [fired])].join('、')}`,
  },
  /** 部品の名前と、欄の名前をつなぐ */
  inside: (part: string, field: string) => `${part} › ${field}`,
};
