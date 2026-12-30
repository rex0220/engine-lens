import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { type Fields, type Limit, limitsOf, isFields, MAX_LETTERS } from '../../engine';
import { SINGLE_ONLY } from '../../share/experiment';
import { type Difference, differencesOf, type Field, formOf, isFixed, type Part, type Place, valueOf } from '../../share/fields';
import { isFuelWhole, isWhole } from '../../share/change';
import { entryText, namePart, rangeText, readEntry, unitAt } from '../../text';
import { usePending } from '../hooks/use-pending';
import { isWholeChange } from '../model/draft';
import { isUneven, type OptionalKey, type Readable, writtenAt } from '../model/edit';
import { choicesOf, fieldId, labelOf, PART_ID, switchId, valueText, type Words } from './words';

// 「作る」の、選んだ部品の欄（BLD-02、UI-08、docs/architecture.md 11.3・11.5）。

const INPUT = 'rounded border bg-raised px-1 leading-5 text-ink disabled:cursor-not-allowed disabled:text-faint';
const edge = (isWrong: boolean): string => (isWrong ? 'border-error' : 'border-line');
/** 選ぶ欄に出す、書けない値の長さの上限（文字） */
const LONGEST = 40;

/** 欄の書き換えに要るもの */
export interface Editing {
  readonly readable: Readable;
  /** 写した元の定義 */
  readonly origin: Fields;
  readonly isEach: boolean;
  /** 検査で、その欄に誤りがあるか */
  readonly isWrong: (field: Field, cylinder: number | null) => boolean;
  /** 値を書く。`written` は、JSON に書く文字。`isWhole` は、貼り付けのように、それだけで 1 回の変更か */
  readonly onWrite: (field: Field, cylinder: number | null, written: string, isWhole: boolean) => void;
  /** 気筒の並びか燃料を替える */
  readonly onReplace: (field: Field, value: string) => void;
  /** 「計算する」の入り切り */
  readonly onSwitch: (name: OptionalKey, isOn: boolean) => void;
  readonly onRestore: (difference: Difference) => void;
  readonly onSizing: (isEach: boolean) => void;
  /** 書きかけの文字があるか。描くたびに変わらない関数にする */
  readonly onPending: (isPending: boolean) => void;
  /** 書きかけの文字を捨てた。`value` は、欄に戻した文字 */
  readonly onDrop: (field: Field, cylinder: number | null, value: string) => void;
  readonly onLeave: () => void;
  readonly words: Words;
}
/** 欄 1 つ。`cylinder` は、気筒の ID なら、何番目か */
interface Seat {
  readonly field: Field;
  readonly cylinder: number | null;
  readonly editing: Editing;
}

interface TypedInputProps extends Seat {
  readonly written: string;
  readonly isDisabled: boolean;
}
/** 打つ欄。書けるようになった文字だけを JSON に書き、途中のもの（空、`-`、`0.`、日本語の変換中）は、欄にだけ残す。離れたら、JSON の値に戻す */
function TypedInput({ field, cylinder, editing, written, isDisabled }: TypedInputProps) {
  const { readable: { json }, isWrong, onWrite, onPending, onDrop, onLeave } = editing;
  /** 打っている文字と、そのとき JSON に書いてあった文字と、まだ書けない途中のものか。「元に戻す」などで JSON のほうが変わったら、打った文字は捨てる */
  const [typed, setTyped] = useState<{ readonly text: string; readonly over: string; readonly state: 'written' | 'composing' | 'unread' } | null>(null);
  const { kind, place } = field;
  const isText = kind === 'text' || kind === 'ids';
  const id = fieldId(place, cylinder);
  const current = typed !== null && typed.over === written ? typed : null;
  const isUnfinished = current !== null && current.state !== 'written';
  const isMarked = isWrong(field, cylinder) || current?.state === 'unread';
  usePending(isUnfinished, onPending);
  const usual = entryText(kind, valueOf(json, field, cylinder ?? 0), written);
  const shown = current === null ? usual : current.text;
  const take = (text: string, isComposing: boolean, isWhole: boolean): void => {
    const value = isComposing ? null : readEntry(kind, text);
    setTyped({ text, over: value ?? written, state: isComposing ? 'composing' : value === null ? 'unread' : 'written' });
    // 同じ値でも書く。気筒で値が違えば、そろう。何も変わらなければ、履歴は増えない（model/draft.ts）
    if (value !== null) onWrite(field, cylinder, value, isWhole);
  };
  const size: CSSProperties = place === 'name' ? {} : { width: `calc(${Math.max([...shown].length, 6)}ch + 0.75rem)` };
  return (
    <input
      id={id}
      type="text"
      inputMode={isText ? undefined : 'decimal'}
      autoComplete="off"
      spellCheck={false}
      value={shown}
      disabled={isDisabled}
      aria-invalid={isMarked}
      aria-describedby={`${id}-range`}
      onChange={({ target, nativeEvent }) => {
        const { isComposing, inputType } = nativeEvent as InputEvent;
        take(target.value, isComposing, isWholeChange(inputType));
      }}
      onCompositionEnd={({ currentTarget }) => take(currentTarget.value, false, false)}
      onBlur={() => {
        setTyped(null);
        onLeave();
        if (isUnfinished) onDrop(field, cylinder, usual);
      }}
      style={size}
      className={`${INPUT} ${edge(isMarked)} ${place === 'name' ? 'min-w-0 flex-[1_1_12rem]' : `max-w-full font-mono ${isText ? '' : 'text-right tabular-nums'}`}`}
    />
  );
}

interface ChoiceProps extends Seat {
  readonly written: string;
  readonly isDisabled: boolean;
}
/** 決まったものから選ぶ欄。書いてある値が選べないものなら、その文字のまま見せる。並びと燃料は、壊れた部品があれば「選んでください」にし、選ぶと、部品を作る（11.4） */
function Choice({ field, cylinder, editing, written, isDisabled }: ChoiceProps) {
  const { readable: { json }, isWrong, onWrite, onReplace, words } = editing;
  const { place, kind } = field;
  const isReplacing = place === 'layout' || place === 'fuel';
  const isBroken = (place === 'layout' && !isWhole(json)) || (place === 'fuel' && !isFuelWhole(json));
  const id = fieldId(place, cylinder);
  const choices = choicesOf(words, field, json);
  const value = valueOf(json, field);
  const isChosen = !isBroken && typeof value === (kind === 'switch' ? 'boolean' : 'string');
  const known = isChosen ? choices.find(([key]) => key === String(value)) : undefined;
  const odd = written === '' || isBroken ? words.t.entry.choose : written.length > LONGEST ? `${written.slice(0, LONGEST)}…` : written;
  const isMarked = known === undefined || isWrong(field, cylinder);
  return (
    <select
      id={id}
      value={known?.[0] ?? ''}
      disabled={isDisabled}
      aria-invalid={isMarked}
      aria-describedby={`${id}-range`}
      onChange={({ target }) => (isReplacing ? onReplace(field, target.value) : onWrite(field, cylinder, kind === 'switch' ? target.value : JSON.stringify(target.value), true))}
      className={`${INPUT} ${edge(isMarked)} max-w-full min-w-0 py-px`}
    >
      {known === undefined ? (
        <option value="" disabled>
          {odd}
        </option>
      ) : null}
      {choices.map(([key, name]) => (
        <option key={key} value={key}>
          {name}
        </option>
      ))}
    </select>
  );
}

/** 写した元の値と、「戻す」（3bB-03）。`shown` は、写した元の値 */
function OriginNote({ difference, name, shown, editing: { onRestore, words: { t: { entry: t } } } }: { readonly difference: Difference; readonly name: string; readonly shown: string; readonly editing: Editing }) {
  return (
    <span className="text-changed">
      {t.origin(shown)}{' '}
      {difference.canRestore ? (
        <button type="button" aria-label={t.restoreOf(name, shown)} onClick={() => onRestore(difference)} className="rounded border border-line px-1.5 leading-4 font-semibold whitespace-nowrap text-ink hover:bg-raised">
          {t.restore}
        </button>
      ) : null}
    </span>
  );
}

interface FieldRowProps extends Seat {
  readonly limit: Limit | undefined;
  readonly difference: Difference | undefined;
}
/** 欄の 1 行。名前、入力、単位、範囲、写した元の値 */
function FieldRow({ field, cylinder, editing, limit, difference }: FieldRowProps) {
  const { readable, words } = editing;
  const { json } = readable;
  const { t } = words;
  const { place, kind } = field;
  const id = fieldId(place, cylinder);
  const label = labelOf(words, field, json, cylinder);
  const written = writtenAt(readable, field, cylinder ?? 0) ?? '';
  /** 値が 1 つに決まる欄（DEF-11）。違う値が書いてあれば、直せるようにする */
  const isDisabled = isFixed(json, field) && valueOf(json, field) === (place === 'balancer.shaft' ? SINGLE_ONLY.shaft : SINGLE_ONLY.from);
  const isTyped = kind === 'text' || kind === 'ids' || kind === 'number' || kind === 'share';
  const common = { field, cylinder, editing, written, isDisabled };
  return (
    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
      <label htmlFor={id} className="text-muted">
        {label}
      </label>
      {isTyped ? <TypedInput {...common} /> : <Choice {...common} />}
      {unitAt(t, place) === '' ? null : <span className="text-muted">{unitAt(t, place)}</span>}
      {isUneven(readable, field) ? <span className="font-semibold whitespace-nowrap text-changed">{t.entry.uneven}</span> : null}
      <span id={`${id}-range`} className="text-faint">
        {rangeText(t, json, field, limit, kind === 'ids' ? MAX_LETTERS.id : MAX_LETTERS.name)}
      </span>
      {/* 名前はいつも違い、増えた気筒の ID には写した元が無いので、書かない */}
      {difference === undefined || place === 'name' || (kind === 'ids' && difference.before === undefined) ? null : <OriginNote difference={difference} name={label} shown={valueText(words, field, difference.before, json)} editing={editing} />}
    </div>
  );
}

/** 並びを替えるときの、大きさの選び方（AD-62）。選び直しただけでは、いまの値は変わらない */
function Sizing({ isEach, onSizing, words: { t: { entry: { sizing: t } } } }: Pick<Editing, 'isEach' | 'onSizing' | 'words'>) {
  return (
    <label className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-muted">
      {t.title}
      <select value={isEach ? 'each' : 'whole'} onChange={({ target }) => onSizing(target.value === 'each')} className={`${INPUT} max-w-full min-w-0 border-line py-px`}>
        {(['each', 'whole'] as const).map((key) => (
          <option key={key} value={key}>
            {t[key]}
          </option>
        ))}
      </select>
    </label>
  );
}

interface OptionalProps {
  readonly name: OptionalKey;
  readonly differences: readonly Difference[];
  readonly editing: Editing;
  /** 計算するときの、値の欄 */
  readonly children: ReactNode;
}
/** 書かなくてもよい計算の入り切り（オクタン価、ベルト）。写した元と、入り切りが違えば、ここに出す */
function Optional({ name, differences, editing, children }: OptionalProps) {
  const { readable: { json }, onSwitch, words } = editing;
  const isOn = json[name] !== undefined;
  const id = switchId(name);
  const [first] = differences;
  const shown = differences.map(({ field, before }) => (before === undefined ? valueText(words, field, before, json) : `${labelOf(words, field, json, null)} ${valueText(words, field, before, json)}`));
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
        <label className="flex items-center gap-1.5 text-muted">
          <input id={id} type="checkbox" checked={isOn} onChange={({ target }) => onSwitch(name, target.checked)} className="size-4 accent-accent" />
          {words.t.entry.calculates[name]}
        </label>
        {first === undefined ? null : <OriginNote difference={first} name={labelOf(words, first.field, json, null)} shown={first.before === undefined ? (shown[0] ?? '') : words.t.entry.list(shown)} editing={editing} />}
      </div>
      {isOn ? children : null}
    </>
  );
}

const OPTIONALS: readonly OptionalKey[] = ['octane', 'belt'];

/** 選んだ部品の欄 */
export function PartFields({ part, editing }: { readonly part: Part; readonly editing: Editing }) {
  const { readable, origin, isEach, onSizing, words } = editing;
  const { json } = readable;
  const { t } = words;
  const { format, version } = json;
  const limits = useMemo(() => limitsOf(json), [json]);
  const differences = useMemo(() => differencesOf(origin, json), [origin, json]);
  const list = useRef<HTMLDivElement>(null);
  const isInside = useRef(false);
  // 「元に戻す」などで、フォーカスのあった欄が消えたら、部品のまとまりへ移す
  useEffect(() => {
    if (!isInside.current || document.activeElement !== document.body) return;
    isInside.current = false;
    list.current?.focus();
  }, [json]);

  const form = formOf(json);
  /** いまの定義にある欄の違い。いまは無い欄と、場所が同じでも別のもの（軽油にした後の、点火の進角）は、出さない */
  const differenceAt = (place: Place, cylinder: number | null): Difference | undefined =>
    differences.find((each) => each.field.place === place && each.cylinder === cylinder && each.form.isRotary === form.isRotary && each.form.fuel === form.fuel);
  const row = (field: Field, cylinder: number | null = null) => <FieldRow key={fieldId(field.place, cylinder)} field={field} cylinder={cylinder} editing={editing} limit={limits.get(field.place)} difference={differenceAt(field.place, field.kind === 'ids' ? (cylinder ?? 0) : null)} />;
  const rowsOf = (field: Field) => {
    if (field.kind === 'layout') {
      return (
        <div key={field.place} className="flex flex-col gap-1">
          {row(field)}
          <Sizing isEach={isEach} onSizing={onSizing} words={words} />
        </div>
      );
    }
    if (field.kind !== 'ids') return row(field);
    return (Array.isArray(json.cylinders) ? json.cylinders : []).map((_, i) => row(field, i));
  };
  return (
    <div
      ref={list}
      id={PART_ID}
      role="group"
      aria-label={namePart(t, part.key, form)}
      tabIndex={-1}
      onFocusCapture={() => {
        isInside.current = true;
      }}
      onBlurCapture={() => {
        isInside.current = false;
      }}
      className="entry text-xs"
    >
      {part.fields.filter(({ optional }) => optional === undefined).map(rowsOf)}
      {part.key === 'whole' ? <p className="wrap-anywhere text-faint">{t.entry.formats(typeof format === 'string' ? format : t.nothing, typeof version === 'number' ? String(version) : t.nothing)}</p> : null}
      {OPTIONALS.map((name) => {
        const fields = part.fields.filter(({ optional }) => optional === name);
        if (fields.length === 0) return null;
        const own = differences.filter(({ field }) => field.optional === name);
        // 入り切りが違うのか、値だけが違うのか
        const isSwitched = own.some(({ before }) => before === undefined) || json[name] === undefined;
        return (
          <Optional key={name} name={name} differences={isSwitched ? own : []} editing={editing}>
            {name === 'belt' && !isFields(json.belt)
              ? null
              : fields.map((field) => <FieldRow key={field.place} field={field} cylinder={null} editing={editing} limit={limits.get(field.place)} difference={isSwitched ? undefined : differenceAt(field.place, null)} />)}
          </Optional>
        );
      })}
    </div>
  );
}
