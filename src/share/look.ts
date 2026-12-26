// 見え方（docs/architecture.md 5.6・5.12、SHR-03）。どれも左の端が、初めの見え方。共有 URL にも、この文字で書く。

/** 図。断面図・波形・PV 線図 */
export const FIGURES = ['section', 'wave', 'pv'] as const;
export type Figure = (typeof FIGURES)[number];
/** 波形の縦軸。正味トルク・圧力・温度・回転数 */
export const WAVES = ['torque', 'pressure', 'temperature', 'speed'] as const;
export type Wave = (typeof WAVES)[number];
/** 値の欄。値・組み替え・前と後・振動 */
export const TABS = ['values', 'rebuild', 'compare', 'vibration'] as const;
export type Tab = (typeof TABS)[number];

export interface Look {
  /** 大きく見る図。ほかの 2 つは、小さい図になる */
  readonly figure: Figure;
  readonly wave: Wave;
  readonly tab: Tab;
}
export const FIRST_LOOK: Look = Object.freeze({ figure: FIGURES[0], wave: WAVES[0], tab: TABS[0] });
