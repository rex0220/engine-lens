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
  /** 燃料を選ぶ欄での名前 */
  fuels: FUELS,
  /** 値が無い */
  nothing: '無し',
  /** ベルトのずれの単位 */
  teeth: 'コマ',
  /** 欄の横に書く、入れられる範囲（11.3） */
  ranges: {
    between: (min: string, max: string) => `${min}〜${max}`,
    whole: (min: string, max: string) => `${min}〜${max} の整数`,
    least: (min: string) => `${min} 以上`,
    letters: (max: number) => `1〜${max} 文字`,
    fixed: ja.rebuild.singleOnly,
    /** もとになる値が誤っているとき */
    relative: {
      stroke: (min: string, max: string) => `行程の ${min}〜${max} 倍`,
      eccentricity: (min: string, max: string) => `偏心量の ${min}〜${max} 倍`,
      piston: (min: string, max: string) => `ピストンの面積の ${min}〜${max}%`,
      face: (min: string, max: string) => `1 室の壁の、弦 × 幅の ${min}〜${max}%`,
      opening: (min: string, max: string) => `開く角度の ${min}〜${max}° 後`,
    },
    uneven: { bore: '先に内径をそろえてください', stroke: '先に行程をそろえてください' },
  },
  /** 画面の切り替え。`names` は、読み上げの名前 */
  modes: { title: '画面', run: '動かす', build: '作る', names: { run: '動かす', build: '作る' } },
  /** 実験の欄での、自分のエンジンの組 */
  own: '自分のエンジン',
  /** 共有 URL から開いたもの */
  shared: '共有されたエンジン',
  /** 自分のエンジンのときの、組み替えの欄。`copy` は、いまの作りかけと違うとき */
  ownRebuild: { note: '自分のエンジンの値は、「作る」で変えます。', open: '「作る」を開く', copy: '写して「作る」で変える' },
  /** 自分のエンジンのときの、「写した元と違う値」（11.6） */
  ownChanges: {
    restore: '「作る」で戻す',
    /** 燃料が違い、写した元に無い操作。写した元の、対になる操作を並べる */
    instead: (name: string, value: string) => `（写した元は、${name} ${value}）`,
  },
  /** 自分のエンジンのときの、「前と後」（11.6） */
  ownCompare: {
    none: (name: string) => `写した元「${name}」は、まだ動かしていません。動かしてから、もう一度「このエンジンを動かす」を押すと、並べて比べられます。`,
    /** `one` は 1 気筒、`all` は合計。どちらかがロータリーなら、`either` と `turns` */
    displacements: { one: '1 気筒の排気量', all: '合計の排気量', either: '1 室か 1 気筒の排気量', turns: '出力軸 2 回転ぶんの排気量' },
    /** 2 気筒以上の、1 気筒ぶんの質量と面積 */
    each: (name: string) => `1 気筒の${name}`,
    /** 片方のエンジンだけが計算する結果 */
    omitted: '計算していない',
  },
  /** 組み替えた実験の名前 */
  rebuilt: (name: string) => `${name}（組み替えたもの）`,
  /** ピストンとロータリーで、同じ名前の別のもの */
  ofShape: (name: string, isRotary: boolean) => `${name}（${isRotary ? 'ロータリー' : 'ピストン'}）`,
  /** 操作の段（11.5） */
  bench: {
    run: 'このエンジンを動かす',
    undo: '元に戻す',
    redo: 'やり直す',
    source: '写すもの',
    running: (name: string) => `いま動かしているもの（${name}）`,
    copy: '写す',
    save: 'ファイルに書き出す',
    load: 'ファイルから読む',
    note: '「このエンジンを動かす」を押すまで、動いているエンジンは変わりません。',
  },
  /** 実験を写したときの、エンジンの名前 */
  copyOf: (name: string) => `${name}の写し`,
  figure: {
    title: '図',
    none: '検査を通ると、ここに図が出ます。',
    stale: '図は、検査を通った最後の形です。',
    /** 図の下の説明 */
    captions: {
      piston: '寸法と時期は、値のとおりです。気筒の太さをいつも同じにして描き、部品の厚みと弁の動きは模式です。',
      belt: '寸法、時期、弁の揚程は、値のとおりです。気筒の太さをいつも同じにして描き、部品の厚みは模式です。',
      rotary: '形と時期は、値のとおりです。頂点までの長さをいつも同じにして描き、壁の厚みと歯車の歯は模式です。',
    },
    hotSpot: '排気弁の赤い点が、熱い所です。',
    single: (one: string, least: string) => `排気量 ${one}・燃焼室 ${least}`,
    multi: (one: string, all: string, least: string, order: string) => `1 気筒 ${one}・合計 ${all}・燃焼室 ${least}・点火の順 ${order}`,
    rotary: (one: string, two: string, least: string) => `1 室 ${one}・出力軸 2 回転ぶん ${two}・いちばん小さいとき ${least}`,
  },
  contents: { title: '中身', parts: '部品', json: 'JSON', choose: '部品を選ぶ' },
  entry: {
    choose: '選んでください',
    uneven: '気筒で違う',
    origin: (value: string) => `写した元 ${value}`,
    /** いくつかの値を並べる */
    list: (values: readonly string[]) => values.join('、'),
    restore: '戻す',
    /** 「戻す」の読み上げの名前 */
    restoreOf: (name: string, value: string) => `戻す: ${name}を ${value} に`,
    /** 並びを替えるときの、大きさの選び方（AD-62） */
    sizing: { title: '次に並びを替えるとき', each: '1 気筒の大きさをそのまま', whole: '合計の排気量をそろえる' },
    calculates: { octane: 'ノッキングを計算する', belt: '弁とピストンのすき間を計算する' },
    /** 見せるだけのもの */
    formats: (format: string, version: string) => `形式 ${format}、版 ${version}（変えられません）`,
    broken: 'JSON を直すと、欄で変えられます。',
    openJson: 'JSON を開く',
  },
  json: { label: '定義の JSON', note: '欄で変えたことは JSON に、JSON で変えたことは欄に、すぐに出ます。' },
  check: {
    title: '検査',
    working: '調べています',
    unfinished: '書きかけの文字があります',
    ok: '動かせます',
    /** 動かせないわけの数 */
    counts: (errors: number, unsupported: number) => [...(errors === 0 ? [] : [`エラー ${errors} 件`]), ...(unsupported === 0 ? [] : [`未対応 ${unsupported} 件`])].join('、'),
    list: '検査の結果',
    clean: 'エラーも、未対応のところもありません。',
    /** 検査を通ったときの、注意（BLD-05、11.6）。計算していないことの一覧は、「動かす」の値の欄と同じ文 */
    notes: {
      title: '注意',
      unchecked: 'この値での結末は、確かめていません。部品の強さと、回転数の限界も、計算していません。',
      optional: 'ノッキングを計算するにはオクタン価を、弁とピストンのすき間を計算するにはベルトを足します。両方を一緒には足せません。',
      latePort: (angle: string) => `図の吸気口は、開く角度より ${angle} 遅れて見え始めます。計算では、書いた角度で開きます。`,
      gear: '図の歯車が、ローターからはみ出します。本物では作れない形ですが、計算はできます。',
    },
    kinds: { error: 'エラー', unsupported: '未対応' } satisfies Record<Diagnostic['kind'], string>,
    more: (count: number) => `ほか ${count} 件`,
    at: (line: number, column: number) => `JSON の ${line} 行 ${column} 桁`,
    /** 行と桁の無いとき */
    whole: 'JSON',
    large: (size: string, limit: string) => `大きすぎます（${size}）。${limit} までにしてください。`,
    empty: '何も書かれていません。',
    end: '途中で終わっています。閉じる括弧か、引用符が足りません。',
    syntax: 'ここが、JSON の書き方と違います。',
    deep: (most: number) => `入れ子が深すぎます。${most} 段までにしてください。`,
    duplicate: (name: string) => `「${name}」という項目が 2 つあります。`,
  },
  notices: {
    undone: (what: string) => `元に戻しました: ${what}`,
    redone: (what: string) => `やり直しました: ${what}`,
    /** 1 回の変更の名前 */
    deeds: { json: 'JSON の書き換え', paste: '貼り付け', copy: '写す', file: 'ファイルの読み込み', adopt: 'ほかのタブのものの読み込み', restore: (name: string) => `${name}を戻す` },
    /** 前の作りかけが無いとき */
    first: (name: string) => `「${name}」を写しました。`,
    copied: (name: string) => `「${name}」を写しました。「元に戻す」で、前のものに戻せます。`,
    loaded: (name: string) => `「${name}」を読みました。「元に戻す」で、前のものに戻せます。`,
    same: (name: string) => `「${name}」は、いまの作りかけと同じです。`,
    passed: (name: string) => `「${name}」を読む間に、作りかけが変わったので、入れませんでした。入れるなら、もう一度選んでください。`,
    large: (size: string, limit: string) => `大きすぎるので、読みませんでした（${size}）。上限は ${limit} です。`,
    notText: '文字のファイルではないので、読みませんでした。',
    unreadable: 'ファイルを読めませんでした。',
    /** 書きかけの文字を捨てた。`value` は、戻した値で、もともと無ければ空 */
    dropped: (name: string, value: string) => `「${name}」の書きかけを捨て${value === '' ? 'ました' : `、${value} に戻しました`}。`,
    restored: (name: string, value: string) => `「${name}」を、写した元の ${value} に戻しました。`,
    removed: (name: string) => `「${name}」を、写した元と同じく、無しに戻しました。`,
    /** 並びや燃料を替えて、一緒に変わったもの */
    changed: (names: readonly string[]) => `${names.join('、')}を変えました。元に戻せます。`,
    running: (name: string) => `「${name}」を動かせます。初めの状態で止まっています。`,
  },
  /** ブラウザーの保存（11.4） */
  stored: {
    failed: 'ブラウザーに保存できませんでした。残したいときは、ファイルに書き出してください。',
    unreadable: '前に保存した作りかけを読めません。上書きするまで、消さずに残し、新しいものは保存しません。',
    elsewhere: 'ほかのタブで、作りかけが変わりました。どちらかを選ぶまで、保存しません。',
    overwrite: 'いまのもので上書きする',
    keep: 'こちらを残す',
    adopt: 'あちらを読む',
    kept: 'こちらの作りかけを残し、保存しました。',
    adopted: 'ほかのタブの作りかけを読みました。「元に戻す」で、前のものに戻せます。',
  },
};
