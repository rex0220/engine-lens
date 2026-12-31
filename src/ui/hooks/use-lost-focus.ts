import { type HTMLAttributes, useEffect, useRef } from 'react';

type Watching = Pick<HTMLAttributes<HTMLElement>, 'onFocusCapture' | 'onBlurCapture'>;
/**
 * 中にあったフォーカスが、描き直しで消えるか、押せなくなったら、`go` で移す（docs/architecture.md 11.5）。
 * 移さないと、フォーカスがページの外へ出て、続けて押した ⌘Z も効かなくなる（3bD-03）。戻り値は、見張る枠に付ける。
 */
export function useLostFocus(go: (() => void) | undefined): Watching {
  const isInside = useRef(false);
  useEffect(() => {
    const at = document.activeElement;
    // 押せなくなったものからは、ブラウザーが、この後にフォーカスを外す
    if (!isInside.current || (at !== document.body && at?.matches(':disabled') !== true)) return;
    isInside.current = false;
    go?.();
  });
  return {
    onFocusCapture: () => {
      isInside.current = true;
    },
    // 描き直しで消えたときは、呼ばれない
    onBlurCapture: () => {
      isInside.current = false;
    },
  };
}
