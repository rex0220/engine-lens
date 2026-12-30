import type { Body } from './cutaway';

// ピストンのエンジンの断面図の、大きさと文字の場所（docs/architecture.md 5.7・9.5・11.5、AD-63）。長さと高さは mm。
//
// 縦に長い形ほど図を縮めるので、画面の上で同じ大きさの文字は、図に比べて大きくなる。
// 図の左の列には、弁とピストンの拡大図の枠、その数値、バランサー軸とその名前、台を揺らす力を、上から順に積む。いつもの場所に入れば、動かさない。
// 公開した実験と同じ形の気筒では、入らなくても動かさない（SHR-05）。
// クランクが回っても場所と大きさが変わらないように、その瞬間の値は使わない。
// 文字を大きくした狭い窓の、とても低い図では、文字だけで図の高さを使い切る。積み直しても読めないので、どの文字も、いつもの場所のままにする。

/** 描く範囲の幅の下限。狭いところでは、縦のほうを余らせる */
const LEAST_WIDTH = 280;
/** 文字の大きさ（ピクセル）の下限と上限、図の 1 mm が 1 ピクセルのときの大きさ */
const LETTERS = { least: 12, most: 16, usual: 11 } as const;
/** 幅の見積もり（chart.tsx の `widthOf()`）の、文字の大きさ（ピクセル） */
const FONT = 12;
/** 図の高さ（ピクセル）が、これより低ければ、積み直さない */
const LOWEST = 120;
/** 管の名前を書く、文字の大きさの上限（mm）。これより大きいと、図の上で切れ、ガスの名前にも重なる */
const LARGEST_PORT_NAME = 48;

/** 燃焼室の横に書く、ガスの名前の左の端 */
export const NAME = 68;
/** 回る向きの矢印の、クランクの中心からの半径。台を揺らす力の名前も、この高さから書く */
export const TURN = 66;
/** 弁とピストンの拡大図の枠の、右の端、いちばん広い幅、高さの範囲、天井からの隔たり、天井の厚み。右の端は、いつもシリンダーの左の壁の外 */
export const FRAME = { right: -56, widest: 92, highest: 62, lowest: 44, drop: 6, roof: 6 } as const;
/** 行の高さの、文字の大きさに対する割合 */
export const LINE = 1.25;
/** 低い図で行を詰めるときの、いちばん狭い行の高さの、文字の大きさに対する割合。これより狭いと、字が重なる */
const TIGHTEST = 0.9;
/** バランサー軸の中心の、横の場所 */
export const SHAFT = -92;

/** 図の中身のうち、場所を決めるもの。動いている間は変わらない。幅は、文字の大きさが 12 ピクセルのときのもの。小さい図では、拡大図と揺らす力を出さない */
interface Contents {
  /** ガスの名前と、その下に書くことの、いちばん長いものの幅 */
  readonly longest: number;
  /** バランサー軸の名前の幅 */
  readonly shaftName: number;
  /** 弁とピストンの拡大図の数値を、名前も入れて 1 行に書いたときの幅。1 サイクルのうちで、いちばん長くなるもの。拡大図を出さなければ null */
  readonly closeup: readonly number[] | null;
  /** 台を揺らす力を書くか */
  readonly hasShake: boolean;
}
export interface CutawayPlan {
  /** 描く範囲。上の端は、形の `top` */
  readonly width: number;
  readonly height: number;
  /** 図の 1 mm が、画面の何ピクセルか */
  readonly scale: number;
  /** 文字の大きさ（mm） */
  readonly font: number;
  /** ガスの名前を書ける幅（ピクセル） */
  readonly room: number;
  /** 拡大図の数値を書ける幅（ピクセル）。1 行に入らなければ、名前と値を分ける */
  readonly closeupRoom: number;
  /** ガスの名前と、その下に書くことの高さ。`line` は、ガスの名前なら 0 */
  readonly gasLineAt: (line: number) => number;
  readonly hasPortNames: boolean;
  /** バランサー軸の中心の高さと、その名前の右の端 */
  readonly shaft: number;
  readonly shaftName: { readonly x: number; readonly y: number };
  /** 台を揺らす力の、名前の高さ。大きさは、その次の行に書く */
  readonly shakeName: number;
  /** 逆転や停止を書く高さ */
  readonly turning: number;
}

export function cutawayPlan({ head, top, bottom: usual, shaftWeight, isUsual }: Body, size: { readonly width: number; readonly height: number }, { longest, shaftName, closeup, hasShake }: Contents): CutawayPlan {
  /** どの文字も、いつもの場所のままにするか */
  const isFixed = isUsual || size.height < LOWEST;
  /** 図の下の端を決めたときの、大きさ */
  const measure = (bottom: number) => {
    const height = bottom - top;
    const width = Math.max(LEAST_WIDTH, (height * size.width) / size.height);
    const scale = Math.min(size.width / width, size.height / height);
    const room = (width / 2 - NAME) * scale;
    // どの行程の名前も入る大きさにする。行程が替わっても、大きさは変わらない
    return { width, height, scale, room, closeupRoom: (width / 2 + FRAME.right - 2) * scale, font: Math.max(Math.min(LETTERS.usual * scale, LETTERS.most, (room * FONT) / longest), LETTERS.least) / scale };
  };
  /** 左の列。`least` は、いちばん下の文字が入る、図の下の端 */
  const columnFor = ({ width, scale, font, closeupRoom }: ReturnType<typeof measure>, bottom: number) => {
    const fits = (letters: number, space: number): boolean => (letters * font * scale) / FONT <= space;
    const frame = head + FRAME.drop;
    const gap = font * 0.3;
    /** 数値の行の、いちばん多い数 */
    const rows = (closeup ?? []).reduce((sum, letters) => sum + (fits(letters, closeupRoom) ? 1 : 2), 0);
    /** いつもの高さでは、数値の行の字が重なるか。字の高さは、文字の大きさより少し低い */
    const isTight = !isFixed && closeup !== null && shaftWeight > 0 && -shaftWeight - gap - (frame + FRAME.lowest) < rows * font * TIGHTEST;
    const shaft = isTight ? frame + FRAME.lowest + rows * LINE * font + gap + shaftWeight : 0;
    // 拡大図があれば、軸の名前は、数値と重ならないように、軸の左か、入らなければ下に書く（9.5）
    const isBeside = fits(shaftName, (width / 2 + SHAFT - shaftWeight - 6) * scale);
    const under = Math.max(SHAFT + 20, isFixed ? -Infinity : (shaftName * font) / FONT - width / 2);
    const name = closeup === null ? { x: under, y: -36 } : isBeside ? { x: SHAFT - shaftWeight - 4, y: shaft + font * 0.35 } : { x: under, y: shaft + shaftWeight + font * 1.15 };
    /** 揺らす力より上の、いちばん下の端 */
    const last = shaftWeight > 0 ? Math.max(shaft + shaftWeight, name.y) : closeup !== null ? frame + FRAME.highest + rows * LINE * font : -Infinity;
    const shakeName = Math.max(Math.min(TURN + font / 2, bottom - font * 1.5), isFixed ? -Infinity : last + font * 1.1);
    return { shaft, shaftName: name, shakeName, least: Math.max(closeup === null ? -Infinity : last + font * 0.35 + 4, hasShake ? shakeName + font * 1.5 : -Infinity) };
  };

  // 図の下の端を広げると、図が縮み、文字が図に比べて大きくなって、また広げることになる。収まるまで繰り返す
  let measured = measure(usual);
  let column = columnFor(measured, usual);
  for (let i = 0, bottom = usual; i < 40 && !isFixed && column.least > bottom + 1e-6; i += 1) {
    bottom = column.least;
    measured = measure(bottom);
    column = columnFor(measured, bottom);
  }
  const { font } = measured;
  // 文字がとても大きくなる図では、上と下で切れないところまで寄せる
  const [highest, lowest] = isFixed ? [-Infinity, Infinity] : [top + font * 0.85, top + measured.height - font * 0.35];
  return {
    ...measured,
    gasLineAt: (line) => Math.max(head + 24 + font * (0.35 + LINE * line), highest + font * LINE * line),
    hasPortNames: isFixed || font <= LARGEST_PORT_NAME,
    shaft: column.shaft,
    shaftName: column.shaftName,
    shakeName: column.shakeName,
    turning: Math.min(TURN + font / 2, lowest),
  };
}
