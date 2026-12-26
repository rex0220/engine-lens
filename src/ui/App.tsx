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
  const { look, see } = experiment;
  const isSkipping = player.motion === 'skip';
  // 2 気筒以上の共有 URL の書き方は、設計書 6.10 の 4 で足す
  const isUnready = player.engine.chambers.length > 1;
  const copyButton = useRef<HTMLButtonElement>(null);
  const runButton = useRef<HTMLButtonElement>(null);
  const close = (): void => {
    experiment.closeNotice();
    // 押したボタンは消える。まとめて進めている間は、コピーを押せないので、「止める」へ移す（1F-10）
    (isSkipping ? runButton : copyButton).current?.focus({ preventScroll: true });
  };
  return (
    <div className="page">
      <Header text={text} language={language} onLanguage={setLanguage} sample={experiment.sample} onSample={experiment.choose}>
        <CopyButton copy={experiment.copy} ref={copyButton} disabled={isSkipping || isUnready} text={text} />
      </Header>
      <NoticeBar notice={experiment.notice} onClose={close} text={text} />
      <ControlPanel {...handle} cylinder={look.cylinder} runButton={runButton} text={text} />
      <main className="screen">
        <div className="lead">
          <StoryPanel player={player} teller={teller} text={text} />
          <FigurePanel handle={handle} look={look} onLook={see} text={text} />
        </div>
        <ChangesPanel {...handle} rebuild={experiment.rebuild} text={text} />
        <MiniFigures handle={handle} look={look} onLook={see} text={text} />
        <MetersPanel player={player} cylinder={look.cylinder} text={text} />
        <ValuesPanel handle={handle} experiment={experiment} tab={look.tab} cylinder={look.cylinder} onTab={(tab) => see({ tab })} text={text} />
      </main>
    </div>
  );
}
