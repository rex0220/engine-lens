// エンジンの定義 JSON の形（設計書 3.2）。長さは mm、面積は mm²、角度は度、回転数は rpm。

export interface CrankshaftDefinition {
  /** はずみ車とクランクの慣性（kg·m²） */
  readonly inertia: number;
  /** 一定の摩擦（N·m） */
  readonly friction: number;
  /** 速さに比例する摩擦（N·m per rad/s） */
  readonly frictionPerSpeed: number;
}

/** 往復する部品の揺れを消すおもり。「往復する部品の質量 × クランクの半径」を 1 とする割合（AD-21）。 */
export interface BalancerDefinition {
  /** クランクの、ピンの反対側に付ける釣り合いおもり */
  readonly counterweight: number;
  /** クランクと逆の向きに、同じ速さで回るバランサー軸のおもり */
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

/** 運転中に変えられる値（STP-07）。 */
export interface Controls {
  /** 絞りの開き。0〜1 */
  readonly throttle: number;
  /** 負荷のトルク（N·m） */
  readonly load: number;
  /** 進角（度）。負は、上死点より後 */
  readonly advance: number;
  /** 点火するか */
  readonly spark: boolean;
}

export interface StartDefinition extends Controls {
  /** `running` は吸気の上死点で燃え残りのガスから、`kick` は圧縮の始まる下死点で混合気から始める（DEF-06） */
  readonly from: 'running' | 'kick';
  readonly rpm: number;
}

export interface EngineDefinition {
  readonly name: string;
  readonly crankshaft: CrankshaftDefinition;
  readonly balancer: BalancerDefinition;
  /** 先頭が 1 番 */
  readonly cylinders: readonly CylinderDefinition[];
  readonly intake: IntakeDefinition;
  readonly exhaust: ValveDefinition;
  readonly fuel: FuelName;
  readonly start: StartDefinition;
}

/** 検査で見つかったこと。`error` は書き誤り、`unsupported` は、正しいがまだ動かせないもの（DEF-08）。 */
export interface Diagnostic {
  readonly kind: 'error' | 'unsupported';
  /** JSON の経路。全体のことなら空 */
  readonly where: string;
  readonly message: string;
}
