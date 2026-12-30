import type { ReactNode, Ref } from 'react';

const TONES = {
  usual: 'border-line text-ink enabled:hover:bg-raised',
  run: 'border-ok text-ok enabled:hover:bg-ok/15',
} as const;

interface ButtonProps {
  /** 送るボタンなら省く */
  readonly onClick?: () => void;
  /** 欄に書いた値を送るボタンか */
  readonly isSubmit?: boolean;
  readonly disabled?: boolean;
  /** 目立たせる操作（Run） */
  readonly tone?: keyof typeof TONES;
  /** 重ねると出す説明。名前だけでは働きが分かりにくいときに付ける */
  readonly note?: string;
  /** 読み上げで添える、ほかの文の ID */
  readonly describedBy?: string;
  readonly className?: string;
  readonly ref?: Ref<HTMLButtonElement>;
  readonly children: ReactNode;
}

/** 操作のボタン。形は Z80 Lens にそろえる（UI-10）。 */
export function Button({ onClick, isSubmit = false, disabled = false, tone = 'usual', note, describedBy, className = '', ref, children }: ButtonProps) {
  return (
    <button
      ref={ref}
      type={isSubmit ? 'submit' : 'button'}
      onClick={onClick}
      disabled={disabled}
      title={note}
      aria-describedby={describedBy}
      className={`rounded border px-2.5 py-1 text-sm font-semibold whitespace-nowrap max-md:px-2 disabled:cursor-not-allowed disabled:border-line disabled:text-faint ${TONES[tone]} ${className}`}
    >
      {children}
    </button>
  );
}

interface Choice<T> {
  readonly key: T;
  readonly label: string;
  /** 重ねると出す説明 */
  readonly note?: string;
  readonly disabled?: boolean;
  /** 読み上げの名前。省くと `label` */
  readonly name?: string;
  /** 読み上げの名前の言語 */
  readonly lang?: string;
}

interface SegmentsProps<T> {
  readonly label: string;
  readonly choices: readonly Choice<T>[];
  /** 選んで切り替える列なら、いま選んであるもの。押して動かすだけの列なら省く */
  readonly current?: T;
  readonly onChoose: (key: T) => void;
  /** パネルの中に置く、低い列か */
  readonly isCompact?: boolean;
  /** 狭い窓で、左右の余白を詰めるか。題名の行を 1 行に収めるため */
  readonly isTight?: boolean;
  /** 高さは変えずに、文字と左右の余白を詰めるか。4 つ並べても、操作の欄の段を増やさないため（7.5） */
  readonly isDense?: boolean;
  /** `isDense` より、さらに左右の余白を詰めるか。英語の「Backfire」「Collision」が長く、幅 1200 と 768 の窓で、段が増えるため（8.5・9.5） */
  readonly isDenser?: boolean;
}

/** 区切り線でつないだ、1 列のボタン。 */
export function Segments<T extends string | number>({ label, choices, current, onChoose, isCompact = false, isTight = false, isDense = false, isDenser = false }: SegmentsProps<T>) {
  return (
    <div role="group" aria-label={label} className="flex max-w-full flex-wrap overflow-hidden rounded border border-line">
      {choices.map(({ key, label: text, note, disabled = false, name, lang }) => (
        <button
          key={key}
          type="button"
          disabled={disabled}
          title={note}
          aria-label={name}
          lang={lang}
          aria-pressed={current === undefined ? undefined : key === current}
          onClick={() => onChoose(key)}
          className={`border-line ${isDense ? (isDenser ? 'px-[0.21875rem]' : 'px-[0.3125rem]') : 'px-2'} ${isTight ? 'max-[32rem]:px-1.5' : ''} ${isCompact ? 'text-[0.8125rem] leading-5.5' : isDense ? 'py-1 text-[0.8125rem] leading-5' : 'py-1 text-sm'} font-semibold whitespace-nowrap not-first:border-l focus-visible:-outline-offset-2 disabled:cursor-not-allowed disabled:text-faint ${
            key === current ? 'bg-here/20 text-here underline underline-offset-4' : 'text-ink enabled:hover:bg-raised'
          }`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
