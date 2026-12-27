import { describe, expect, it } from 'vitest';
import { barePressure, degrees, energy, finePressure, fixed, force, grams, load, mass, milliseconds, percent, pressure, signed, signedForce, speed, strength, temperature, tick, time, torque, UNITS, volume } from '../src/text/format';

describe('数の書き方（GEN-04、UI-05）', () => {
  it('桁をそろえ、3 桁ごとに区切り、「-0」と書かない', () => {
    expect([fixed(1234.56, 1), fixed(-0.04, 1), fixed(-0.05, 1), fixed(-1000, 0), fixed(-0, 0)]).toEqual(['1,234.6', '0.0', '-0.1', '-1,000', '0']);
    expect([signed(3.14, 1), signed(-3.14, 1), signed(0.04, 1), signed(-0.04, 1), signed(0, 1)]).toEqual(['+3.1', '-3.1', '0.0', '0.0', '0.0']);
  });

  it('SI 単位から、画面の単位に直す', () => {
    expect([degrees(375), degrees(327.8142), degrees(0), degrees(-5)]).toEqual(['375°', '327.8°', '0°', '-5°']);
    expect([speed(954.6), speed(-842.2)]).toEqual(['955 rpm', '-842 rpm']);
    expect([pressure(101_325), pressure(9_316_000)]).toEqual(['0.10 MPa', '9.32 MPa']);
    // 吸気の間の、大気圧の近くの上がり下がり（8.6）
    expect([finePressure(101_325), finePressure(81_960), finePressure(1_416_000)]).toEqual(['0.101 MPa', '0.082 MPa', '1.416 MPa']);
    expect([grams(0.0026897), grams(0.000_004), grams(0.0123456)]).toEqual(['2.69 g', '0.00 g', '12.35 g']);
    expect([temperature(273.15), temperature(2998.4), temperature(253.15)]).toEqual(['0 ℃', '2,725 ℃', '-20 ℃']);
    expect([torque(47.046), torque(-377.94), torque(0)]).toEqual(['+47.0 N·m', '-377.9 N·m', '0.0 N·m']);
    expect([load(0), load(2.5), load(12)]).toEqual(['0 N·m', '2.5 N·m', '12 N·m']);
    expect([percent(0.124, 1), percent(1.449, 0)]).toEqual(['12.4%', '145%']);
    expect([volume(3.3192e-5), mass(3.131e-4), mass(4.6e-6), time(1.3088938)]).toEqual(['33.2 cm³', '313.1 mg', '4.6 mg', '1.309 s']);
  });

  it('解説に書く、単位の無い圧力、向きの無いトルク、エネルギー、短い時間', () => {
    expect([barePressure(101_325), strength(12.345), milliseconds(0.0065)]).toEqual(['0.10', '12.3 N·m', '6.5 ms']);
    expect([energy(0.014), energy(2.994), energy(3), energy(1234.5)]).toEqual(['0.01 J', '2.99 J', '3.0 J', '1,234.5 J']);
  });

  it('力は、向きの無い大きさと、向きのあるもの。大きければ kN で書く（UI-09）', () => {
    expect([force(0), force(0.4), force(81.4), force(1234), force(9999.4), force(9999.5), force(712_480)]).toEqual(['0 N', '0 N', '81 N', '1,234 N', '9,999 N', '10.0 kN', '712.5 kN']);
    expect([signedForce(81.4), signedForce(-81.4), signedForce(0.4), signedForce(-0.4), signedForce(0), signedForce(-12_345)]).toEqual(['+81 N', '-81 N', '0 N', '0 N', '0 N', '-12.3 kN']);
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
