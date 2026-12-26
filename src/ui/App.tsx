import { useRef } from 'react';
import { TEXTS } from '../text';
import { useExperiment } from './hooks/use-experiment';
import { useLanguage } from './hooks/use-language';
import { ChangesPanel } from './panels/ChangesPanel';
import { ControlPanel } from './panels/ControlPanel';
import { CopyButton } from './panels/CopyButton';
import { FigurePanel, MiniFigures } from './panels/Figures';
import { Header } from './panels/Header';
import { MetersPanel } from './panels/MetersPanel';
import { NoticeBar } from './panels/NoticeBar';
import { StoryPanel } from './panels/StoryPanel';
import { ValuesPanel } from './panels/ValuesPanel';

/** 画面の全体（docs/architecture.md 5.6）。並びは layout.css が決める。 */
export function App() {
  const [language, setLanguage] = useLanguage();
  const text = TEXTS[language];
  const [handle, experiment] = useExperiment();
  const { player, teller } = handle;
  const { look, see, tell } = experiment;
  const copyButton = useRef<HTMLButtonElement>(null);
  const close = (): void => {
    tell(null);
    copyButton.current?.focus({ preventScroll: true }); // 押したボタンは消える
  };
  return (
    <div className="page">
      <Header text={text} language={language} onLanguage={setLanguage} sample={experiment.sample} onSample={experiment.choose}>
        <CopyButton {...experiment} ref={copyButton} disabled={player.motion === 'skip'} text={text} />
      </Header>
      <NoticeBar notice={experiment.notice} onClose={close} text={text} />
      <ControlPanel {...handle} text={text} />
      <main className="screen">
        <div className="lead">
          <StoryPanel player={player} teller={teller} text={text} />
          <FigurePanel handle={handle} look={look} onLook={see} text={text} />
        </div>
        <ChangesPanel {...handle} rebuild={experiment.rebuild} text={text} />
        <MiniFigures handle={handle} look={look} text={text} />
        <MetersPanel player={player} text={text} />
        <ValuesPanel handle={handle} experiment={experiment} tab={look.tab} onTab={(tab) => see({ tab })} text={text} />
      </main>
    </div>
  );
}
