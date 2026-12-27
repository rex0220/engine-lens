// 2b の 3 つの実験の案（設計書 7.4）。値は、標準のアイドルと違うものだけを書く。
import { readFileSync } from 'node:fs';
import { engineOf, settle } from './model.mjs';
const json = JSON.parse(readFileSync(new URL('../../src/samples/idle-1.json', import.meta.url), 'utf8'));
export const make = (options) => engineOf(json, options);
/** ガソリンの着火の遅れに掛ける数（仮の値） */
export const SCALE = 5;
export const KNOCK = { engine: { octane: 90, ratio: 13, inertia: 0.2, scale: SCALE }, start: { rpm: 1700, throttle: 1, load: 16, advance: 14 } };
/** 軽油の壁の温度（K）。147 ℃ と 27 ℃ */
export const [HOT, COLD] = [420.15, 300.15];
export const DIESEL_IDLE = { engine: { diesel: true, ratio: 18, inertia: 0.2, drag: 0.03, wall: HOT }, start: { rpm: 1000, amount: 0.3, load: 0, advance: 10 } };
export const COLD_START = { engine: { diesel: true, ratio: 10, inertia: 0.2, drag: 0.03, wall: COLD }, start: { from: 'kick', rpm: 700, amount: 0.3, load: 0, advance: 10 } };
export const rpmOf = (state) => (state.omega * 30) / Math.PI;
/** 摩擦・発熱・着火の遅れの増減（TST-07）。`part` があれば、27 通りを 3 つに分けた 1 つ */
export const cases = (part) => [0.9, 1, 1.1].flatMap((friction, i) => (part === undefined || i === part ? [0.9, 1, 1.1].flatMap((heat) => [0.9, 1, 1.1].map((delay) => ({ friction, heat, delay }))) : []));
export const runWith = ({ engine, start }, { friction = 1, heat = 1, delay = 1 } = {}, cycles) => settle(make({ ...engine, friction, heat, scale: (engine.scale ?? 1) * delay }), start, cycles);
export const eventOf = (result, kind) => result.events.find((event) => event.kind === kind);
