import { useState } from 'react';
import { checkDefinition, type Diagnostic, type Engine, isFields, type ParseResult } from '../../engine';
import type { Readable } from '../model/edit';
import { type JsonTrouble, readJson } from '../model/json-text';

// 作りかけの検査（BLD-04・BLD-09、AD-66、docs/architecture.md 11.4）。
// 読み取りと、すぐ済むところは、変えたその場で行う。初めの状態を作るところは、1 回の描画で `BUDGET` ミリ秒ぶんまで進めて、次の描画を待つ。時刻を読むのは、このファイルと use-player.ts だけ。

/** 1 回の描画で、検査に使う時間の目安（ミリ秒） */
const BUDGET = 12;
/** これより長くかかるときだけ、「調べています」と出す（ミリ秒） */
const SLOW = 200;

/** 検査の結果。終わったもの */
export interface Findings {
  /** 調べた文字 */
  readonly text: string;
  /** JSON として読めないわけ。読めれば null */
  readonly trouble: JsonTrouble | null;
  /** 調べた値 */
  readonly value: unknown;
  /** 動かせないわけ。動かせるなら空 */
  readonly found: readonly Diagnostic[];
}
export interface Check {
  /** いまの作りかけの、読めた値。JSON として読めないか、全体がオブジェクトでなければ null（3bR-01） */
  readonly readable: Readable | null;
  /** いまの作りかけの検査が、まだ終わっていないか */
  readonly isWorking: boolean;
  /** その検査が、長くかかっているか */
  readonly isSlow: boolean;
  /** いまの作りかけを動かすエンジン。終わるまでと、通らなければ null */
  readonly engine: Engine | null;
  /** 検査を通った、最後のエンジン。図に出す。1 度も通っていなければ null */
  readonly last: Engine | null;
  /** 検査の欄に出すもの。終わるまでは、前の結果 */
  readonly findings: Findings;
}

export interface Checker {
  readonly read: () => Check;
  readonly subscribe: (listener: () => void) => () => void;
  /** その文字を調べ始める。進めていた検査は捨てる */
  readonly check: (text: string) => void;
}

export function createChecker(): Checker {
  const listeners = new Set<() => void>();
  let state: Check = { readable: null, isWorking: false, isSlow: false, engine: null, last: null, findings: { text: '', trouble: { why: 'empty' }, value: undefined, found: [] } };
  /** 調べている検査の番号。替わっていたら、前の検査は何もしない */
  let turn = 0;
  const put = (next: Partial<Check>): void => {
    state = { ...state, ...next };
    for (const tell of listeners) tell();
  };

  const check = (text: string): void => {
    const mine = (turn += 1);
    const read = readJson(text);
    if (!read.ok) return put({ readable: null, isWorking: false, isSlow: false, engine: null, findings: { text, trouble: read.trouble, value: undefined, found: [] } });
    const { value, root } = read;
    const readable = isFields(value) ? { text, json: value, root } : null;
    const finish = (result: ParseResult): void => {
      const engine = result.ok ? result.engine : null;
      put({ readable, isWorking: false, isSlow: false, engine, last: engine ?? state.last, findings: { text, trouble: null, value, found: result.ok ? [] : result.diagnostics } });
    };
    const checked = checkDefinition(value);
    if (!checked.ok) return finish(checked);

    const began = performance.now();
    /** 時間のあるだけ進める。終われば true */
    const work = (): boolean => {
      const deadline = performance.now() + BUDGET;
      do {
        const step = checked.rest.next();
        if (step.done === true) {
          finish(step.value);
          return true;
        }
      } while (performance.now() < deadline);
      return false;
    };
    if (work()) return;
    put({ readable, isWorking: true, isSlow: false, engine: null });
    const draw = (): void => {
      if (mine !== turn || work()) return;
      if (!state.isSlow && performance.now() - began > SLOW) put({ isSlow: true });
      requestAnimationFrame(draw);
    };
    requestAnimationFrame(draw);
  };
  return {
    read: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    check,
  };
}

/** 画面で 1 つだけ使う、検査 */
export const useChecker = (): Checker => useState(createChecker)[0];
