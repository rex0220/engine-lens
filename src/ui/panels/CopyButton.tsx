import { type RefObject, useEffect, useRef, useState } from 'react';
import type { Text } from '../../text';
import type { ExperimentHandle } from '../hooks/use-experiment';

/** 「コピーしました」を出しておく時間（ミリ秒） */
const NOTICE = 5000;

const Icon = ({ path }: { readonly path: string }) => (
  <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4 fill-none stroke-current stroke-[1.6]" strokeLinecap="round" strokeLinejoin="round">
    <path d={path} />
  </svg>
);
const LINK = 'M6.7 9.3a2.6 2.6 0 0 0 3.7 0l2.4-2.4a2.6 2.6 0 0 0-3.7-3.7l-1 1M9.3 6.7a2.6 2.6 0 0 0-3.7 0L3.2 9.1a2.6 2.6 0 0 0 3.7 3.7l1-1';
const CHECK = 'M3 8.5l3.3 3.3L13 5';

interface CopyButtonProps extends Pick<ExperimentHandle, 'addressNow' | 'tell'> {
  readonly disabled: boolean;
  readonly text: Text;
  readonly ref: RefObject<HTMLButtonElement | null>;
}

/** 「URL をコピー」（SHR-01）。できなかったときは、知らせに出す。 */
export function CopyButton({ addressNow, tell, disabled, text, ref }: CopyButtonProps) {
  const { share: t } = text;
  /** コピーできたときの番号。知らせていなければ 0 */
  const [copied, setCopied] = useState(0);
  /** コピーを頼んだ回数。前に頼んだものが後から終わっても、結果を上書きしない */
  const asked = useRef(0);
  useEffect(() => {
    if (copied === 0) return;
    const timer = setTimeout(() => setCopied(0), NOTICE);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async (): Promise<void> => {
    const turn = (asked.current += 1);
    const address = addressNow();
    let isCopied = address !== null;
    try {
      if (address !== null) await navigator.clipboard.writeText(address);
    } catch {
      isCopied = false; // 許されていないか、https でない
    }
    if (turn !== asked.current) return;
    setCopied(isCopied ? turn : 0);
    tell(isCopied ? null : address === null ? { kind: 'too-far' } : { kind: 'manual', address });
  };

  const isDone = copied !== 0;
  return (
    <>
      <button
        ref={ref}
        type="button"
        aria-label={t.copy}
        title={t.copyNote}
        disabled={disabled}
        onClick={() => void copy()}
        className={`rounded border border-line px-1.5 py-0.5 text-[0.8125rem] leading-5 font-semibold whitespace-nowrap enabled:hover:bg-raised disabled:cursor-not-allowed disabled:text-faint ${isDone ? 'text-ok' : 'text-ink'}`}
      >
        {/* 狭い窓では、題名の行を 1 行に収めるため、印だけにする */}
        <span className="flex h-5 items-center min-[32rem]:hidden">
          <Icon path={isDone ? CHECK : LINK} />
        </span>
        {/* 2 つの文字を重ねて、長いほうの幅にそろえる。替えても、隣がずれない */}
        <span aria-hidden="true" className="grid text-center max-[32rem]:hidden">
          <span className={`[grid-area:1/1] ${isDone ? 'invisible' : ''}`}>{t.copy}</span>
          <span className={`[grid-area:1/1] ${isDone ? '' : 'invisible'}`}>{t.copied}</span>
        </span>
      </button>
      <span role="status" className="sr-only">
        {isDone ? t.copied : ''}
      </span>
    </>
  );
}
