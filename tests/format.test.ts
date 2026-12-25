import { describe, expect, it } from 'vitest';
import { degrees, fixed, load, percent, pressure, signed, speed, temperature, torque } from '../src/text/format';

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
  });
});
