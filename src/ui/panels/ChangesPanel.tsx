import { useRef } from 'react';
import { type Change, changesFrom, standardFor, weightsFor } from '../../share/experiment';
import { isSameShape } from '../../share/layout';
import { nameSetting, type Text, writeSetting } from '../../text';
import type { ExperimentHandle } from '../hooks/use-experiment';
import type { PlayerHandle } from '../hooks/use-player';

interface ChangesPanelProps extends Pick<PlayerHandle, 'player' | 'settings' | 'act'>, Pick<ExperimentHandle, 'rebuild' | 'origin'> {
  readonly text: Text;
}

/** 標準と違う値と、1 つずつ戻すボタン（UI-08）。違う値が無くても、場所を取っておく。 */
export function ChangesPanel({ player, settings, act, rebuild, origin, text }: ChangesPanelProps) {
  const row = useRef<HTMLElement>(null);
  const { changes: t, settings: s } = text;
  const { record, motion } = player;
  const { controls } = record.state;
  const values = { ...settings, ...controls };
  const standard = standardFor(settings);
  const changes = changesFrom(settings, controls);

  const restore = ({ kind, key }: Change): void => {
    // 操作の値は、いまの値を引き継ぐ。初めの値だけが違うときは、組み替えるだけで標準に戻る
    if (kind === 'control') act((p) => p.control({ [key]: standard[key] }));
    else {
      // ロータリーからピストンへ戻すときは、質量とおもりも、ピストンの標準にする（AD-57）
      const replaced = key === 'layout' && !isSameShape(settings.layout, standard.layout) ? weightsFor(standard.layout) : {};
      rebuild(kind === 'setting' ? { [key]: standard[key], ...replaced } : {});
    }
    row.current?.focus(); // 押したボタンは消えるので、行にフォーカスを残す
  };
  return (
    <section ref={row} tabIndex={-1} aria-label={t.title} className="changes scroll-pane flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[0.8125rem] leading-6 text-muted">
      <h2>
        {t.title}: {changes.length === 0 ? <span className="text-faint">{t.none}</span> : null}
      </h2>
      {changes.map((change) => {
        const { kind, key } = change;
        const own = nameSetting(text, key, settings);
        const name = kind === 'start' ? s.start(own) : own;
        const value = kind === 'start' ? settings[key] : values[key];
        const label = kind === 'control' ? t.restore : t.restart;
        return (
          <span key={key} data-change={key}>
            {name} <b className="font-semibold text-changed">{writeSetting(text, key, value)}</b>
            {t.standard(writeSetting(text, key, standard[key], true))}{' '}
            {/* 自分のエンジンの、組み替える値は、「作る」で戻す */}
            {origin !== null && kind !== 'control' ? null : (
              <button
                type="button"
                disabled={motion === 'skip'}
                aria-label={t.action(label, name)}
                onClick={() => restore(change)}
                className="rounded border border-line px-1.5 leading-5 font-semibold whitespace-nowrap text-ink enabled:hover:bg-raised disabled:cursor-not-allowed disabled:text-faint"
              >
                {label}
              </button>
            )}
          </span>
        );
      })}
    </section>
  );
}
