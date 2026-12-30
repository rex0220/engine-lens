import { useCallback, useEffect, useReducer, useRef } from 'react';

/**
 * 次に描いた後に、1 回だけ行う仕事。これから描く所へ、フォーカスを移すときに使う（docs/architecture.md 11.5）。
 * 渡し直すと、まだ行っていないものは捨てる。
 */
export function useLater(): (job: () => void) => void {
  const [, draw] = useReducer((count: number) => count + 1, 0);
  const waiting = useRef<(() => void) | null>(null);
  useEffect(() => {
    const { current: job } = waiting;
    waiting.current = null;
    job?.();
  });
  return useCallback((job) => {
    waiting.current = job;
    draw();
  }, []);
}
