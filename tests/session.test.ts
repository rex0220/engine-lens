import { describe, expect, it } from 'vitest';
import { type Controls, createSession, DEFAULT_HISTORY_LIMIT, type Engine, type HistoryRecord, initialState, type Session, type State, withControls } from '../src/engine';
import { advance } from '../src/engine/section';
import { changed, engineOf, isDeepFrozen, randomNumbers, sample, untilHalt } from './helpers';

const idle = engineOf(sample('idle-1'));
const snapshot = (session: Session): string => JSON.stringify([session.current, session.oldest, session.latest]);

/** 単純な配列で書いた履歴。上限を超えたら、先頭を捨てる。 */
class PlainHistory {
  private records: { state: State; events: unknown }[];
  private at = 0;
  private dropped = 0;
  constructor(private readonly engine: Engine, private readonly limit: number) {
    this.records = [{ state: initialState(engine), events: [] }];
  }
  private push(state: State, events: unknown): void {
    this.records = [...this.records.slice(0, this.at + 1), { state, events }];
    if (this.records.length > this.limit) {
      this.records.shift();
      this.dropped += 1;
    }
    this.at = this.records.length - 1;
  }
  step(): boolean {
    if (this.at < this.records.length - 1) {
      this.at += 1;
      return true;
    }
    const result = advance(this.engine, (this.records[this.at] as { state: State }).state);
    if (result.type !== 'moved') return false;
    this.push(result.next, result.events);
    return true;
  }
  stepBack(): boolean {
    if (this.at === 0) return false;
    this.at -= 1;
    return true;
  }
  seek(position: number): void {
    this.at = position - this.dropped;
  }
  control(changes: Partial<Controls>): void {
    const { state } = this.records[this.at] as { state: State };
    const next = withControls(state, changes);
    if (JSON.stringify(next) !== JSON.stringify(state)) this.push(next, []);
  }
  reset(): void {
    Object.assign(this, new PlainHistory(this.engine, this.limit));
  }
  get view() {
    const record = this.records[this.at] as { state: State; events: unknown };
    return { position: this.at + this.dropped, oldest: this.dropped, latest: this.records.length - 1 + this.dropped, state: record.state, events: this.at === 0 ? [] : record.events };
  }
}

describe('履歴（STP-03〜STP-06）', () => {
  it.each([
    [1, 1, 'idle-1'],
    [2, 2, 'early-spark-1'],
    [3, 7, 'light-flywheel-1'],
    [4, 30, 'early-spark-1'],
    [5, 1000, 'light-flywheel-1'],
  ] as const)('種 %d・上限 %d・%s: でたらめな操作で、単純な配列の実装と同じ', (seed, limit, name) => {
    const engine = engineOf(sample(name));
    const random = randomNumbers(seed);
    const session = createSession(engine, { limit });
    const plain = new PlainHistory(engine, limit);
    for (let i = 0; i < 3000; i += 1) {
      const u = random();
      if (u < 0.5) {
        expect(session.step() === null).toBe(plain.step());
      } else if (u < 0.8) {
        expect(session.stepBack()).toBe(plain.stepBack());
      } else if (u < 0.88) {
        const to = session.oldest + Math.floor(random() * (session.latest - session.oldest + 1));
        session.seek(to);
        plain.seek(to);
      } else if (u < 0.998) {
        const changes = [{ throttle: Math.round(random() * 4) / 4 }, { load: Math.round(random() * 3) }, { advance: Math.round(random() * 4) * 10 }, { spark: random() < 0.7 }][Math.floor(random() * 4)] ?? {};
        session.control(changes);
        plain.control(changes);
      } else {
        session.reset();
        plain.reset();
      }
      const { position, state, events } = session.current;
      const actual = { position, oldest: session.oldest, latest: session.latest, state, events };
      if (JSON.stringify(actual) !== JSON.stringify(plain.view)) expect(actual, `${i} 回目`).toEqual(plain.view);
    }
  });

  it('Step Back で戻した状態は、前の状態とビットまで同じで、同じ値を返す', () => {
    const session = createSession(idle);
    const passed: HistoryRecord[] = [session.current];
    for (let i = 0; i < 200; i += 1) {
      session.step();
      passed.push(session.current);
    }
    const before = passed.map((record) => JSON.stringify(record));
    for (let i = 199; i >= 0; i -= 1) {
      expect(session.stepBack()).toBe(true);
      expect(session.current).toBe(passed[i]);
    }
    expect(passed.map((record) => JSON.stringify(record))).toEqual(before);
    expect(session.stepBack()).toBe(false);
    for (let i = 1; i <= 200; i += 1) session.step(); // 記録をたどる
    expect(session.current).toBe(passed[200]);
    expect(passed.every(isDeepFrozen)).toBe(true);
  });

  it('残っていない位置は読めない', () => {
    const session = createSession(idle, { limit: 3 });
    for (let i = 0; i < 5; i += 1) session.step();
    expect([session.oldest, session.latest, session.current.position]).toEqual([3, 5, 5]);
    for (const position of [2, 6, 3.5, Number.NaN, -1]) {
      expect(() => session.seek(position)).toThrow(RangeError);
      expect(() => session.record(position)).toThrow(RangeError);
    }
    expect(session.current.position).toBe(5);
    expect(() => createSession(idle, { limit: 0 })).toThrow(RangeError);
    expect(DEFAULT_HISTORY_LIMIT).toBe(100_000);
  });

  it('前の記録が捨てられた、いちばん古い記録は、できごとを持たない（AD-13）', () => {
    const all = createSession(idle);
    const few = createSession(idle, { limit: 5 });
    for (let i = 0; i < 30; i += 1) {
      all.step();
      few.step();
      expect(few.record(few.oldest).events).toEqual([]);
      expect(few.record(few.oldest).state).toEqual(all.record(few.oldest).state);
      if (few.latest > few.oldest) expect(few.current.events).toEqual(all.current.events);
    }
    expect(all.record(24).events).toContainEqual({ kind: 'top-dead-center', angle: 360, cylinder: 0 });
  });
});

describe('次の行程（STP-02）', () => {
  it('Step の繰り返しとビットまで同じで、上死点か下死点で終わる', () => {
    const strokes = createSession(idle);
    const steps = createSession(idle);
    for (let i = 1; i <= 40; i += 1) {
      expect(strokes.nextStroke()).toBeNull();
      expect(strokes.current.state.angle).toBe((i * 180) % 720);
      while (steps.latest < strokes.latest) steps.step();
      expect(JSON.stringify(steps.current)).toBe(JSON.stringify(strokes.current));
    }
  });

  it('途中で速さが 0 になるか、止まっていれば終わる', () => {
    const session = createSession(engineOf(sample('light-flywheel-1')));
    session.nextStroke();
    expect(session.nextStroke()).toBeNull();
    expect(session.current.state.omega).toBe(0);
    expect(session.current.events).toMatchObject([{ kind: 'intake-close' }, { kind: 'reversed' }].slice(1));
    expect(untilHalt(session)).toBe('stopped');
    expect(session.nextStroke()).toBe('stopped');
  });

  it('過去位置では記録をたどり、操作の記録では止まらない', () => {
    const session = createSession(idle);
    session.nextStroke();
    session.control({ load: 1 }); // 下死点での操作
    session.step();
    session.control({ load: 2 });
    session.nextStroke();
    const { latest } = session;
    session.seek(0);
    session.nextStroke();
    expect(session.current.state.angle).toBe(180);
    expect(session.nextStroke()).toBeNull();
    expect(session.current.state.angle).toBe(360);
    expect(session.current.position).toBe(latest);
    expect(session.latest).toBe(latest);
  });
});

describe('操作（STP-05・STP-07・STP-08）', () => {
  it('操作は 1 件の記録になり、時間も角度も進まない。Step Back で取り消せる', () => {
    const session = createSession(idle);
    for (let i = 0; i < 10; i += 1) session.step();
    const before = session.current;
    expect(session.control({ throttle: 0.5, load: 0, spark: false })).toBe(true);
    expect(session.current).toMatchObject({ position: 11, cause: { type: 'control', changes: { throttle: 0.5, spark: false } }, events: [] });
    expect(session.current.cause).toEqual({ type: 'control', changes: { throttle: 0.5, spark: false } }); // 変わった値だけ
    expect(session.current.state).toEqual({ ...before.state, controls: { throttle: 0.5, load: 0, advance: 10, spark: false } });
    session.stepBack();
    expect(session.current).toBe(before);
  });

  it('過去位置で操作をすると、後の記録を捨てる。値が変わらなければ、何も捨てない', () => {
    const session = createSession(idle);
    for (let i = 0; i < 10; i += 1) session.step();
    session.seek(4);
    const before = snapshot(session);
    expect(session.control({ throttle: 0.124 })).toBe(false);
    expect(session.control({})).toBe(false);
    expect(snapshot(session)).toBe(before);
    expect(session.latest).toBe(10);
    expect(session.control({ advance: 20 })).toBe(true);
    expect([session.current.position, session.latest]).toEqual([5, 5]);
  });

  it.each([{ throttle: 1.01 }, { throttle: -0.01 }, { load: -1 }, { load: 1001 }, { advance: 61 }, { advance: Number.NaN }])('範囲を外れた操作 %j は例外で、何も変えない', (changes) => {
    const session = createSession(idle);
    const before = snapshot(session);
    expect(() => session.control(changes)).toThrow(RangeError);
    expect(snapshot(session)).toBe(before);
  });

  it.each([{ load: '1' }, { load: null }, { throttle: true }, { advance: [10] }, { load: Infinity }, { spark: 'false' }, { spark: Number.NaN }, { spark: null }, { spark: { a: 1 } }])(
    '型の違う操作 %j は例外で、過去位置でも後の記録を捨てない（0D-01）',
    (changes) => {
      const session = createSession(idle);
      for (let i = 0; i < 12; i += 1) session.step();
      session.seek(4);
      const last = session.record(12);
      const before = snapshot(session);
      expect(() => session.control(changes as unknown as Partial<Controls>)).toThrow(RangeError);
      expect(snapshot(session)).toBe(before);
      expect(session.record(12)).toBe(last);
    },
  );

  it('undefined の項目は、書かなかったのと同じ', () => {
    const session = createSession(idle);
    expect(session.control({ load: undefined, spark: undefined } as unknown as Partial<Controls>)).toBe(false);
    expect(session.control({ load: undefined, throttle: 1 } as unknown as Partial<Controls>)).toBe(true);
    expect(session.current.state.controls).toEqual({ throttle: 1, load: 0, advance: 10, spark: true });
  });

  it('止まる → 負荷を減らす → 動き出す → 止まった記録まで戻る → Step で記録をたどる', () => {
    const session = createSession(engineOf(changed('idle-1', (json) => (json.start.load = 50))));
    expect(untilHalt(session)).toBe('stopped');
    const stopped = session.current;
    const before = snapshot(session);
    expect(session.step()).toBe('stopped');
    expect(session.nextStroke()).toBe('stopped');
    expect(snapshot(session)).toBe(before);

    expect(session.control({ load: 0 })).toBe(true);
    expect(session.step()).toBeNull();
    const moved = session.current;
    expect(moved.state.angle).toBe(300);

    session.seek(stopped.position);
    expect(session.step()).toBeNull(); // 過去位置では、止まっていても次の記録へ移る
    expect(session.current.cause.type).toBe('control');
    session.step();
    expect(session.current).toBe(moved);
  });

  it('止まっていても、戻ることと、始めからやり直すことはできる', () => {
    const session = createSession(engineOf(sample('light-flywheel-1')));
    const first = JSON.stringify(session.current);
    expect(untilHalt(session)).toBe('stopped');
    expect(session.stepBack()).toBe(true);
    session.reset();
    expect([session.oldest, session.latest]).toEqual([0, 0]);
    expect(JSON.stringify(session.current)).toBe(first);
  });
});
