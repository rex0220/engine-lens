// エンジンの定義 JSON の形（設計書 3.2）。長さは mm、面積は mm²、角度は度、回転数は rpm。

export interface CrankshaftDefinition {
  /** はずみ車とクランクの慣性（kg·m²） */
  readonly inertia: number;
  /** 一定の摩擦（N·m） */
  readonly friction: number;
  /** 速さに比例する摩擦（N·m per rad/s） */
  readonly frictionPerSpeed: number;
}

/** 台の揺れを消すおもり。「往復する部品の質量 × クランクの半径」を 1 とする割合（AD-21）。ロータリーでは「ローターの質量 × 偏心量」（AD-58）。 */
export interface BalancerDefinition {
  /** クランクの、ピンの反対側に付ける釣り合いおもり。ロータリーでは、出力軸の、偏心の反対側 */
  readonly counterweight: number;
  /** クランクと逆の向きに、同じ速さで回るバランサー軸のおもり。ロータリーでは 0 */
  readonly shaft: number;
}

export interface CylinderDefinition {
  readonly id: string;
  readonly bore: number;
  readonly stroke: number;
  readonly rod: number;
  readonly compressionRatio: number;
  /** 往復する部品の質量（kg） */
  readonly reciprocatingMass: number;
  /** 1 番の気筒からの、サイクルの遅れ（度） */
  readonly delay: number;
}

/** ロータリーのローターと、それを囲むハウジングの形（DEF-16）。 */
export interface RotorDefinition {
  /** 偏心量。出力軸の中心から、ローターの中心まで */
  readonly eccentricity: number;
  /** ローターの中心から、頂点まで */
  readonly radius: number;
  readonly width: number;
  readonly compressionRatio: number;
  /** 質量（kg） */
  readonly mass: number;
}

/** 弁。ロータリーではポートで、角度は、その部屋の出力軸の角度（1 サイクルは 1,080°） */
export interface ValveDefinition {
  /** 開く角度・閉じる角度（度）。720° をまたぐときは、開く側を負にするか、閉じる側を 720 より大きくする */
  readonly open: number;
  readonly close: number;
  /** いちばん広いときの、有効な通り道の面積（mm²） */
  readonly area: number;
}

export interface IntakeDefinition extends ValveDefinition {
  /** 絞りを全開にしたときの、有効な面積（mm²） */
  readonly throttleArea: number;
}

export type FuelName = 'gasoline' | 'diesel' | 'hydrogen';

/** どの燃料でも、運転中に変えられる値。 */
interface CommonControls {
  /** 負荷のトルク（N·m） */
  readonly load: number;
  /** 進角（度）。軽油では、噴射を上死点の何度前にするか。負は、上死点より後 */
  readonly advance: number;
}
/** ガソリンのエンジンの、運転中に変えられる値（STP-07）。 */
export interface GasolineControls extends CommonControls {
  /** 絞りの開き。0〜1 */
  readonly throttle: number;
  /** 点火するか */
  readonly spark: boolean;
}
/** ディーゼルの、運転中に変えられる値（STP-12）。 */
export interface DieselControls extends CommonControls {
  /** 噴く量。0〜1。1 は、空気が燃え切る量の 1.4 倍あるところ（設計書 7.3） */
  readonly amount: number;
  /** 噴射するか */
  readonly injection: boolean;
}
/** 運転中に変えられる値。燃料ごとに型を分ける（AD-35） */
export type Controls = GasolineControls | DieselControls;

interface StartPoint {
  /**
   * `running` は吸気の上死点で燃え残りのガスから、`kick` は圧縮の始まる下死点で、吸い込んだばかりのガスから始める（DEF-06）。
   * `belt` のある定義の `running` は、排気の始まる下死点から（DEF-15、AD-50）
   */
  readonly from: 'running' | 'kick';
  readonly rpm: number;
}
export type StartDefinition = StartPoint & Controls;

interface CommonDefinition {
  readonly name: string;
  readonly crankshaft: CrankshaftDefinition;
  readonly balancer: BalancerDefinition;
  readonly exhaust: ValveDefinition;
}
interface CylindersDefinition extends CommonDefinition {
  /** 先頭が 1 番 */
  readonly cylinders: readonly CylinderDefinition[];
}
/** タイミングベルトのずれと、弁の揚程（DEF-15）。 */
export interface BeltDefinition {
  /** ずれ（コマ）。整数で、1 コマはクランクの 15°。正は、弁が遅れる向き */
  readonly slip: number;
  /** 弁の揚程の、いちばん大きい値（mm）。吸気弁と排気弁で同じ */
  readonly lift: number;
}
export interface GasolineDefinition extends CylindersDefinition {
  readonly fuel: 'gasoline';
  /** オクタン価。書かなければ、ノッキングを計算しない（DEF-12、SHR-05） */
  readonly octane?: number;
  /** 書かなければ、弁とピストンのすき間も、衝突も計算しない（SHR-05）。弁の時期は、ずれの無いときのものを書く */
  readonly belt?: BeltDefinition;
  readonly intake: IntakeDefinition;
  readonly start: StartPoint & GasolineControls;
}
/** 軽油の定義。絞りは無い（DEF-13） */
export interface DieselDefinition extends CylindersDefinition {
  readonly fuel: 'diesel';
  /** 壁の温度（℃） */
  readonly wallTemperature: number;
  readonly intake: ValveDefinition;
  readonly start: StartPoint & DieselControls;
}
/** 水素の入れ方。`port` は吸気管への噴射、`direct` は、吸気弁が閉じた瞬間の直噴（AD-39） */
export type SupplyName = 'port' | 'direct';
/** 水素の定義。操作は、ガソリンと同じ（DEF-14） */
export interface HydrogenDefinition extends CylindersDefinition {
  readonly fuel: 'hydrogen';
  readonly supply: SupplyName;
  /** 熱い所（排気弁や点火プラグ）の温度（℃）。火が付くかどうかだけに使い、ガスへ伝わる熱は計算しない */
  readonly hotSpot: number;
  readonly intake: IntakeDefinition;
  readonly start: StartPoint & GasolineControls;
}
/** ピストンのエンジンの定義。 */
export type PistonDefinition = GasolineDefinition | DieselDefinition | HydrogenDefinition;
/** ロータリーの定義（AD-53）。`cylinders` の代わりに `rotor` を書く。燃料はガソリンだけで、ノッキングとベルトのずれは計算しない */
export interface RotaryDefinition extends CommonDefinition {
  readonly fuel: 'gasoline';
  readonly rotor: RotorDefinition;
  readonly intake: IntakeDefinition;
  readonly start: StartPoint & GasolineControls;
}
/** 動かせる定義。 */
export type EngineDefinition = PistonDefinition | RotaryDefinition;

/** 検査で見つかったこと。`error` は書き誤り、`unsupported` は、正しいがまだ動かせないもの（DEF-08）。 */
export interface Diagnostic {
  readonly kind: 'error' | 'unsupported';
  /** JSON の経路。全体のことなら空 */
  readonly where: string;
  readonly message: string;
}
