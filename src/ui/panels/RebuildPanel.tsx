import { type FormEvent, useId } from 'react';
import { BUILD_KEYS, type BuildKey, type BuildSettings, type NumberKey, settingsOf } from '../../share/experiment';
import { longestOf, rangeOf, readNumber, type Text, unitOf, writeNumber } from '../../text';
import type { ExperimentHandle } from '../hooks/use-experiment';
import type { PlayerHandle } from '../hooks/use-player';
import { Button } from './Button';

const STARTS = ['running', 'kick'] as const satisfies readonly BuildSettings['from'][];
const FIELD = 'rounded border border-line bg-raised px-1 leading-5 text-ink';

interface NumberFieldProps {
  readonly name: NumberKey;
  readonly value: string;
  /** 書いてよい文字の数 */
  readonly longest: number;
  readonly onWrite: (text: string) => void;
  readonly text: Text;
}

/** 数を書く欄。範囲をいつも添え、外れたら、そのわけに替える。 */
function NumberField({ name, value, longest, onWrite, text: { rebuild: t, settings: s } }: NumberFieldProps) {
  const id = useId();
  const isWrong = readNumber(name, value) === null;
  const range = rangeOf(name);
  return (
    <div className="flex flex-wrap items-center gap-x-1.5">
      <label htmlFor={id} className="text-muted">
        {s.names[name]}
      </label>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        maxLength={longest}
        value={value}
        aria-invalid={isWrong}
        aria-describedby={`${id}-range`}
        onChange={({ target }) => onWrite(target.value)}
        className={`${FIELD} w-20 text-right font-mono tabular-nums ${isWrong ? 'border-error' : ''}`}
      />
      <span className="text-muted">{unitOf(name)}</span>
      <span id={`${id}-range`} className={isWrong ? 'font-semibold text-changed' : 'text-faint'}>
        {isWrong ? t.wrong(...range) : t.range(...range)}
      </span>
    </div>
  );
}

type RebuildPanelProps = Pick<PlayerHandle, 'player'> & Pick<ExperimentHandle, 'drafts' | 'write' | 'rebuild'> & { readonly text: Text };

/** 組み替え（UI-08、5.11）。押すまでは、何も変わらない。 */
export function RebuildPanel({ player: { engine, motion }, drafts, write, rebuild, text }: RebuildPanelProps) {
  const { rebuild: t, settings: s } = text;
  const id = useId();
  const now = settingsOf(engine.definition);
  const writtenOf = (key: BuildKey): string => drafts[key] ?? (key === 'from' ? now.from : writeNumber(key, now[key]));
  /** 書いてある値。読めなければ null */
  const values = BUILD_KEYS.map((key) => [key, key === 'from' ? writtenOf(key) : readNumber(key, writtenOf(key))] as const);
  const changes = values.filter(([key, value]) => value !== now[key]);
  const canApply = motion !== 'skip' && changes.length > 0 && changes.every(([, value]) => value !== null);

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (canApply) rebuild(Object.fromEntries(changes) as Partial<BuildSettings>);
  };
  return (
    <form onSubmit={submit} className="text-xs">
      <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1">
        <Button isSubmit disabled={!canApply} className="py-0.5">
          {t.apply}
        </Button>
        <p className="min-w-0 flex-[1_1_14rem] text-muted">{t.note}</p>
      </div>
      <div className="fields">
        {BUILD_KEYS.map((key) =>
          key === 'from' ? (
            <div key={key} className="flex flex-wrap items-center gap-x-1.5">
              <label htmlFor={id} className="text-muted">
                {s.names.from}
              </label>
              <select id={id} value={writtenOf(key)} onChange={({ target }) => write(key, target.value)} className={`${FIELD} max-w-full py-px`}>
                {STARTS.map((from) => (
                  <option key={from} value={from}>
                    {s.fromChoices[from]}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <NumberField key={key} name={key} value={writtenOf(key)} longest={longestOf(key, now[key])} onWrite={(written) => write(key, written)} text={text} />
          ),
        )}
      </div>
    </form>
  );
}
