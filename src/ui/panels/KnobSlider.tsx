import { useRef } from 'react';
import { controlOf } from '../../engine';
import type { PlayerHandle } from '../hooks/use-player';
import type { KnobKey } from '../model/player';

interface KnobSliderProps extends Pick<PlayerHandle, 'player' | 'act'> {
  readonly name: KnobKey;
  readonly label: string;
  /** 重ねると出る説明 */
  readonly note?: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly disabled: boolean;
  readonly write: (value: number) => string;
}

/** 操作のつまみ（STP-07）。動かしている間は数字だけを変え、離したとき（キーなら少し待ってから）記録にする（5.5）。 */
export function KnobSlider({ player, act, name, label, note, min, max, step, disabled, write }: KnobSliderProps) {
  const isHeld = useRef(false);
  const { draft, record } = player;
  const value = draft?.key === name ? draft.value : Number(controlOf(record.state.controls, name));
  const release = (): void => {
    if (!isHeld.current) return;
    isHeld.current = false;
    act((p) => p.release());
  };
  return (
    <label title={note} className="flex flex-wrap items-center gap-1.5 text-[0.8125rem] whitespace-nowrap text-muted">
      {label}
      <input
        type="range"
        min={min}
        // つまみの範囲より大きい値で始まることがある（共有 URL など）
        max={Math.max(max, value)}
        step={step}
        value={value}
        disabled={disabled}
        aria-valuetext={write(value)}
        onPointerDown={() => void (isHeld.current = true)}
        onPointerUp={release}
        onPointerCancel={release}
        onChange={({ target }) => act((p) => p.adjust(name, Number(target.value), isHeld.current))}
        className="w-20 accent-accent disabled:cursor-not-allowed disabled:opacity-50"
      />
      {/* 桁が変わっても、隣がずれない幅。進角は短い（-19°） */}
      <span aria-hidden="true" className={`${name === 'advance' ? 'min-w-9' : 'min-w-13'} font-mono text-ink tabular-nums`}>
        {write(value)}
      </span>
    </label>
  );
}
