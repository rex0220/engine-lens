import { type ControlChanges, type ControlKey, controlOf, createSession, type Engine, type Halt, type HistoryRecord, initialState, type Opening, type State, type Trace } from '../../engine';
import { collisionOf, hasEnded } from '../../explain';
import { createLandmarks, type Landmark } from './landmarks';
import { elapsedOf, type Leg, type Shown, shownIn, travelled } from './reel';
import { retrace } from './retrace';

// 再生（docs/architecture.md 5.5・9.2）。過ぎた秒数を受け取って進める。時計も DOM も使わない。
//
// 操作すると、記録はすぐ `session.current` へ進み、図だけが後から追いつく（AD-19）。

/** `Run` の遅さ。計算の中の 1 秒を、何秒かけて見せるか */
export const SLOWNESSES = [10, 50, 200] as const;
export type Slowness = (typeof SLOWNESSES)[number];
/** まとめて進めるサイクルの数（UI-02） */
export const SKIPS = [10, 100] as const;

/** `Step`・`Step Back`、次の行程、`Pause` の後に、図を動かす秒数 */
const STEP_SECONDS = 0.4;
const STROKE_SECONDS = 1.6;
const PAUSE_SECONDS = 0.15;
/** `Run` で 1 区間を見せる秒数の上限。止まる直前の区間は、計算の中で 0.1 秒かかることがある */
const LONGEST_SECONDS = 3;
/** つまみをキーで動かしてから、記録にするまでの秒数 */
export const KEY_SECONDS = 0.3;
/** これより短い差は、同時とみなす秒数。秒の足し引きの丸めで、順を替えないため（1D-02） */
const SAME_MOMENT = 1e-9;

/**
 * still は止まっている。run は `Run`。follow は、記録に図が追いつく途中。skip は、まとめて進めている途中。
 */
export type Motion = 'still' | 'run' | 'follow' | 'skip';

/** つまみで変えられる値 */
export type KnobKey = Exclude<ControlKey, 'spark' | 'injection'>;
/** つまみの、まだ記録にしていない値 */
export interface Draft {
  readonly key: KnobKey;
  readonly value: number;
}

export interface Player {
  readonly engine: Engine;
  /** 操作と共有 URL の相手になる、いまの記録 */
  readonly record: HistoryRecord;
  readonly oldest: number;
  readonly latest: number;
  /** 残っている記録を読む。位置は動かさない。範囲の外なら例外 */
  recordAt(position: number): HistoryRecord;
  readonly motion: Motion;
  /** 図と計測に出す瞬間。変わったときだけ、別の値になる */
  readonly shown: Shown;
  /** 図が見せ終えた記録の番号 */
  readonly finished: number;
  /** 図が一度でも見せ終えた、いちばん新しい記録の番号。`Run` で計算したばかりの区間を見せている間だけ、`latest` より前になる（5.11） */
  readonly seen: number;
  readonly slowness: Slowness;
  /** まとめて進めている間の、進んだサイクルの数（切り捨て）と、進めるサイクルの数。次の行程まで進めている途中なら null */
  readonly progress: { readonly done: number; readonly whole: number } | null;
  /** 最後の操作で、進めなくなった理由。当たっている状態を開いた直後も、`collided` */
  readonly halt: Halt | null;
  readonly draft: Draft | null;
  /** 時間を進める必要があるか */
  readonly isBusy: boolean;
  /** 選んだできごとが、いまの位置より過去にあるか。点火と自然着火は、気筒 `cylinder`（0 から数える）のもの */
  hasBefore(kind: Landmark, cylinder?: number): boolean;
  /** 残っている記録のうち、初めて速さが 0 になったものの番号。無ければ null */
  readonly firstZero: number | null;
  /** 初めて操作した記録の番号。その記録が捨てられた後も残る。操作していなければ null */
  readonly firstControl: number | null;
  /** 途中の状態から始めたか（共有 URL）。それより前の記録は、初めから無い。`Reset` すると偽になる */
  readonly isOpened: boolean;
  /** 開いた後か、`Reset` の後に、1 区間でも動かしたか（AD-64） */
  readonly hasRun: boolean;
  /** 渡された直前の記録を、使わなかったか */
  readonly droppedBefore: boolean;

  run(): void;
  /** `Run` なら、見せている区間の終わりで止める。まとめて進めているなら、そこまでの記録で終わる */
  pause(): void;
  step(): void;
  stepBack(): void;
  /**
   * 気筒 `cylinder`（0 から数える）の、次の上死点か下死点、または速さが 0 になるまで進める（STP-11）。
   * `hasTime` が偽になったら、残りは、まとめて進めるときと同じように `advance()` で進める（11.6）
   */
  nextStroke(cylinder?: number, hasTime?: () => boolean): void;
  /** `cycles` サイクルぶん、途中を見せずに進める（UI-02） */
  skip(cycles: number): void;
  /** 残っている記録へ移る。範囲の外なら、いちばん近いところへ */
  seek(position: number): void;
  /** 選んだできごとの起きた区間の、直前の記録へ移る（UI-06）。点火と自然着火は、気筒 `cylinder` のもの（STP-11・STP-13） */
  goBefore(kind: Landmark, cylinder?: number): void;
  /** 操作の値を変えて、記録にする */
  control(changes: ControlChanges): void;
  /** つまみを動かす。`isHeld` は、つかんでいる間。キーで動かしたときは、少し待って記録にする */
  adjust(key: KnobKey, value: number, isHeld: boolean): void;
  /** つまみを離した */
  release(): void;
  reset(): void;
  /** 動いている図を打ち切り、つまみの値を記録にする。組み替える前に呼ぶ。まとめて進めている間は、何もせずに false を返す */
  finish(): boolean;
  /** 「作る」へ移る前に、動きを止める。まとめて進めている途中でも、そこまでの記録で終わる。つまみの値は記録にし、進めないわけは残す（11.5） */
  stop(): void;

  /** 速さは、記録も、つまみの待ち時間も変えない */
  setSlowness(slowness: Slowness): void;
  /** 途中を見せるか。「視差効果を減らす」なら見せない（UI-10） */
  setAnimated(isAnimated: boolean): void;
  /** `seconds` 秒進める。`hasTime` は、この描画でまだ計算してよいか */
  advance(seconds: number, hasTime: () => boolean): void;
}

export interface PlayerOptions {
  /** 履歴の上限 */
  readonly limit?: number;
  /** 履歴を始める状態。省けば、定義の初めの状態（STP-10、SHR-04） */
  readonly opening?: Opening;
}

export function createPlayer(engine: Engine, options: PlayerOptions = {}): Player {
  const session = createSession(engine, options);
  const landmarks = createLandmarks(session);
  let motion: Motion = 'still';
  let slowness: Slowness = 50;
  let isAnimated = true;
  let isOpened = session.record(session.oldest).cause.type === 'opened';
  let hasRun = false;
  // 当たっている状態から始まるのは、共有 URL で開いたとき。初めから、進めないわけを書く（9.5）
  let halt: Halt | null = collisionOf(engine, session.current.state) === null ? null : 'collided';
  /** これから図に見せる区間。先頭を `spent` 秒見せた */
  let legs: Leg[] = [];
  let spent = 0;
  /**
   * 過ぎたのに、短すぎてまだ見せていない秒数。先に見せすぎたら負。
   * 捨てると、時計が少しずつずれて、描画の間隔で記録が変わる（1S-01）。動きを始めるときは、いつも `settle()` が 0 に戻す。
   */
  let carry = 0;
  /** 見せている区間は、`Run` で計算したばかりで、まだ見せ終えたことが無いか */
  let isFresh = false;
  let firstControl = ((): number | null => {
    // 開いた状態の操作の値が、定義の初めの値と違えば、それより前に変えている
    const { controls } = session.record(session.oldest).state;
    const { controls: usual } = initialState(engine);
    if ((Object.keys(usual) as ControlKey[]).some((key) => controlOf(controls, key) !== controlOf(usual, key))) return session.oldest;
    return session.current.cause.type === 'control' ? session.current.position : null;
  })();
  /** まとめて進めている間の、進んだ角度と、進める角度（度） */
  let skipping = { done: 0, whole: 0 };
  /** 次の行程まで進めている途中。`first` は、始めた記録の番号 */
  let striding: { readonly cylinder: number; readonly first: number } | null = null;
  /** `wait` は、記録にするまでの秒数。つかんでいる間は null */
  let draft: (Draft & { readonly wait: number | null }) | null = null;
  /** いまの記録そのもの */
  const still = (): Shown => {
    const { state, events, position } = session.current;
    return { state, events, position, elapsed: null };
  };
  let shown = still();
  const finished = (): number => (shown.elapsed === null ? shown.position : Math.max(shown.position - 1, session.oldest));

  /** 図に見せる瞬間を求め直す。 */
  const look = (): void => {
    if (motion === 'skip') return; // 終わるまで、始めたところを見せる
    const [leg] = legs;
    if (leg !== undefined && isAnimated) shown = shownIn(leg, spent, engine.period);
    else if (shown.elapsed !== null || shown.state !== session.current.state) shown = still();
    if (shown.elapsed === null) isFresh = false; // 途中の表示に戻しても、見せ終えたことは変わらない（1S-02）
  };
  /** 図の動きを打ち切り、いまの記録を見せる。 */
  const settle = (): void => {
    motion = 'still';
    striding = null;
    legs = [];
    spent = 0;
    carry = 0;
    look();
  };

  /** 操作の値を記録にする。`Run` は続ける。 */
  const apply = (changes: ControlChanges): void => {
    const { controls } = session.current.state;
    if (Object.entries(changes).every(([key, value]) => controlOf(controls, key as ControlKey) === value)) return;
    if (motion !== 'run') settle();
    halt = null;
    landmarks.forgetLater();
    session.control(changes);
    // 前の操作より過去へ戻って操作したら、その操作の記録は無くなっている
    firstControl = Math.min(firstControl ?? Infinity, session.current.position);
    if (motion !== 'run') look();
  };
  /** つまみの値を記録にする。 */
  const commit = (): void => {
    if (draft === null) return;
    const { key, value } = draft;
    draft = null;
    apply({ [key]: value });
  };
  /** 記録を動かす操作を始める。まとめて進めている間は、始めない。 */
  const begin = (): boolean => {
    if (motion === 'skip') return false;
    settle();
    commit();
    halt = null;
    return true;
  };

  /** `from` から、記録 `position` までの区間。計算できないか、見せる時間が無ければ、何も見せない。 */
  const legsFrom = (from: State, position: number, secondsFor: (elapsed: number) => number, isBackward = false): Leg[] => {
    const traced = retrace(engine, from);
    if (traced === null) return [];
    const { points, events, elapsed } = traced;
    const seconds = secondsFor(elapsed);
    return seconds > 0 ? [{ position, points, events, seconds, isBackward }] : [];
  };
  /** 見せるときに初めて、途中の点を求める区間。何区間もまとめて見せるときに使う（11.6） */
  const legLater = (from: State, position: number, seconds: number): Leg => {
    let traced: Trace | null = null;
    const read = (): Trace => {
      traced ??= retrace(engine, from);
      if (traced === null) throw new Error('記録にある区間を、計算し直せません');
      return traced;
    };
    return {
      position,
      seconds,
      isBackward: false,
      get points() {
        return read().points;
      },
      get events() {
        return read().events;
      },
    };
  };
  const running = (elapsed: number): number => Math.min(elapsed * slowness, LONGEST_SECONDS);
  const show = (next: Leg[]): void => {
    legs = next;
    spent = 0;
    motion = next.length === 0 ? 'still' : 'follow';
    look();
  };

  /** 1 つ進む。残っている記録があれば、それをたどる */
  const stepOn = (): void => {
    halt = session.step();
    hasRun ||= halt === null;
  };
  /** `Run` の次の区間へ移る。操作の記録には、見せるものが無い。 */
  const continueRun = (): void => {
    const from = session.current.state;
    const { latest } = session;
    stepOn();
    isFresh = session.latest > latest;
    if (halt !== null) motion = 'still';
    else if (session.current.cause.type === 'section') legs = legsFrom(from, session.current.position, running);
  };
  /** 区間を、`seconds` 秒ぶん見せる。 */
  const play = (seconds: number, hasTime: () => boolean): void => {
    let rest = carry + seconds;
    carry = 0;
    while (rest > SAME_MOMENT && (motion === 'run' || motion === 'follow')) {
      const [leg] = legs;
      if (leg === undefined) {
        if (motion === 'follow') settle();
        else if (hasTime()) continueRun();
        else return; // 計算が追いつかなければ、残りの時間は捨てる
        continue;
      }
      const left = leg.seconds - spent;
      if (rest < left) {
        spent += rest;
        return;
      }
      rest -= left;
      spent = 0;
      legs = legs.slice(1);
      // 弁がピストンに当たった区間を見せ終えた。次へ進もうとすると、進めないわけを書いてしまう（9.2）
      if (motion === 'run' && collisionOf(engine, session.current.state) !== null) {
        settle();
        return;
      }
    }
    if (motion === 'follow' && legs.length === 0) settle();
    carry = rest;
  };
  /** 次の行程まで進める。終われば、進んだ区間を続けて見せる。 */
  const strideOn = (cylinder: number, first: number, hasTime: () => boolean): void => {
    do {
      stepOn();
      if (halt !== null || session.endsStroke(cylinder)) {
        showStroke(first);
        return;
      }
    } while (hasTime());
    motion = 'skip';
    striding = { cylinder, first };
  };
  const showStroke = (first: number): void => {
    striding = null;
    const sections: { readonly from: State; readonly position: number; readonly size: number }[] = [];
    // 履歴の上限で、始めたところの記録が消えていることがある
    const start = Math.max(first, session.oldest);
    for (let from = session.record(start), position = start + 1; position <= session.current.position; position += 1) {
      const next = session.record(position);
      if (next.cause.type === 'section') sections.push({ from: from.state, position, size: travelled(from.state, next.state, engine.period) });
      from = next;
    }
    const whole = sections.reduce((sum, { size }) => sum + size, 0);
    show(sections.filter(({ size }) => size > 0).map(({ from, position, size }) => legLater(from, position, (STROKE_SECONDS * size) / whole)));
  };
  /** まとめて進める。1 件ごとに、終わるかどうかを見る。 */
  const skipOn = (hasTime: () => boolean): void => {
    do {
      const from = session.current.state;
      stepOn();
      const { cause, state } = session.current;
      if (halt === null && cause.type === 'section') skipping.done += travelled(from, state, engine.period);
      if (halt !== null || skipping.done >= skipping.whole || (cause.type === 'section' && hasEnded(engine, state))) {
        settle();
        return;
      }
    } while (hasTime());
  };

  return {
    engine,
    get record() {
      return session.current;
    },
    get oldest() {
      return session.oldest;
    },
    get latest() {
      return session.latest;
    },
    recordAt: session.record,
    get motion() {
      return motion;
    },
    get shown() {
      return shown;
    },
    get finished() {
      return finished();
    },
    get seen() {
      return motion === 'run' && isFresh ? finished() : session.latest;
    },
    get slowness() {
      return slowness;
    },
    get progress() {
      return motion === 'skip' && striding === null ? { done: Math.floor(skipping.done / engine.period), whole: skipping.whole / engine.period } : null;
    },
    get halt() {
      return halt;
    },
    get draft() {
      return draft;
    },
    get isBusy() {
      return motion !== 'still' || (draft !== null && draft.wait !== null);
    },
    hasBefore: (kind, cylinder = 0) => landmarks.nearest(kind, cylinder) !== null,
    get firstZero() {
      return landmarks.firstZero();
    },
    get firstControl() {
      return firstControl;
    },
    get isOpened() {
      return isOpened;
    },
    get hasRun() {
      return hasRun;
    },
    droppedBefore: session.droppedBefore,

    run() {
      if (begin()) motion = 'run';
    },
    pause() {
      if (motion === 'skip') settle();
      if (motion !== 'run') return;
      const [leg] = legs;
      if (leg === undefined) {
        settle();
        return;
      }
      // 残りの割合を変えずに、見せる長さだけを縮める
      const left = 1 - spent / leg.seconds;
      const seconds = PAUSE_SECONDS / left;
      legs = [{ ...leg, seconds }];
      spent = seconds - PAUSE_SECONDS;
      motion = 'follow';
    },
    step() {
      if (!begin()) return;
      const from = session.current.state;
      stepOn();
      if (halt === null) show(session.current.cause.type === 'section' ? legsFrom(from, session.current.position, () => STEP_SECONDS) : []);
    },
    stepBack() {
      if (!begin()) return;
      const { cause, position } = session.current;
      if (session.stepBack()) show(cause.type === 'section' ? legsFrom(session.current.state, position, () => STEP_SECONDS, true) : []);
    },
    nextStroke(cylinder = 0, hasTime = () => true) {
      if (begin()) strideOn(cylinder, session.current.position, hasTime);
    },
    skip(cycles) {
      if (!begin()) return;
      skipping = { done: 0, whole: cycles * engine.period };
      motion = 'skip';
    },
    seek(position) {
      if (!begin()) return;
      // つまみの値を記録にしたとき、後の記録が捨てられていることがある
      session.seek(Math.max(session.oldest, Math.min(position, session.latest)));
      look();
    },
    goBefore(kind, cylinder = 0) {
      if (!begin()) return;
      const position = landmarks.nearest(kind, cylinder);
      if (position === null) return;
      session.seek(position - 1);
      look();
    },
    control(changes) {
      if (motion === 'skip') return;
      commit();
      apply(changes);
    },
    adjust(key, value, isHeld) {
      if (motion === 'skip') return;
      if (draft !== null && draft.key !== key) commit();
      draft = { key, value, wait: isHeld ? null : KEY_SECONDS };
    },
    release: commit,
    reset() {
      draft = null;
      halt = null;
      firstControl = null;
      isOpened = false;
      hasRun = false;
      session.reset();
      landmarks.forgetLater();
      settle();
    },
    finish: begin,
    stop() {
      settle();
      commit();
    },

    setSlowness(next) {
      const [leg] = legs;
      slowness = next;
      if (motion !== 'run' || leg === undefined) return;
      const seconds = running(elapsedOf(leg));
      spent *= seconds / leg.seconds;
      legs = [{ ...leg, seconds }];
    },
    setAnimated(next) {
      isAnimated = next;
      look();
    },
    advance(seconds, hasTime) {
      let rest = seconds;
      if (striding !== null) strideOn(striding.cylinder, striding.first, hasTime);
      else if (motion === 'skip') skipOn(hasTime);
      // つまみの待ち時間が先に終われば、そこで記録にしてから、続きを見せる
      while (draft !== null && draft.wait !== null && draft.wait <= rest + SAME_MOMENT) {
        const { wait } = draft;
        play(wait, hasTime);
        rest -= wait;
        commit();
      }
      if (draft !== null && draft.wait !== null) draft = { ...draft, wait: draft.wait - rest };
      play(rest, hasTime);
      look();
    },
  };
}
