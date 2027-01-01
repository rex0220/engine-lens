import { useId } from 'react';
import { FUELS } from '../../engine';
import { type Model, MODELS } from '../../samples';
import { type Language, TEXTS } from '../../text';
import { HELP_TEXTS } from '../../text/help';
import { Marked } from './Marked';

// 案内の「エンジンと実験」のタブ（HLP-07〜10、docs/architecture.md 12.3）: 目次、燃料の比べ、種類ごとの特長と実験。

const KINDS = Object.keys(MODELS) as Model[];

/** そこまで送り、続きから読めるようにフォーカスも移す。アドレスの `#` は共有 URL が使うので、リンクにはしない（AD-68） */
function goTo(id: string): void {
  const place = document.getElementById(id);
  place?.scrollIntoView({ block: 'start' });
  place?.focus({ preventScroll: true });
}

/** 名札の付いた 1 段落 */
const Labeled = ({ label, text }: { readonly label: string; readonly text: string }) => (
  <p className="mt-0.5">
    <span className="mr-1.5 font-semibold text-muted">{label}</span>
    <Marked text={text} />
  </p>
);

interface HeadingProps {
  readonly id: string;
  readonly name: string;
  /** 目次へ戻るボタンと、目次の ID */
  readonly back: string;
  readonly contents: string;
}
const Heading = ({ id, name, back, contents }: HeadingProps) => (
  <div className="mt-6 mb-1.5 flex flex-wrap items-baseline gap-x-3">
    <h3 id={id} tabIndex={-1} className="text-base font-bold focus-visible:outline-offset-2">
      {name}
    </h3>
    <button type="button" onClick={() => goTo(contents)} className="ml-auto shrink-0 rounded px-1.5 text-xs text-accent underline hover:bg-raised">
      {back}
      <span className="sr-only">{` ${name}`}</span>
    </button>
  </div>
);

/** 燃料の比べ。狭い窓では、項目の名前の下に、燃料と値を並べる。並べ方を変えると表と読まないブラウザーがあるので、どれにも role を書く */
function Fuels({ language }: { readonly language: Language }) {
  const { item, names, rows, notes } = HELP_TEXTS[language].engines.fuels;
  return (
    <>
      <table role="table" className="w-full table-fixed border-collapse text-left max-sm:block">
        <thead role="rowgroup" className="max-sm:sr-only">
          <tr role="row">
            <th role="columnheader" scope="col" className="w-44 py-1.5 pr-3 font-semibold text-muted">
              {item}
            </th>
            {FUELS.map((fuel) => (
              <th key={fuel} role="columnheader" scope="col" className="py-1.5 pr-3 font-semibold">
                {names[fuel]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup" className="max-sm:block">
          {rows.map(([name, values]) => (
            <tr key={name} role="row" className="border-t border-raised align-top max-sm:block max-sm:py-1.5">
              <th role="rowheader" scope="row" className="font-semibold max-sm:block sm:py-1.5 sm:pr-3">
                {name}
              </th>
              {FUELS.map((fuel) => (
                <td key={fuel} role="cell" className="max-sm:grid max-sm:grid-cols-[5.5rem_minmax(0,1fr)] sm:py-1.5 sm:pr-3">
                  {/* 読み上げでは、列の見出しが読まれる */}
                  <span aria-hidden="true" className="text-muted sm:hidden">
                    {names[fuel]}
                  </span>
                  <span>
                    <Marked text={values[fuel]} />
                  </span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="mt-1 list-disc border-t border-line pt-2 pl-5 text-muted">
        {notes.map((note) => (
          <li key={note}>
            <Marked text={note} />
          </li>
        ))}
      </ul>
    </>
  );
}

/** 1 つの種類: 特長と、その実験。順は、選ぶ欄と同じ（UI-14） */
function Kind({ language, kind }: { readonly language: Language; readonly kind: Model }) {
  const { labels, features, experiments } = HELP_TEXTS[language].engines;
  const { samples } = TEXTS[language];
  const { what, good, weak, real } = features[kind];
  return (
    <>
      <div className="rounded bg-raised/50 px-3 py-2">
        <p>
          <Marked text={what} />
        </p>
        <Labeled label={labels.good} text={good} />
        <Labeled label={labels.weak} text={weak} />
        {real === undefined ? null : <Labeled label={labels.real} text={real} />}
      </div>
      <dl className="mt-1">
        {MODELS[kind].map((id) => (
          <div key={id} className="grid gap-x-4 border-t border-raised py-2 first:border-t-0 sm:grid-cols-[12rem_minmax(0,1fr)]">
            <dt className="font-semibold text-accent">{samples[id]}</dt>
            <dd>
              <p>
                <Marked text={experiments[id].text} />
              </p>
              <Labeled label={labels.look} text={experiments[id].look} />
              <Labeled label={labels.why} text={experiments[id].why} />
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}

export function HelpEngines({ language }: { readonly language: Language }) {
  const { intro, contents, back, fuels, note } = HELP_TEXTS[language].engines;
  const { models } = TEXTS[language];
  const id = useId();
  const place = (key: 'contents' | 'fuels' | Model): string => `${id}${key}`;
  const places = [['fuels', fuels.heading] as const, ...KINDS.map((kind) => [kind, models[kind]] as const)];
  return (
    <>
      <nav id={place('contents')} tabIndex={-1} aria-label={contents} className="flex flex-wrap gap-1.5 focus-visible:outline-offset-2">
        {places.map(([key, name]) => (
          <button key={key} type="button" onClick={() => goTo(place(key))} className="rounded border border-line px-2.5 py-0.5 font-semibold hover:bg-raised">
            {name}
          </button>
        ))}
      </nav>
      <p className="mt-3">
        <Marked text={intro} />
      </p>
      {places.map(([key, name]) => (
        <section key={key} aria-labelledby={place(key)}>
          <Heading id={place(key)} name={name} back={back} contents={place('contents')} />
          {key === 'fuels' ? <Fuels language={language} /> : <Kind language={language} kind={key} />}
        </section>
      ))}
      <p className="mt-2 border-t border-line pt-2 text-muted">
        <Marked text={note} />
      </p>
    </>
  );
}
