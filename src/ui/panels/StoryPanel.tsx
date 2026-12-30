import { type Text, tellStory } from '../../text';
import type { PlayerHandle } from '../hooks/use-player';
import { Panel } from './Panel';

type StoryPanelProps = Pick<PlayerHandle, 'player' | 'teller'> & { readonly text: Text };

/** 解説（UI-04）。何を書くかは src/explain/、いつ書き換えるかは model/teller.ts が決める。 */
export function StoryPanel({ player: { progress }, teller: { story }, text }: StoryPanelProps) {
  const { story: t } = text;
  if (story === null) {
    return (
      <Panel title={t.title} area="story" scrolls>
        <div role="status" />
        <p className="text-sm text-here">{progress === null ? t.working : t.skipping(progress.done, progress.whole)}</p>
      </Panel>
    );
  }
  const { headline, topics, events } = tellStory(story, text);
  // 進めないわけだけを、読み上げで知らせる。ほかまで知らせると、動いている間、読み上げが続く（5.6）
  const isHalted = story.topics[0]?.kind === 'held' || story.topics[0]?.kind === 'blocked' || story.topics[0]?.kind === 'failed';
  const [reason, rest] = isHalted ? [topics[0], topics.slice(1)] : [undefined, topics];
  return (
    <Panel title={t.title} heading={headline} isStrong area="story" scrolls>
      <div className="text-[0.8125rem] leading-[1.45]">
        <div role="status">{reason === undefined ? null : <p className="font-semibold text-changed">{reason}</p>}</div>
        {rest.map((topic, i) => (
          <p key={i}>{topic}</p>
        ))}
        {events === null ? null : <p className="text-muted">{events}</p>}
      </div>
    </Panel>
  );
}
