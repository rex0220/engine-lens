import { useRef } from 'react';
import type { Fields } from '../../engine';
import type { Origin } from '../../share/experiment';
import { type Difference, formOf } from '../../share/fields';
import type { PlayerHandle } from '../hooks/use-player';
import { definitionOf } from '../model/edit';
import { type OwnChange, ownChangesFrom } from '../model/own-changes';
import { ChangesRow, RestoreButton } from './ChangesPanel';
import { differenceName, fullText, valueText, type Words } from './words';

interface OwnChangesProps extends Pick<PlayerHandle, 'player' | 'act'> {
  readonly origin: Origin;
  /** 「作る」の欄へ移って戻す。作りかけが、動いているエンジンと違うなら null（P52） */
  readonly onRestore: ((difference: Difference) => void) | null;
  readonly words: Words;
}
/** 自分のエンジンの、写した元と違う値（UI-08・BLD-06、11.6）。操作の値はその場で戻し、定義の値は「作る」で戻す。 */
export function OwnChanges({ player, act, origin, onRestore, words }: OwnChangesProps) {
  const row = useRef<HTMLElement>(null);
  const { t: { ownChanges: own }, text } = words;
  const { changes: t, settings: s } = text;
  const { engine, record, motion } = player;
  const was = definitionOf(origin);
  const is = engine.definition as unknown as Fields;
  const [before, now] = [formOf(was), formOf(is)];
  const isOtherShape = before.isRotary !== now.isRotary;

  const draw = (change: OwnChange) => {
    if (change.kind === 'definition') {
      const { difference, isStart, canRestore } = change;
      const { field, form } = difference;
      const base = differenceName(words, difference, isOtherShape);
      const name = isStart ? s.start(base) : base;
      // いまの値が無ければ、写した元のほうに単位を付ける
      const write = difference.now === undefined ? fullText : valueText;
      return (
        <span key={`${field.place} ${form.isRotary}`} data-change={field.place}>
          {name} <b className="font-semibold text-changed">{fullText(words, field, difference.now, is)}</b>
          {t.standard(write(words, field, difference.before, was))} {onRestore !== null && canRestore ? <RestoreButton label={own.restore} name={t.action(own.restore, name)} onClick={() => onRestore(difference)} /> : null}
        </span>
      );
    }
    const { field } = change;
    const name = differenceName(words, { field, form: now, cylinder: null }, false);
    return (
      <span key={field.place} data-change={field.place}>
        {name} <b className="font-semibold text-changed">{fullText(words, field, change.now, is)}</b>
        {change.kind === 'other' ? (
          own.instead(differenceName(words, { field: change.instead.field, form: before, cylinder: null }, false), fullText(words, change.instead.field, change.instead.before, was))
        ) : (
          <>
            {t.standard(valueText(words, field, change.before, was))}{' '}
            <RestoreButton
              label={t.restore}
              name={t.action(t.restore, name)}
              disabled={motion === 'skip'}
              onClick={() => {
                act((p) => p.control({ [change.key]: change.before }));
                row.current?.focus();
              }}
            />
          </>
        )}
      </span>
    );
  };
  return (
    <ChangesRow ref={row} text={text}>
      {ownChangesFrom(was, is, record.state.controls).map(draw)}
    </ChangesRow>
  );
}
