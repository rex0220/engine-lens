import type { Ref } from 'react';
import type { Diagnostic, Engine } from '../../engine';
import { type Language, namePlace, textFor } from '../../text';
import { fineDegrees } from '../../text/format';
import type { Findings } from '../hooks/use-check';
import { type JsonTrouble, lineAt } from '../model/json-text';
import { type Note, notesOf } from '../model/notes';
import { Panel } from './Panel';
import { troubleText, type Words } from './words';

// 「作る」の、検査の結果（BLD-04、docs/architecture.md 11.4・11.5）。

/** 一覧に出す知らせの数 */
const MOST = 50;

/** 動かせないわけの数。「エラー 2 件、未対応 1 件」。動かせるなら null */
export function countsOf({ trouble, found }: Findings, { t: { check: t } }: Words): string | null {
  const errors = trouble === null ? found.filter(({ kind }) => kind === 'error').length : 1;
  return trouble === null && found.length === 0 ? null : t.counts(errors, trouble === null ? found.length - errors : 0);
}

interface RowProps {
  readonly kind: Diagnostic['kind'];
  readonly place: string;
  readonly problem: string;
  readonly onGo: () => void;
  readonly words: Words;
}
/** 知らせ 1 つ。押すと、その場所へ移る */
const Row = ({ kind, place, problem, onGo, words: { t } }: RowProps) => (
  <button type="button" onClick={onGo} className="w-full rounded px-1 text-left leading-5 wrap-anywhere hover:bg-raised focus-visible:-outline-offset-2">
    <b className="mr-1.5 font-semibold whitespace-nowrap text-error">{t.check.kinds[kind]}</b>
    <span className="mr-1.5 text-muted underline underline-offset-4">{place}</span>
    {problem}
  </button>
);

/** 検査を通ったエンジンの、注意（BLD-05、11.6） */
function Notes({ engine, language, words: { t: { check: { notes: t } } } }: { readonly engine: Engine; readonly language: Language; readonly words: Words }) {
  const write = (note: Note): string => {
    switch (note.kind) {
      case 'omitted':
        return textFor(language, engine, true).values.omitted[note.what];
      case 'latePort':
        return t.latePort(fineDegrees(note.degrees));
      default:
        return t[note.kind];
    }
  };
  return (
    <div className="mt-1">
      <h3 className="font-semibold text-muted">{t.title}</h3>
      <ul aria-label={t.title} className="ml-4 list-disc leading-5">
        {notesOf(engine).map((note) => (
          <li key={note.kind}>{write(note)}</li>
        ))}
      </ul>
    </div>
  );
}

interface CheckPanelProps {
  readonly findings: Findings;
  /** 検査を通った、最後のエンジン */
  readonly last: Engine | null;
  readonly language: Language;
  readonly headingRef: Ref<HTMLHeadingElement>;
  /** フォーカスのあった結果が消えた */
  readonly onLost: () => void;
  readonly onTrouble: (trouble: JsonTrouble) => void;
  readonly onFound: (diagnostic: Diagnostic) => void;
  readonly words: Words;
}

export function CheckPanel({ findings, last, language, headingRef, onLost, onTrouble, onFound, words }: CheckPanelProps) {
  const { text, trouble, value, found } = findings;
  const { t } = words;
  const placeOf = (each: JsonTrouble): string => {
    if (!('at' in each)) return t.check.whole;
    const { line, column } = lineAt(text, each.at);
    return t.check.at(line, column);
  };
  const isClean = trouble === null && found.length === 0;
  return (
    <Panel title={t.check.title} headingRef={headingRef} area="check" scrolls onLost={onLost}>
      <div className="text-xs">
        {isClean ? <p className="text-muted">{t.check.clean}</p> : null}
        {isClean && last !== null ? <Notes engine={last} language={language} words={words} /> : null}
        {isClean ? null : (
          <ul aria-label={t.check.list} className="flex flex-col gap-0.5">
            {trouble === null ? null : (
              <li>
                <Row kind="error" place={placeOf(trouble)} problem={troubleText(words, trouble)} onGo={() => onTrouble(trouble)} words={words} />
              </li>
            )}
            {found.slice(0, MOST).map((each, i) => (
              // 同じ知らせがいくつもあるので、順番で見分ける
              <li key={i}>
                <Row kind={each.kind} place={namePlace(t, each, value)} problem={t.problem(each)} onGo={() => onFound(each)} words={words} />
              </li>
            ))}
            {found.length > MOST ? <li className="px-1 text-muted">{t.check.more(found.length - MOST)}</li> : null}
          </ul>
        )}
      </div>
    </Panel>
  );
}
