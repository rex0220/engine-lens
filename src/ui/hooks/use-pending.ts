import { useEffect } from 'react';

/** 書きかけの文字がある間だけ、そのことを知らせる。欄が消えたときも、書きかけは無くなったことにする。`tell` は、描くたびに変わらない関数にする */
export function usePending(isPending: boolean, tell: (isPending: boolean) => void): void {
  useEffect(() => {
    if (!isPending) return;
    tell(true);
    return () => tell(false);
  }, [isPending, tell]);
}
