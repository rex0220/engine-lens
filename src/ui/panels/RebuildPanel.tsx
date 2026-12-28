import { type FormEvent, useId } from 'react';
import { BUILD_KEYS, type BuildKey, type BuildSettings, canDivide, isSingleOnly, type NumberKey, SINGLE_ONLY, SLIPS } from '../../share/experiment';
import { LAYOUT_IDS } from '../../share/layout';
import { longestOf, nameSetting, rangeOf, readNumber, type Text, unitOf, writeNumber, writeSetting } from '../../text';
import type { ExperimentHandle } from '../hooks/use-experiment';
import type { PlayerHandle } from '../hooks/use-player';
import { Button } from './Button';

const STARTS = ['running', 'kick'] as const satisfies readonly BuildSettings['from'][];
const SUPPLIES = ['port', 'direct'] as const satisfies readonly BuildSettings['supply'][];
/** 選ぶ欄で決める値か。ほかは、数で書く */
const isChoice = (key: BuildKey): key is Exclude<BuildKey, NumberKey> => key === 'layout' || key === 'supply' || key === 'slip' || key === 'from';
const FIELD = 'rounded border border-line bg-raised px-1 leading-5 text-ink disabled:cursor-not-allowed disabled:text-faint';

interface NumberFieldProps {
  readonly name: NumberKey;
  readonly label: string;
  readonly value: string;
  /** 2 気筒以上なので、使えない */
  readonly isFixed: boolean;
  /** 書いてよい文字の数 */
  readonly longest: number;
  readonly onWrite: (text: string) => void;
  readonly text: Text;
}

/** 数を書く欄。範囲をいつも添え、外れたら、そのわけに替える。 */
function NumberField({ name, label, value, isFixed, longest, onWrite, text: { rebuild: t } }: NumberFieldProps) {
  const id = useId();
  const isWrong = readNumber(name, value) === null;
  const range = rangeOf(name);
  const note = isFixed ? t.singleOnly : t.range(...range);
  return (
    <div className="flex flex-wrap items-center gap-x-1.5">
      <label htmlFor={id} className="text-muted">
        {label}
      </label>
      <input
        id={id}
        type="text"
        disabled={isFixed}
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
        {isWrong ? t.wrong(...range) : note}
      </span>
    </div>
  );
}

interface ChoiceFieldProps<K extends string> {
  readonly label: string;
  readonly value: K;
  readonly choices: readonly K[];
  readonly names: Readonly<Record<K, string>>;
  /** 使えないときに、そのわけ */
  readonly note?: string | null;
  readonly onWrite: (choice: string) => void;
}

/** 決まったものから選ぶ欄。 */
function ChoiceField<K extends string>({ label, value, choices, names, note = null, onWrite }: ChoiceFieldProps<K>) {
  const id = useId();
  return (
    <div className="flex flex-wrap items-center gap-x-1.5">
      <label htmlFor={id} className="text-muted">
        {label}
      </label>
      <select
        id={id}
        value={value}
        disabled={note !== null}
        aria-describedby={note === null ? undefined : `${id}-note`}
        onChange={({ target }) => onWrite(target.value)}
        className={`${FIELD} max-w-full py-px`}
      >
        {choices.map((choice) => (
          <option key={choice} value={choice}>
            {names[choice]}
          </option>
        ))}
      </select>
      {note === null ? null : (
        <span id={`${id}-note`} className="text-faint">
          {note}
        </span>
      )}
    </div>
  );
}

type RebuildPanelProps = Pick<PlayerHandle, 'player' | 'settings'> & Pick<ExperimentHandle, 'sample' | 'drafts' | 'write' | 'rebuild'> & { readonly text: Text };

/** 組み替え（UI-08・UI-14・UI-18・UI-19、5.11・6.4・8.4・9.4）。押すまでは、何も変わらない。 */
export function RebuildPanel({ player: { motion }, settings: now, sample, drafts, write, rebuild, text }: RebuildPanelProps) {
  const { rebuild: t, settings: s } = text;
  const layout = (drafts.layout ?? now.layout) as BuildSettings['layout'];
  /** 2 気筒以上では使えない値か。書きかけは控えたまま、決まった値を見せる（2aB-05） */
  const isFixed = (key: BuildKey): key is keyof typeof SINGLE_ONLY => layout !== '1' && isSingleOnly(key);
  const writtenOf = (key: BuildKey): string => {
    if (isFixed(key)) return String(SINGLE_ONLY[key]);
    const value = now[key];
    return drafts[key] ?? (isChoice(key) ? String(value) : writeNumber(key, value as number));
  };
  /** 書いてある値。読めなければ null */
  const readOf = (key: BuildKey): string | number | null => {
    if (key === 'slip') return Number(writtenOf(key));
    return isChoice(key) ? writtenOf(key) : readNumber(key, writtenOf(key));
  };
  /** この実験にある値 */
  const keys = BUILD_KEYS.filter((key) => now[key] !== undefined);
  const values = keys.map((key) => [key, readOf(key)] as const);
  const canApply = motion !== 'skip' && values.some(([key, value]) => value !== now[key]) && values.every(([, value]) => value !== null);

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    // 使えない 2 つの値は、変わらなくても渡す。控えておいた書きかけを、ここで消すため
    if (canApply) rebuild(Object.fromEntries(values.filter(([key, value]) => value !== now[key] || isFixed(key))) as Partial<BuildSettings>);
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
        {keys.map((key) => {
          const common = { label: nameSetting(text, key, { ...now, layout }), onWrite: (written: string) => write(key, written) };
          if (key === 'layout') return canDivide(sample) ? <ChoiceField key={key} {...common} value={layout} choices={LAYOUT_IDS} names={s.layouts} /> : null;
          if (key === 'supply') return <ChoiceField key={key} {...common} value={writtenOf(key) as (typeof SUPPLIES)[number]} choices={SUPPLIES} names={s.supplies} />;
          if (key === 'slip') return <ChoiceField key={key} {...common} value={writtenOf(key)} choices={SLIPS.map(String)} names={Object.fromEntries(SLIPS.map((teeth) => [teeth, writeSetting(text, key, teeth)]))} />;
          if (key === 'from') {
            // ベルトのずれの実験は、始める所が違う（9.3）
            const names = now.slip === undefined ? s.fromChoices : { ...s.fromChoices, running: s.fromExhaust };
            return <ChoiceField key={key} {...common} value={writtenOf(key) as BuildSettings['from']} choices={STARTS} names={names} note={isFixed(key) ? t.singleOnly : null} />;
          }
          return <NumberField key={key} {...common} name={key} value={writtenOf(key)} isFixed={isFixed(key)} longest={longestOf(key, now[key] ?? 0)} text={text} />;
        })}
      </div>
    </form>
  );
}
