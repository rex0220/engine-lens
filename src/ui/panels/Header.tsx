import { SAMPLE_IDS, type SampleId } from '../../samples';
import { type Language, LANGUAGES, type Text } from '../../text';
import { Segments } from './Button';

const LANGUAGE_CHOICES = (Object.keys(LANGUAGES) as Language[]).map((key) => ({ key, label: key.toUpperCase(), name: LANGUAGES[key], note: LANGUAGES[key], lang: key }));

interface HeaderProps {
  readonly text: Text;
  readonly language: Language;
  readonly onLanguage: (language: Language) => void;
  readonly sample: SampleId;
  readonly onSample: (sample: SampleId) => void;
}

/** 題名と、実験（見本）と言語を選ぶ欄。 */
export function Header({ text, language, onLanguage, sample, onSample }: HeaderProps) {
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-1 max-md:gap-x-2">
      <h1 className="text-lg leading-7 font-bold whitespace-nowrap max-md:text-base">{text.title}</h1>
      {/* 6rem を割るほど狭いとき（文字を大きくしたとき）は、実験の名前をつぶさずに折り返す */}
      <label className="flex min-w-0 grow basis-24 items-center gap-1.5 text-sm text-muted">
        {/* 狭い窓では、題名と言語と 1 行に収めるため、読み上げだけに残す */}
        <span className="max-md:sr-only">{text.sample}</span>
        <select
          value={sample}
          onChange={({ target }) => onSample(target.value as SampleId)}
          className="min-w-0 rounded border border-line bg-raised px-1.5 py-0.5 text-sm font-semibold text-ink"
        >
          {SAMPLE_IDS.map((id) => (
            <option key={id} value={id}>
              {text.samples[id]}
            </option>
          ))}
        </select>
      </label>
      <div className="ml-auto shrink-0">
        <Segments label={text.language} current={language} choices={LANGUAGE_CHOICES} onChoose={onLanguage} isCompact />
      </div>
    </header>
  );
}
