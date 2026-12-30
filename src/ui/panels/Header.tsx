import type { ReactNode } from 'react';
import { type Model, MODELS, type SampleId } from '../../samples';
import { type BuildText, type Language, LANGUAGES, type Text } from '../../text';
import type { Screen } from '../hooks/use-experiment';
import { Segments } from './Button';
import { HelpButton } from './HelpButton';

const LANGUAGE_CHOICES = (Object.keys(LANGUAGES) as Language[]).map((key) => ({ key, label: key.toUpperCase(), name: LANGUAGES[key], note: LANGUAGES[key], lang: key }));

/** 実験の欄で、自分のエンジンを指す値 */
const OWN = 'own';

interface HeaderProps {
  readonly text: Text;
  readonly modes: BuildText['modes'];
  readonly screen: Screen;
  readonly onScreen: (screen: Screen) => void;
  /** 自分のエンジンを動かしているなら、その組と、エンジンの名前。実験なら null */
  readonly own: { readonly group: string; readonly name: string } | null;
  readonly language: Language;
  readonly onLanguage: (language: Language) => void;
  readonly sample: SampleId;
  readonly onSample: (sample: SampleId) => void;
  /** 言語の左に置くボタン。「作る」では出さない */
  readonly children: ReactNode;
}

/** 題名と、画面の切り替えと、実験（見本）と言語を選ぶ欄と、使い方の案内。「作る」では、実験の欄を出さない（11.5）。 */
export function Header({ text, modes, screen, onScreen, own, language, onLanguage, sample, onSample, children }: HeaderProps) {
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-1 max-md:gap-x-2 max-[32rem]:gap-x-1.5">
      <h1 className="text-lg leading-7 font-bold whitespace-nowrap max-md:text-base max-[32rem]:text-[0.9375rem]">{text.title}</h1>
      <Segments label={modes.title} current={screen} choices={(['run', 'build'] as const).map((key) => ({ key, label: modes[key], name: modes.names[key] }))} onChoose={onScreen} isCompact isTight />
      {/* 名前が入らなければ、次の行に送る。実験の名前を切らないため（1D-06）。狭い窓では、欄の幅を、選んだ名前に合わせる。合わせないと、`<optgroup>` の字下げのぶん広がる（6.5）。自分のエンジンの名前は 100 文字のこともあるので、長ければ切る */}
      {screen === 'build' ? null : (
        <label className="flex min-w-0 items-center gap-1.5 text-sm text-muted">
          {/* 狭い窓では、題名と言語と 1 行に収めるため、読み上げだけに残す */}
          <span className="max-md:sr-only">{text.sample}</span>
          <select
            value={own === null ? sample : OWN}
            onChange={({ target }) => onSample(target.value as SampleId)}
            className={`min-w-0 rounded border border-line bg-raised px-1.5 py-0.5 text-sm font-semibold text-ink max-[32rem]:field-sizing-content ${own === null ? '' : 'max-w-64 max-[52rem]:max-w-44'}`}
          >
            {own === null ? null : (
              <optgroup label={own.group}>
                <option value={OWN}>{own.name}</option>
              </optgroup>
            )}
            {(Object.keys(MODELS) as Model[]).map((model) => (
              <optgroup key={model} label={text.models[model]}>
                {MODELS[model].map((id) => (
                  <option key={id} value={id}>
                    {text.samples[id]}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
      )}
      <div className="ml-auto flex shrink-0 items-center gap-2 max-[32rem]:gap-1.5">
        {screen === 'build' ? null : children}
        <Segments label={text.language} current={language} choices={LANGUAGE_CHOICES} onChoose={onLanguage} isCompact isTight />
        <HelpButton language={language} />
      </div>
    </header>
  );
}
