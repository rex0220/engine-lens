import { describe, expect, it } from 'vitest';
import { checkDefinition, type Limit, limitsOf } from '../src/engine';
import { rotarySizeOf } from '../src/engine/definition/compile';
import { compressionLimits } from '../src/engine/rotary';
import { formOf, fieldsIn } from '../src/share/fields';
import { full, KINDS, randomDefinition, SOURCES } from './definitions';
import { type Json, randomNumbers } from './helpers';

// 欄に書く範囲（BLD-02、docs/architecture.md 11.3・11.9、付録 I.7）。書いた数は必ず通り、いちばん下の桁を 1 つ外へずらすと断られる。

/** 範囲の無い欄（選ぶもの、文字、入り切り）と、範囲が形によらない欄 */
const DIGITS: Readonly<Record<string, number>> = { 'rotor.compressionRatio': 2, 'crankshaft.inertia': 4, 'crankshaft.frictionPerSpeed': 6, 'cylinders.reciprocatingMass': 4, 'belt.slip': 0 };
const written = (json: Json, place: string, value: number): Json => {
  const [section, key] = place.split('.') as [string, string | undefined];
  if (key === undefined) return { ...json, [section]: value };
  if (section === 'cylinders') return { ...json, cylinders: json.cylinders.map((each: Json) => ({ ...each, [key]: value })) };
  return { ...json, [section]: { ...json[section], [key]: value } };
};
/** その値にしたときに、その項目が書き誤りになるか。ほかの項目の誤りと、「未対応」は見ない */
const refuses = (json: Json, place: string, value: number): boolean => {
  const result = checkDefinition(written(json, place, value));
  return !result.ok && result.diagnostics.some(({ kind, where }) => kind === 'error' && where.filter((key) => typeof key === 'string').join('.') === place);
};
type Numbers = Extract<Limit, { kind: 'numbers' }>;
const numbersOf = (json: Json, place: string): Numbers => {
  const limit = limitsOf(json).get(place);
  if (limit?.kind !== 'numbers') throw new Error(`${place}: ${JSON.stringify(limit)}`);
  return limit;
};
/** 端の数のうち、断られるものと、1 つ外も通るもの */
function wrongEnds(json: Json, places?: readonly string[]): string[] {
  return [...limitsOf(json)].flatMap(([place, limit]) => {
    if (limit.kind !== 'numbers' || places?.includes(place) === false) return [];
    const digits = DIGITS[place] ?? 1;
    return ([[limit.least, -1], [limit.most, 1]] as const).flatMap(([end, way]) => {
      if (end === Infinity) return [];
      const beyond = Number((end + way / 10 ** digits).toFixed(digits));
      return [...(refuses(json, place, end) ? [`${place} ${end} が断られる`] : []), ...(refuses(json, place, beyond) ? [] : [`${place} ${end} の外の ${beyond} も通る`])];
    });
  });
}

describe('欄に書く範囲（BLD-02、3bA-04・3bR-03・3bR-04）', () => {
  it('数の欄の、すべてに範囲がある。その形と燃料に無い項目は、入らない', () => {
    for (const json of [...SOURCES, ...KINDS.map((kind, i) => randomDefinition(kind, randomNumbers(400 + i)))]) {
      const limits = limitsOf(json);
      const numeric = fieldsIn(json).filter(({ kind }) => kind === 'number' || kind === 'share').map(({ place }) => place as string);
      const { fuel, isSingle, isRotary } = formOf(json);
      // オクタン価とベルトは、書いていないときも、足せるように範囲を出す
      const extra = fuel === 'gasoline' ? ['octane', 'belt.slip', 'belt.lift'] : [];
      expect([...limits.keys()].sort(), json.name).toEqual([...new Set([...numeric, ...extra])].sort());
      expect([...limits.values()].every(({ kind }) => kind === 'numbers'), `${isSingle} ${isRotary}`).toBe(true);
    }
  });

  it('見本と、でたらめな定義で、書いた数は通り、1 つ外は断られる', () => {
    const random = randomNumbers(61);
    for (const json of SOURCES) expect(wrongEnds(json), json.name).toEqual([]);
    for (let i = 0; i < 400; i += 1) {
      const json = randomDefinition(KINDS[i % KINDS.length]!, random);
      // 半分は、最後の桁まである数にする
      if (i % 20 >= 10) {
        if (json.rotor === undefined) for (const each of json.cylinders) Object.assign(each, { bore: each.bore * (1 - 1e-10), stroke: each.stroke * (1 - 1e-10) });
        else json.rotor.radius *= 1 - random() * 1e-9;
        if (limitsOf(json).get('intake.area')?.kind !== 'numbers') continue; // 動かした値そのものが、範囲の外に出た
      }
      expect(wrongEnds(json), JSON.stringify(json)).toEqual([]);
    }
  });

  it('行程・内径・偏心量・開く角度を細かく変えても、同じ', () => {
    const [idle, rotary] = [full('idle-1'), full('rotary-1')];
    for (let k = 2000; k <= 20000; k += 7) {
      idle.cylinders[0].stroke = k / 100;
      expect(wrongEnds(idle, ['cylinders.rod']), `行程 ${k / 100}`).toEqual([]);
    }
    idle.cylinders[0].stroke = 65;
    for (let k = 400; k <= 4000; k += 3) {
      idle.cylinders[0].bore = k / 20;
      expect(wrongEnds(idle, ['intake.area', 'intake.throttleArea', 'exhaust.area']), `内径 ${k / 20}`).toEqual([]);
    }
    for (let k = 300; k <= 2500; k += 11) {
      rotary.rotor.eccentricity = k / 100;
      rotary.rotor.radius = Math.max((k / 100) * 7, 20);
      expect(wrongEnds(rotary, ['rotor.radius', 'rotor.compressionRatio', 'intake.area', 'intake.throttleArea', 'exhaust.area']), `偏心量 ${k / 100}`).toEqual([]);
    }
    const timed = full('rotary-1');
    for (let k = 6400; k <= 8000; k += 7) {
      timed.exhaust.open = k / 10;
      expect(wrongEnds(timed, ['exhaust.close']), `開く角度 ${k / 10}`).toEqual([]);
    }
  });

  it('決まった例。丸めただけでは、狭い数を書くもの（行程 20.04 mm のコンロッドは 100.1 でなく 100.2 mm まで）', () => {
    const idle = full('idle-1');
    const show = (json: Json, place: string): readonly number[] => (({ least, most }) => [least, most])(numbersOf(json, place));
    expect(show(idle, 'intake.area')).toEqual([38.5, 1154.5]);
    expect(show(idle, 'cylinders.rod')).toEqual([65, 325]);
    idle.cylinders[0].stroke = 20.04;
    expect(show(idle, 'cylinders.rod')).toEqual([20.1, 100.2]);
    expect(Math.floor(20.04 * 5 * 10) / 10).toBe(100.1);
    const rotary = full('rotary-1');
    expect(show(rotary, 'rotor.radius')).toEqual([43, 94.6]);
    expect(show(rotary, 'rotor.compressionRatio')).toEqual([4, 14.09]);
    expect(show(rotary, 'exhaust.close')).toEqual([1100, 1185]);
    expect(show(rotary, 'exhaust.area')).toEqual([24.3, 437.6]); // 口の広さは 437.69 mm²
  });

  it('圧縮比の下限が、ちょうど小数第 2 位の数になる形では、断られる数を書かず、1 つ内の数を書く（3bA-04）', () => {
    const rotary = full('rotary-1');
    const flatOf = (): number => compressionLimits(rotarySizeOf(rotary.rotor)).flat;
    let refused = 0;
    for (const edge of [4.05, 4.1, 4.5]) {
      for (let eccentricity = 3; eccentricity <= 20; eccentricity += 0.25) {
        // 下限がその数になる長さを、二分法で探す。長いほど下限は低い
        let [low, high] = [5 * eccentricity, 11 * eccentricity];
        for (;;) {
          const middle = low + (high - low) / 2;
          if (middle <= low || middle >= high) break;
          Object.assign(rotary.rotor, { eccentricity, radius: middle });
          if (flatOf() > edge) low = middle;
          else high = middle;
        }
        for (const radius of [low, high]) {
          rotary.rotor.radius = radius;
          if (!(radius >= 20)) continue;
          const context = `${eccentricity} ${radius}`;
          expect(Math.abs(flatOf() - edge), context).toBeLessThan(1e-12);
          expect(wrongEnds(rotary, ['rotor.compressionRatio']), context).toEqual([]);
          // 内側へ丸めただけの数が断られる形。そこでは、1 つ内の数を書く
          if (!refuses(rotary, 'rotor.compressionRatio', Math.ceil(flatOf() * 100) / 100)) continue;
          refused += 1;
          expect(numbersOf(rotary, 'rotor.compressionRatio').least, context).toBe(Number((edge + 0.01).toFixed(2)));
        }
      }
    }
    expect(refused).toBeGreaterThan(0);
  });

  it('気筒で内径や行程が違えば、面積とコンロッドの数を書かず、先にそろえるものを書く。ほかの範囲は書く（3bR-04）', () => {
    const twin = full('twin-1');
    Object.assign(twin.cylinders[0], { bore: 20, stroke: 50 });
    Object.assign(twin.cylinders[1], { bore: 200, stroke: 80 });
    const limits = limitsOf(twin);
    for (const place of ['intake.area', 'intake.throttleArea', 'exhaust.area']) expect(limits.get(place), place).toEqual({ kind: 'uneven', base: 'bore' });
    expect(limits.get('cylinders.rod')).toEqual({ kind: 'uneven', base: 'stroke' });
    expect(limits.get('cylinders.bore')).toEqual({ kind: 'numbers', least: 20, most: 200, isWhole: false });
    twin.cylinders[1].bore = 20;
    expect(limitsOf(twin).get('intake.area')?.kind).toBe('numbers');
  });

  it('もとになる値が誤っていれば、数の代わりに、もとの値に対する倍を書く。ロータリーの排気口の時期が誤っていれば、面積は下限だけ', () => {
    const idle = full('idle-1');
    Object.assign(idle.cylinders[0], { bore: '70', stroke: 1000 });
    const limits = limitsOf(idle);
    expect([limits.get('cylinders.rod'), limits.get('intake.area')]).toEqual([{ kind: 'relative', base: 'stroke', min: 1, max: 5 }, { kind: 'relative', base: 'piston', min: 0.01, max: 0.3 }]);
    const rotary = (change: (json: Json) => void): ReadonlyMap<string, Limit> => {
      const json = full('rotary-1');
      change(json);
      return limitsOf(json);
    };
    expect(rotary((json) => (json.rotor.eccentricity = null)).get('rotor.radius')).toEqual({ kind: 'relative', base: 'eccentricity', min: 5, max: 11 });
    expect(rotary((json) => (json.rotor.radius = 20)).get('intake.area')).toEqual({ kind: 'relative', base: 'face', min: 0.005, max: 0.15 });
    expect(rotary((json) => (json.exhaust.open = 900)).get('exhaust.close')).toEqual({ kind: 'relative', base: 'opening', min: 365, max: 450 });
    for (const change of [(json: Json) => (json.exhaust.open = 900), (json: Json) => (json.exhaust.close = 0)]) expect(rotary(change).get('exhaust.area')).toEqual({ kind: 'numbers', least: 24.3, most: Infinity, isWhole: false });
  });

  it('形が決まらなければ、形によらない範囲だけを書く。壊れた JSON でも、例外を出さない（BLD-09）', () => {
    const idle = full('idle-1');
    const always = ['balancer.counterweight', 'balancer.shaft', 'belt.lift', 'belt.slip', 'crankshaft.friction', 'crankshaft.frictionPerSpeed', 'crankshaft.inertia', 'octane', 'start.advance', 'start.load', 'start.rpm', 'start.throttle'];
    for (const json of [{}, { ...idle, cylinders: undefined, rotor: undefined }, { ...idle, rotor: {} }]) expect([...limitsOf(json).keys()].sort()).toEqual(always);
    for (const value of [null, [], {}, 3, '70', [null], [3, {}]]) {
      expect(limitsOf({ ...idle, cylinders: value }).get('cylinders.bore')?.kind).toBe('numbers');
      expect(limitsOf({ ...full('rotary-1'), rotor: value, exhaust: value }).get('intake.area')?.kind).toBe('relative');
    }
  });
});
