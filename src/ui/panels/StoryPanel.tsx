import { inspect } from '../../engine';
import type { Text } from '../../text';
import type { Player } from '../model/player';
import { Panel } from './Panel';

/** 解説。いまは、まとめて進めている間の知らせと、進めないわけだけを出す（残りは、5.15 の 4 で作る）。 */
export function StoryPanel({ player, text: { story: t, notYet } }: { readonly player: Player; readonly text: Text }) {
  const { engine, record, progress } = player;
  const halt = player.halt ?? (inspect(engine, record.state).stopped ? 'stopped' : null);
  return (
    <Panel title={t.title} area="story" scrolls>
      {progress !== null ? (
        <p className="text-sm text-here">{t.skipping(progress.done, progress.whole)}</p>
      ) : (
        <div role="status">{halt === null ? null : <p className="text-sm font-semibold text-changed">{t.halts[halt]}</p>}</div>
      )}
      <p className="text-sm text-faint">{notYet}</p>
    </Panel>
  );
}
