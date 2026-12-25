import { useState } from 'react';
import { type SampleId, sampleEngine } from '../samples';
import { TEXTS } from '../text';
import { useLanguage } from './hooks/use-language';
import { usePlayer } from './hooks/use-player';
import { FIRST_LOOK, type Look } from './model/look';
import { ControlPanel } from './panels/ControlPanel';
import { FigurePanel, MiniFigures } from './panels/Figures';
import { Header } from './panels/Header';
import { MetersPanel } from './panels/MetersPanel';
import { StoryPanel } from './panels/StoryPanel';
import { ValuesPanel } from './panels/ValuesPanel';

const FIRST: SampleId = 'idle-1';

/** 画面の全体（docs/architecture.md 5.6）。並びは layout.css が決める。 */
export function App() {
  const [language, setLanguage] = useLanguage();
  const text = TEXTS[language];
  const [sample, setSample] = useState<SampleId>(FIRST);
  const handle = usePlayer(() => sampleEngine(FIRST));
  const { player, recent, teller } = handle;
  const [look, setLook] = useState(FIRST_LOOK);
  const change = (changes: Partial<Look>): void => setLook((before) => ({ ...before, ...changes }));
  const choose = (id: SampleId): void => {
    setSample(id);
    handle.open(sampleEngine(id));
  };
  return (
    <div className="page">
      <Header text={text} language={language} onLanguage={setLanguage} sample={sample} onSample={choose} />
      <ControlPanel {...handle} text={text} />
      <main className="screen">
        <div className="lead">
          <StoryPanel player={player} teller={teller} text={text} />
          <FigurePanel handle={handle} look={look} onLook={change} text={text} />
        </div>
        <p className="changes text-[0.8125rem] leading-6 text-muted">
          {text.changes}: <span className="text-faint">{text.notYet}</span>
        </p>
        <MiniFigures handle={handle} look={look} text={text} />
        <MetersPanel player={player} text={text} />
        <ValuesPanel player={player} recent={recent} tab={look.tab} onTab={(tab) => change({ tab })} text={text} />
      </main>
    </div>
  );
}
