// 長くかかる仕事を、画面を止めずに進める（AD-66、docs/architecture.md 11.4）。
// 初めの分はその場で行い、残りは、1 回の描画で `BUDGET` ミリ秒ぶんまで進めて、次の描画を待つ。時刻を読むのは、このファイルと use-player.ts だけ。

/** 1 回の描画で使う時間の目安（ミリ秒） */
const BUDGET = 12;

interface Work<T> {
  /** まだ要るか。偽なら、残りは捨てて、何も知らせない */
  readonly isWanted: () => boolean;
  /** その場で終わらず、次の描画を待つ。1 回だけ呼ぶ */
  readonly onWait: () => void;
  /** 描画しても、まだ終わらない。`spent` は、始めてからのミリ秒 */
  readonly onFrame?: (spent: number) => void;
  readonly onDone: (result: T) => void;
}
export function pace<T>(steps: Generator<void, T>, { isWanted, onWait, onFrame, onDone }: Work<T>): void {
  const began = performance.now();
  /** 時間のあるだけ進める。終われば true */
  const work = (): boolean => {
    const deadline = performance.now() + BUDGET;
    do {
      const step = steps.next();
      if (step.done === true) {
        onDone(step.value);
        return true;
      }
    } while (performance.now() < deadline);
    return false;
  };
  if (work()) return;
  onWait();
  const draw = (): void => {
    if (!isWanted() || work()) return;
    onFrame?.(performance.now() - began);
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
}
