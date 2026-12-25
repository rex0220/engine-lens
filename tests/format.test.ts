import { describe, expect, it } from 'vitest';
import { degrees, fixed, load, mass, percent, pressure, signed, speed, temperature, tick, time, torque, UNITS, volume } from '../src/text/format';

describe('数の書き方（GEN-04、UI-05）', () => {
  it('桁をそろえ、3 桁ごとに区切り、「-0」と書かない', () => {
    expect([fixed(1234.56, 1), fixed(-0.04, 1), fixed(-0.05, 1), fixed(-1000, 0), fixed(-0, 0)]).toEqual(['1,234.6', '0.0', '-0.1', '-1,000', '0']);
    expect([signed(3.14, 1), signed(-3.14, 1), signed(0.04, 1), signed(-0.04, 1), signed(0, 1)]).toEqual(['+3.1', '-3.1', '0.0', '0.0', '0.0']);
  });

  it('SI 単位から、画面の単位に直す', () => {
    expect([degrees(375), degrees(327.8142), degrees(0), degrees(-5)]).toEqual(['375°', '327.8°', '0°', '-5°']);
    expect([speed(954.6), speed(-842.2)]).toEqual(['955 rpm', '-842 rpm']);
    expect([pressure(101_325), pressure(9_316_000)]).toEqual(['0.10 MPa', '9.32 MPa']);
    expect([temperature(273.15), temperature(2998.4), temperature(253.15)]).toEqual(['0 ℃', '2,725 ℃', '-20 ℃']);
    expect([torque(47.046), torque(-377.94), torque(0)]).toEqual(['+47.0 N·m', '-377.9 N·m', '0.0 N·m']);
    expect([load(0), load(2.5), load(12)]).toEqual(['0 N·m', '2.5 N·m', '12 N·m']);
    expect([percent(0.124, 1), percent(1.449, 0)]).toEqual(['12.4%', '145%']);
    expect([volume(3.3192e-5), mass(3.131e-4), mass(4.6e-6), time(1.3088938)]).toEqual(['33.2 cm³', '313.1 mg', '4.6 mg', '1.309 s']);
  });

  it('図の軸の値も、同じ換算を使う', () => {
    expect(UNITS.pressure.convert(1_296_218)).toBeCloseTo(1.296218, 12);
    expect(UNITS.temperature.convert(273.15)).toBe(0);
    expect(UNITS.volume.convert(2.5e-4)).toBeCloseTo(250, 12);
    expect([UNITS.torque.convert(-3), UNITS.speed.convert(955)]).toEqual([-3, 955]);
  });

  it('目盛りの桁は、間隔に合わせる', () => {
    expect([tick(1000, 200), tick(-20, 20), tick(1, 0.5), tick(0, 0.5), tick(0.15, 0.05), tick(0.3, 0.1), tick(5, 1), tick(100, 100)]).toEqual(['1,000', '-20', '1.0', '0.0', '0.15', '0.3', '5', '100']);
  });
});
