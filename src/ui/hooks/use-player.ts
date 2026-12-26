import { useCallback, useEffect, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import type { Settings } from '../../share/experiment';
import { type Comparer, createComparer } from '../model/compare';
import type { Player } from '../model/player';
import { createRecent, type Recent } from '../model/recent';
import type { Shown } from '../model/reel';
import { createTeller, type Teller } from '../model/teller';

// ブラウザーの描画の時刻と、再生（model/player.ts）をつなぐ（docs/architecture.md 5.5）。
// 図は描画のたびに、文字と数字は毎秒 10 回まで描き直す。時刻を読むのは、このファイルだけ。

/** 動いている間に、文字と数字を描き直す間隔（ミリ秒） */
const REFRESH_INTERVAL = 100;
/** 1 回の描画で、計算に使う時間の目安（ミリ秒） */
const BUDGET = 12;
/** 描画の間隔の上限（ミリ秒）。裏に回したタブに戻ったとき、空いた時間のぶんを一度に進めない */
const LONGEST_GAP = 100;

export interface PlayerHandle {
  readonly player: Player;
  /** エンジンを組み立てた値（AD-29） */
  readonly settings: Settings;
  /** 直近の区間の、途中の値。図と値の欄で、同じものを使う */
  readonly recent: Recent;
  /** 解説 */
  readonly teller: Teller;
  /** 前と後の「後」 */
  readonly comparer: Comparer;
  /** 操作する。動きが始まれば、描画のたびに進める */
  readonly act: (change: (player: Player) => void) => void;
  /** 別の再生に替える。速さは保つ。`cylinder` は、見る気筒（0 から数える） */
  readonly open: (next: Player, settings: Settings, cylinder: number) => void;
  /** 図に見せる瞬間が変わりうるときに、呼んでもらう */
  readonly watch: (tell: () => void) => () => void;
}

function begin(player: Player, settings: Settings, cylinder: number): Pick<PlayerHandle, 'player' | 'settings' | 'recent' | 'teller' | 'comparer'> {
  const recent = createRecent(player);
  return { player, settings, recent, teller: createTeller(player, recent, cylinder), comparer: createComparer(player, settings) };
}

export function usePlayer(first: Player, firstSettings: Settings, firstCylinder: number): PlayerHandle {
  const [{ player, settings, recent, teller, comparer }, setPlaying] = useState(() => begin(first, firstSettings, firstCylinder));
  const [, refresh] = useReducer((count: number) => count + 1, 0);
  const watchers = useRef(new Set<() => void>());
  /** 予約した描画の番号。替わっていたら、前の描画は何もしない */
  const turn = useRef(0);
  const isBooked = useRef(false);

  const start = useCallback((): void => {
    if (isBooked.current || !player.isBusy) return;
    isBooked.current = true;
    const mine = (turn.current += 1);
    let before = performance.now();
    let written = before;
    const draw = (now: number): void => {
      if (mine !== turn.current) return;
      const deadline = performance.now() + BUDGET;
      const gap = Math.min(Math.max(now - before, 0), LONGEST_GAP);
      before = Math.max(now, before);
      player.advance(gap / 1000, () => performance.now() < deadline);
      teller.advance(gap / 1000);
      for (const tell of watchers.current) tell();
      isBooked.current = player.isBusy;
      if (!isBooked.current || now - written >= REFRESH_INTERVAL) {
        written = now;
        refresh();
      }
      if (isBooked.current) requestAnimationFrame(draw);
    };
    requestAnimationFrame(draw);
  }, [player, teller]);

  const act = useCallback<PlayerHandle['act']>(
    (change) => {
      change(player);
      teller.advance(0);
      for (const tell of watchers.current) tell();
      refresh();
      start();
    },
    [player, teller, start],
  );

  const open = useCallback(
    (next: Player, nextSettings: Settings, cylinder: number): void => {
      next.setSlowness(player.slowness);
      setPlaying(begin(next, nextSettings, cylinder));
    },
    [player],
  );

  const watch = useCallback((tell: () => void) => {
    watchers.current.add(tell);
    return () => void watchers.current.delete(tell);
  }, []);

  // 画面が消えたとき、エンジンを替えたときは、前の描画の予約を捨てる
  useEffect(() => {
    start();
    return () => {
      turn.current += 1;
      isBooked.current = false;
    };
  }, [start]);

  // OS で「視差効果を減らす」を選んでいる人には、途中を見せず、記録の角度だけを出す（UI-10）
  useEffect(() => {
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    const apply = (): void => act((target) => target.setAnimated(!calm.matches));
    apply();
    calm.addEventListener('change', apply);
    return () => calm.removeEventListener('change', apply);
  }, [act]);

  return { player, settings, recent, teller, comparer, act, open, watch };
}

/** 図に見せる瞬間。変わるたびに、呼んだ部品だけを描き直す。 */
export const useShown = ({ player, watch }: Pick<PlayerHandle, 'player' | 'watch'>): Shown => useSyncExternalStore(watch, () => player.shown);
