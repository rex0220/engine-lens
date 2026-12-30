import { type ReactNode, type Ref, useRef } from 'react';
import { type Change, changesFrom, standardFor, weightsFor } from '../../share/experiment';
import { isSameShape } from '../../share/layout';
import { nameSetting, type Text, writeSetting } from '../../text';
import type { ExperimentHandle } from '../hooks/use-experiment';
import type { PlayerHandle } from '../hooks/use-player';

interface ChangesRowProps {
  /** 押したボタンは消えるので、行にフォーカスを残す */
  readonly ref: Ref<HTMLElement>;
  readonly text: Text;
  readonly children: readonly ReactNode[];
}
/** 違う値の行。違う値が無くても、場所を取っておく */
export const ChangesRow = ({ ref, text: { changes: t }, children }: ChangesRowProps) => (
  <section ref={ref} tabIndex={-1} aria-label={t.title} className="changes scroll-pane flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[0.8125rem] leading-6 text-muted">
    <h2>
      {t.title}: {children.length === 0 ? <span className="text-faint">{t.none}</span> : null}
    </h2>
    {children}
  </section>
);
interface RestoreButtonProps {
  readonly label: string;
  /** 読み上げの名前 */
  readonly name: string;
  readonly disabled?: boolean;
  readonly onClick: () => void;
}
export const RestoreButton = ({ label, name, disabled = false, onClick }: RestoreButtonProps) => (
  <button
    type="button"
    disabled={disabled}
    aria-label={name}
    onClick={onClick}
    className="rounded border border-line px-1.5 leading-5 font-semibold whitespace-nowrap text-ink enabled:hover:bg-raised disabled:cursor-not-allowed disabled:text-faint"
  >
    {label}
  </button>
);

interface ChangesPanelProps extends Pick<PlayerHandle, 'player' | 'settings' | 'act'>, Pick<ExperimentHandle, 'rebuild'> {
  readonly text: Text;
}
/** 標準と違う値と、1 つずつ戻すボタン（UI-08）。 */
export function ChangesPanel({ player, settings, act, rebuild, text }: ChangesPanelProps) {
  const row = useRef<HTMLElement>(null);
  const { changes: t, settings: s } = text;
  const { record, motion } = player;
  const { controls } = record.state;
  const values = { ...settings, ...controls };
  const standard = standardFor(settings);

  const restore = ({ kind, key }: Change): void => {
    // 操作の値は、いまの値を引き継ぐ。初めの値だけが違うときは、組み替えるだけで標準に戻る
    if (kind === 'control') act((p) => p.control({ [key]: standard[key] }));
    else {
      // ロータリーからピストンへ戻すときは、質量とおもりも、ピストンの標準にする（AD-57）
      const replaced = key === 'layout' && !isSameShape(settings.layout, standard.layout) ? weightsFor(standard.layout) : {};
      rebuild(kind === 'setting' ? { [key]: standard[key], ...replaced } : {});
    }
    row.current?.focus();
  };
  return (
    <ChangesRow ref={row} text={text}>
      {changesFrom(settings, controls).map((change) => {
        const { kind, key } = change;
        const own = nameSetting(text, key, settings);
        const name = kind === 'start' ? s.start(own) : own;
        const value = kind === 'start' ? settings[key] : values[key];
        const label = kind === 'control' ? t.restore : t.restart;
        return (
          <span key={key} data-change={key}>
            {name} <b className="font-semibold text-changed">{writeSetting(text, key, value)}</b>
            {t.standard(writeSetting(text, key, standard[key], true))} <RestoreButton label={label} name={t.action(label, name)} disabled={motion === 'skip'} onClick={() => restore(change)} />
          </span>
        );
      })}
    </ChangesRow>
  );
}
