// 見え方（docs/architecture.md 5.6・5.12・6.5、SHR-03）。どれも左の端が、初めの見え方。共有 URL にも、この文字で書く。

/** 図。断面図・波形・並び・PV 線図。小さい図は、この順に、入るだけ並べる */
export const FIGURES = ['section', 'wave', 'row', 'pv'] as const;
export type Figure = (typeof FIGURES)[number];
/** 波形の縦軸。正味トルク・圧力・温度・回転数 */
export const WAVES = ['torque', 'pressure', 'temperature', 'speed'] as const;
export type Wave = (typeof WAVES)[number];
/** 値の欄。値・組み替え・前と後・振動 */
export const TABS = ['values', 'rebuild', 'compare', 'vibration'] as const;
export type Tab = (typeof TABS)[number];

export interface Look {
  /** 大きく見る図。ほかは、小さい図になる */
  readonly figure: Figure;
  readonly wave: Wave;
  readonly tab: Tab;
  /** 選んで見る気筒（UI-11）。0 から数える */
  readonly cylinder: number;
}
export const FIRST_LOOK: Look = Object.freeze({ figure: FIGURES[0], wave: WAVES[0], tab: TABS[0], cylinder: 0 });

/** 選べる図。並びの図は、2 気筒以上のときだけ（UI-12） */
export const figuresFor = (cylinders: number): readonly Figure[] => FIGURES.filter((figure) => figure !== 'row' || cylinders > 1);
/** 気筒の数に合わせた見え方（2aB-02）。無い気筒を選んでいたら 1 番に、1 気筒で「並び」を見ていたら断面図に戻す。ほかは変えない */
export const lookFor = (look: Look, cylinders: number): Look => ({
  ...look,
  figure: figuresFor(cylinders).includes(look.figure) ? look.figure : FIRST_LOOK.figure,
  cylinder: look.cylinder < cylinders ? look.cylinder : FIRST_LOOK.cylinder,
});
