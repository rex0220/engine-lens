import { useRef, useState } from 'react';
import type { Engine, Fields } from '../engine';
import { BUILD_TEXTS, textFor } from '../text';
import { useChecker } from './hooks/use-check';
import { useDraft } from './hooks/use-draft';
import { type Screen, useExperiment } from './hooks/use-experiment';
import { useLanguage } from './hooks/use-language';
import { useLater } from './hooks/use-later';
import { copyOf } from './model/copy';
import { BuildScreen, type Running } from './panels/BuildScreen';
import { ChangesPanel } from './panels/ChangesPanel';
import { ControlPanel } from './panels/ControlPanel';
import { CopyButton } from './panels/CopyButton';
import { FigurePanel, MiniFigures } from './panels/Figures';
import { Header } from './panels/Header';
import { MetersPanel } from './panels/MetersPanel';
import { NoticeBar } from './panels/NoticeBar';
import { StoryPanel } from './panels/StoryPanel';
import { ValuesPanel } from './panels/ValuesPanel';

/** 画面の全体（docs/architecture.md 5.6・11.5）。並びは layout.css が決める。「動かす」と「作る」のどちらかを出す。 */
export function App() {
  const [language, setLanguage] = useLanguage();
  const [handle, experiment] = useExperiment();
  const checker = useChecker();
  const box = useDraft(checker.check);
  const later = useLater();
  const { player, teller, settings } = handle;
  const { definition } = player.engine;
  const text = textFor(language, player.engine);
  const build = BUILD_TEXTS[language];
  const { look, see, screen, sample, origin } = experiment;
  const isSkipping = player.motion === 'skip';
  const copyButton = useRef<HTMLButtonElement>(null);
  const runButton = useRef<HTMLButtonElement>(null);
  const bench = useRef<HTMLElement>(null);
  /** 「このエンジンを動かす」で替えたエンジン。名前を読み上げるため */
  const [ready, setReady] = useState<Engine | null>(null);

  const running: Running = {
    name: origin === null ? text.samples[sample] : definition.name,
    // 自分のエンジンを写したら、名前も写した元も、そのまま引き継ぐ（11.6）
    copy: () => copyOf(definition as unknown as Fields, player.record.state.controls, origin === null ? build.copyOf(text.samples[sample]) : definition.name, origin ?? { sample, settings }),
  };
  const enter = (): void => {
    setReady(null);
    experiment.enter();
    box.enter(running.copy); // 止めた後の、操作の値を写す
  };
  const change = (next: Screen): void => {
    if (next === screen) return;
    if (next === 'build') enter();
    else experiment.leave();
  };
  const close = (): void => {
    experiment.closeNotice();
    // 押したボタンは消える。まとめて進めている間は、コピーを押せないので、「止める」へ移す（1F-10）
    (screen === 'build' ? bench : isSkipping || origin !== null ? runButton : copyButton).current?.focus({ preventScroll: true });
  };
  return (
    <div className="page">
      <Header text={text} build={build} screen={screen} onScreen={change} own={origin === null ? null : definition.name} language={language} onLanguage={setLanguage} sample={sample} onSample={experiment.choose}>
        {/* 自分のエンジンは、まだ共有 URL に書けない */}
        <CopyButton copy={experiment.copy} ref={copyButton} disabled={isSkipping || origin !== null} text={text} />
      </Header>
      <NoticeBar notice={experiment.notice} onClose={close} text={text} />
      <p role="status" className="sr-only">
        {screen === 'run' && ready === player.engine ? build.notices.running(definition.name) : ''}
      </p>
      {screen === 'build' ? (
        <BuildScreen
          box={box}
          checker={checker}
          running={running}
          language={language}
          benchRef={bench}
          onRun={(engine, from) => {
            setReady(engine);
            experiment.runOwn(engine, from);
            later(() => runButton.current?.focus({ preventScroll: true }));
          }}
        />
      ) : (
        <>
          <ControlPanel {...handle} cylinder={look.cylinder} runButton={runButton} text={text} />
          <main className="screen">
            <div className="lead">
              <StoryPanel player={player} teller={teller} text={text} />
              <FigurePanel handle={handle} look={look} onLook={see} text={text} />
            </div>
            <ChangesPanel {...handle} rebuild={experiment.rebuild} origin={origin} text={text} />
            <MiniFigures handle={handle} look={look} onLook={see} text={text} />
            <MetersPanel player={player} cylinder={look.cylinder} text={text} />
            <ValuesPanel
              handle={handle}
              experiment={experiment}
              tab={look.tab}
              cylinder={look.cylinder}
              onTab={(tab) => see({ tab })}
              onBuild={() => {
                enter();
                later(() => bench.current?.focus({ preventScroll: true })); // 押したボタンは消える
              }}
              build={build}
              text={text}
            />
          </main>
        </>
      )}
    </div>
  );
}
