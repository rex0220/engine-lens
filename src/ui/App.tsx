import { useState } from 'react';
import { type SampleId, sampleEngine } from '../samples';
import { ja as text } from '../text';
import { usePlayer } from './hooks/use-player';
import { ControlPanel } from './panels/ControlPanel';
import { CutawayPanel } from './panels/CutawayPanel';
import { Header } from './panels/Header';
import { MetersPanel } from './panels/MetersPanel';
import { NotYet } from './panels/Panel';
import { StoryPanel } from './panels/StoryPanel';

const FIRST: SampleId = 'idle-1';

/** 画面の全体（docs/architecture.md 5.6）。並びは layout.css が決める。 */
export function App() {
  const [sample, setSample] = useState<SampleId>(FIRST);
  const handle = usePlayer(() => sampleEngine(FIRST));
  const { player } = handle;
  const choose = (id: SampleId): void => {
    setSample(id);
    handle.open(sampleEngine(id));
  };
  return (
    <div className="page">
      <Header text={text} sample={sample} onSample={choose} />
      <ControlPanel {...handle} text={text} />
      <main className="screen">
        <div className="lead">
          <StoryPanel player={player} text={text} />
          <CutawayPanel {...handle} text={text} />
        </div>
        <p className="changes text-[0.8125rem] leading-6 text-muted">
          {text.changes}: <span className="text-faint">{text.notYet}</span>
        </p>
        <div className="minis">
          <NotYet title={text.figures.wave} note={text.notYet} />
          <NotYet title={text.figures.pv} note={text.notYet} />
        </div>
        <MetersPanel player={player} text={text} />
        <NotYet title={text.values} area="values" note={text.notYet} />
      </main>
    </div>
  );
}
