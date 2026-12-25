import { SAMPLE_IDS, type SampleId } from '../../samples';
import type { Text } from '../../text';

interface HeaderProps {
  readonly text: Text;
  readonly sample: SampleId;
  readonly onSample: (sample: SampleId) => void;
}

/** 題名と、実験（見本）を選ぶ欄。 */
export function Header({ text, sample, onSample }: HeaderProps) {
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <h1 className="text-lg leading-7 font-bold max-md:text-base">{text.title}</h1>
      <label className="flex min-w-0 items-center gap-1.5 text-sm text-muted">
        {text.sample}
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
    </header>
  );
}
