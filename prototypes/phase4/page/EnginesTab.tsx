import { useId, useRef } from 'react';
import { MODELS, type Model } from '../../../src/samples';
import { type Language, TEXTS } from '../../../src/text';
import { helpParts } from '../../../src/text/help';
import { ENGINES, type FuelName } from './engines';

// 「エンジンと実験」のタブ（HLP-07〜10、設計書 12.3）の見本。実装では src/ui/panels/HelpEngines.tsx へ移す。

const KINDS = Object.keys(MODELS) as Model[];
const FUELS: readonly FuelName[] = ['gasoline', 'diesel', 'hydrogen'];

export function Marked({ text }: { readonly text: string }) {
  return helpParts(text).map(({ kind, text: part }, i) => (kind === 'text' ? part : <strong key={i} className="font-semibold text-accent">{part}</strong>));
}
/** 短い名札の付いた 1 段落 */
const Labeled = ({ label, text }: { readonly label: string; readonly text: string }) => (
  <p className="mt-0.5">
    <span className="mr-1.5 font-semibold text-muted">{label}</span>
    <Marked text={text} />
  </p>
);

export function EnginesTab({ language }: { readonly language: Language }) {
  const text = ENGINES[language]; const { models, samples } = TEXTS[language]; const id = useId();
  const contents = useRef<HTMLElement>(null);
  const headings = useRef(new Map<string, HTMLElement>());
  /** 見出しまで送って、そこから読み続けられるように、フォーカスも移す。アドレスの `#` は共有 URL が使うので、リンクにはしない */
  const go = (to: HTMLElement | null | undefined): void => { to?.scrollIntoView({ block: 'start' }); to?.focus({ preventScroll: true }); };
  const places: readonly (readonly [key: string, name: string])[] = [['fuels', text.fuels.heading], ...KINDS.map((key) => [key, models[key]] as const)];
  const Heading = ({ name, at }: { readonly name: string; readonly at: string }) => (
    <div className="mt-6 mb-1.5 flex items-baseline justify-between gap-3">
      <h3 ref={(node) => { if (node === null) headings.current.delete(at); else headings.current.set(at, node); }} id={`${id}${at}`} tabIndex={-1} className="text-base font-bold focus-visible:outline-offset-2">{name}</h3>
      <button type="button" onClick={() => go(contents.current)} aria-label={`${text.back}（${name}）`} className="shrink-0 rounded px-1.5 text-xs text-accent underline hover:bg-raised">{text.back}</button>
    </div>
  );
  return (
    <>
      <nav ref={contents} tabIndex={-1} aria-label={text.contents} className="flex flex-wrap gap-1.5 focus-visible:outline-offset-2">
        {places.map(([key, name]) => <button key={key} type="button" onClick={() => go(headings.current.get(key))} className="rounded border border-line px-2.5 py-0.5 font-semibold hover:bg-raised">{name}</button>)}
      </nav>
      <p className="mt-3"><Marked text={text.intro} /></p>
      <section aria-labelledby={`${id}fuels`}>
        <Heading at="fuels" name={text.fuels.heading} />
        {/* 狭い窓では、項目の名前を 1 行に出し、その下に燃料を並べる。見た目の並べ方を変えても表と読まれるように、role を書く */}
        <table role="table" className="w-full table-fixed border-collapse text-left max-sm:block">
          <thead role="rowgroup" className="max-sm:sr-only">
            <tr role="row">
              <th role="columnheader" scope="col" className="w-44 py-1.5 pr-3 font-semibold text-muted">{text.fuels.item}</th>
              {FUELS.map((fuel) => <th key={fuel} role="columnheader" scope="col" className="py-1.5 pr-3 font-semibold">{text.fuels.names[fuel]}</th>)}
            </tr>
          </thead>
          <tbody role="rowgroup" className="max-sm:block">
            {text.fuels.rows.map(([name, values]) => (
              <tr key={name} role="row" className="border-t border-raised align-top max-sm:block max-sm:py-1.5">
                <th role="rowheader" scope="row" className="font-semibold max-sm:block sm:py-1.5 sm:pr-3">{name}</th>
                {FUELS.map((fuel) => (
                  <td key={fuel} role="cell" className="max-sm:grid max-sm:grid-cols-[5.5rem_minmax(0,1fr)] sm:py-1.5 sm:pr-3">
                    <span aria-hidden="true" className="text-muted sm:hidden">{text.fuels.names[fuel]}</span>
                    <span><Marked text={values[fuel]} /></span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <ul className="mt-1 list-disc border-t border-line pt-2 pl-5 text-muted">
          {text.fuels.notes.map((note) => <li key={note}><Marked text={note} /></li>)}
        </ul>
      </section>
      {KINDS.map((kind) => {
        const { what, good, weak, real } = text.features[kind];
        return (
          <section key={kind} aria-labelledby={`${id}${kind}`}>
            <Heading at={kind} name={models[kind]} />
            <div className="rounded bg-raised/50 px-3 py-2">
              <p><Marked text={what} /></p>
              <Labeled label={text.labels.good} text={good} />
              <Labeled label={text.labels.weak} text={weak} />
              {real === undefined ? null : <Labeled label={text.labels.real} text={real} />}
            </div>
            <dl className="mt-1">
              {MODELS[kind].map((sample) => (
                <div key={sample} className="grid gap-x-4 border-t border-raised py-2 first:border-t-0 sm:grid-cols-[12rem_minmax(0,1fr)]">
                  <dt className="font-semibold text-accent">{samples[sample]}</dt>
                  <dd>
                    <p><Marked text={text.experiments[sample].text} /></p>
                    <Labeled label={text.labels.look} text={text.experiments[sample].look} />
                    <Labeled label={text.labels.why} text={text.experiments[sample].why} />
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        );
      })}
      <p className="mt-2 border-t border-line pt-2 text-muted"><Marked text={text.note} /></p>
    </>
  );
}
