// 2 つの実験の案（設計書 8.4）と、増減（TST-07）。
import { readFileSync } from 'node:fs';
import { engineOf, run } from './model.mjs';
const json = JSON.parse(readFileSync(new URL('../../src/samples/idle-1.json', import.meta.url), 'utf8'));
export const make = (options) => engineOf(json, options);
export const KELVIN = 273.15;
export const IDLE = { engine: { supply: 'port', spot: 400 + KELVIN }, start: { rpm: 1000, throttle: 0.124, load: 0, advance: 5 } };
export const BACKFIRE = { engine: { supply: 'port', spot: 600 + KELVIN, inertia: 0.2 }, start: { rpm: 1500, throttle: 1, load: 12, advance: 5 } };
export const cases = (part) => [0.9, 1, 1.1].flatMap((friction, i) => (part === undefined || i === part ? [0.9, 1, 1.1].flatMap((heat) => [0.9, 1, 1.1].map((scale) => ({ friction, heat, scale }))) : []));
export const runWith = ({ engine, start }, changes, cycles, starts = {}) => run(make({ ...engine, ...changes }), { ...start, ...starts }, cycles);
export const firesOf = ({ events }) => events.filter(({ kind }) => kind === 'backfire');
