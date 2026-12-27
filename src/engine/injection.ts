import { AMBIENT, airOf, type FuelProperties, type Gas, type GasProperties, propertiesOf } from './gas';

// 燃料を作動室に噴く量（docs/architecture.md 7.3・8.3）。

/** これより少ない噴射は、しない。上限の量に対する割合。上限まで噴いた後の、丸めの残りを噴かないため */
const LEAST_INJECTION = 1e-9;

/** 噴く軽油の質量（kg）。前の燃え残りがあれば、合わせて 100% になるところまで（PHY-13） */
export function dieselInjection({ limit }: FuelProperties, amount: number, mass: number, fuel: number): number {
  const full = mass * limit;
  const injected = Math.min(amount * full, full - fuel);
  return injected >= LEAST_INJECTION * full ? injected : 0;
}

/** 直噴で噴く水素の質量（kg）と、一緒に押し込まれるエネルギー（エンタルピー。J）。 */
export interface DirectInjection {
  readonly injected: number;
  readonly enthalpy: number;
}
/** 直噴で噴く水素（AD-39）。いまある空気を、残りの水素と合わせて、ちょうど燃やし切る量。噴くものが無ければ null */
export function directInjection(properties: GasProperties, fuel: FuelProperties, gas: Gas): DirectInjection | null {
  const full = airOf(gas) / (fuel.composition?.air ?? Infinity);
  const injected = full - gas.fuel;
  if (injected <= 0 || injected < LEAST_INJECTION * full) return null;
  const { heatAtVolume, constant } = propertiesOf(properties, fuel, { mass: 1, fuel: 1 }); // 噴くのは水素だけ
  return { injected, enthalpy: injected * (heatAtVolume + constant) * AMBIENT.temperature };
}
