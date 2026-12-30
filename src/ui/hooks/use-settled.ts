import { useEffect, useState } from 'react';

/** `wait` ミリ秒の間、変わらなかった値。読み上げを、打つたびに繰り返さないため（BLD-10） */
export function useSettled<T>(value: T, wait: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), wait);
    return () => clearTimeout(timer);
  }, [value, wait]);
  return settled;
}
