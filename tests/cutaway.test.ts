import { describe, expect, it } from 'vitest';
import { type Engine, initialState, inspect, type State } from '../src/engine';
import { SAMPLES } from '../src/samples';
import { sampleEngine } from '../src/share/experiment';
import { bodyOf, LIFT, LOWEST_RATIO, poseOf, polar } from '../src/ui/model/cutaway';
import { changed, engineOf, type Json, PISTONS, problems, withState } from './helpers';

const idle = sampleEngine('idle-1');
const at = (engine: Engine, angle: number): State => withState(initialState(engine), { angle });
const withCylinder = (changes: Json): Engine => engineOf(changed('idle-1', (json) => Object.assign(json.cylinders[0], changes)));
const withInertia = (inertia: number): Engine => engineOf(changed('idle-1', (json) => (json.crankshaft.inertia = inertia)));
const withBalancer = (counterweight: number, shaft: number): Engine => engineOf(changed('idle-1', (json) => (json.balancer = { counterweight, shaft })));
const ANGLES = Array.from({ length: 144 }, (_, i) => i * 5 + 0.3);

describe('断面図の形（UI-03、5.7）', () => {
  it('クランクのピン・ピストン・コンロッドの位置が、寸法と角度から別に求めた値と合う', () => {
    for (const angle of ANGLES) {
      const { pin, wrist, crown } = poseOf(idle, at(idle, angle));
      const theta = (angle * Math.PI) / 180;
      expect(pin[0]).toBeCloseTo(32.5 * Math.sin(theta), 9);
      expect(pin[1]).toBeCloseTo(-32.5 * Math.cos(theta), 9);
      // コンロッドの両端は、いつも 120 mm 離れている
      expect(Math.hypot(pin[0], pin[1] - wrist)).toBeCloseTo(120, 9);
      expect(wrist).toBeLessThan(pin[1]);
      expect(wrist - crown).toBeCloseTo(28, 9);
    }
    // 90° では、ピンが真横に来る
    expect(poseOf(idle, at(idle, 90)).wrist).toBeCloseTo(-Math.sqrt(120 ** 2 - 32.5 ** 2), 9);
  });

  it.each([4, 10, 25])('圧縮比 %d: 図のガスの高さ × ピストンの面積が、計算の容積になる', (compressionRatio) => {
    const engine = withCylinder({ compressionRatio });
    const { head } = bodyOf(engine);
    for (const angle of ANGLES) {
      const state = at(engine, angle);
      const drawn = ((poseOf(engine, state).crown - head) * Math.PI * 35 ** 2) / 1e9;
      expect(drawn).toBeCloseTo(inspect(engine, state).volume, 12);
    }
  });

  it('弁は、開く角度と閉じる角度の間だけ動き、まん中でいちばん下がる', () => {
    const lifts = (angle: number) => {
      const { intake, exhaust } = poseOf(idle, at(idle, angle));
      return [intake, exhaust];
    };
    expect(lifts(105)).toEqual([LIFT, 0]); // 吸気 -10° → 220°
    expect(lifts(615)).toEqual([0, LIFT]); // 排気 500° → 730°
    for (const angle of [230, 300, 360, 499]) expect(lifts(angle)).toEqual([0, 0]);
    // 上死点のまわりでは、両方が少し開いている
    for (const lift of lifts(0)) expect(lift > 0 && lift < 0.5).toBe(true);
  });

  it('はずみ車の半径は、慣性の 4 乗根に比例し、標準の 0.4〜1.4 倍で止まる', () => {
    const radius = (inertia: number) => bodyOf(withInertia(inertia)).flywheel;
    const standard = radius(0.05);
    expect(radius(0.05 * 1.2 ** 4) / standard).toBeCloseTo(1.2, 9);
    expect(radius(0.05 * 0.7 ** 4) / standard).toBeCloseTo(0.7, 9);
    expect([radius(10) / standard, radius(0.001) / standard]).toEqual([1.4, expect.closeTo(0.4, 9)]);
  });

  it('おもりの面積は割合に比例し、0 なら無い', () => {
    const [half, full, none] = [[0.5, 0.25], [1, 1], [0, 0]].map(([weight, shaft]) => bodyOf(withBalancer(weight!, shaft!)));
    expect((full!.counterweight / half!.counterweight) ** 2).toBeCloseTo(2, 9);
    expect((full!.shaftWeight / half!.shaftWeight) ** 2).toBeCloseTo(4, 9);
    expect([none!.counterweight, none!.shaftWeight]).toEqual([0, 0]);
  });

  it('描く範囲は組み替えても変わらず、圧縮比とはずみ車がどの大きさでも、部品がはみ出さない', () => {
    const { top, bottom } = bodyOf(idle);
    for (const compressionRatio of [LOWEST_RATIO, 10, 25]) {
      for (const inertia of [0.001, 0.05, 10]) {
        const engine = engineOf(changed('idle-1', (json) => {
          json.cylinders[0].compressionRatio = compressionRatio;
          json.crankshaft.inertia = inertia;
        }));
        const body = bodyOf(engine);
        expect([body.top, body.bottom]).toEqual([top, bottom]);
        // 弁の軸の上の端は、天井から 52 mm 上
        expect(body.head - 52).toBeGreaterThan(top);
        expect(body.flywheel).toBeLessThan(bottom);
        for (const angle of ANGLES) expect(poseOf(engine, at(engine, angle)).crown).toBeGreaterThan(body.head);
      }
    }
  });

  it('範囲を決めた圧縮比の下限は、定義の検査と同じ', () => {
    const ratio = (value: number) => problems(changed('idle-1', (json) => (json.cylinders[0].compressionRatio = value)));
    expect(ratio(LOWEST_RATIO)).toEqual([]);
    expect(ratio(LOWEST_RATIO - 0.01)).toEqual(['error cylinders[0].compressionRatio']);
  });

  it('模式の厚みを合わせた内径 70 mm・行程 65 mm・コンロッド 120 mm は、見本のすべてで同じ', () => {
    for (const id of PISTONS) expect((SAMPLES[id].definition as Json).cylinders[0]).toMatchObject({ bore: 70, stroke: 65, rod: 120 });
  });

  it('角度は、上を 0° とし、正転（右回り）の向きに増える', () => {
    const near = ([x, y]: readonly [number, number]) => [Math.round(x), Math.round(y)].map((value) => value + 0);
    expect([0, 90, 180, 270].map((angle) => near(polar(angle, 10)))).toEqual([[0, -10], [10, 0], [0, 10], [-10, 0]]);
  });
});
