import { useRef, useState } from 'react';
import type { Engine } from '../../engine';
import { type SampleId, sampleEngine } from '../../samples';
import { type BuildKey, type BuildSettings, buildEngine, type Settings, settingsOf } from '../../share/experiment';
import type { Look } from '../../share/look';
import type { Outcome } from '../model/compare';
import { type Notice, type Opened, openStart, openText, textOf } from '../model/opened';
import { createPlayer, type Player } from '../model/player';
import { addressText, addressWith, clearAddress, useAddressChange } from './use-address';
import { type PlayerHandle, usePlayer } from './use-player';

/** 組み替えの欄に書いた、まだ当てはめていない文字 */
export type Drafts = Partial<Readonly<Record<BuildKey, string>>>;

interface Experiment {
  readonly sample: SampleId;
  /** 組み替える前に、動かした結果。まだ組み替えていなければ null */
  readonly before: Outcome | null;
  readonly drafts: Drafts;
  /** 見え方。見本を選び直しても、組み替えても変わらない */
  readonly look: Look;
  readonly notice: Notice | null;
}

/** 動かしている実験（docs/architecture.md 5.11・5.12、AD-24）。 */
export interface ExperimentHandle extends Experiment {
  readonly write: (key: BuildKey, text: string) => void;
  /** 見本を選ぶ。組み替えた値と、前の結果は消える */
  readonly choose: (sample: SampleId) => void;
  /** 値を変えて、始めからやり直す。いまの操作の値を、初めの値に引き継ぐ */
  readonly rebuild: (changes: Partial<BuildSettings>) => void;
  readonly see: (changes: Partial<Look>) => void;
  readonly closeNotice: () => void;
  /**
   * いまの記録と見え方の URL をコピーし、できたかを返す。できなければ、知らせを出す。
   * 待つ間に、もう一度コピーするか、別の実験や URL を開いたら null で、何も出さない
   */
  readonly copy: () => Promise<boolean | null>;
}

function engineFrom(sample: SampleId, settings: Settings): Engine {
  const result = buildEngine(sample, settings);
  if (!result.ok) throw new Error(`組み替えの値が検査を通りません: ${JSON.stringify(result.diagnostics)}`);
  return result.engine;
}

/** ページを開いたときの画面（5.12）。 */
function openPage(): Opened {
  const text = addressText();
  if (text === '') return openStart();
  const opened = openText(text);
  return typeof opened === 'string' ? openStart({ kind: 'problem', problem: opened, isStart: true }) : opened;
}
const experimentOf = ({ sample, look, notice }: Opened): Experiment => ({ sample, look, notice, before: null, drafts: {} });

export function useExperiment(): readonly [PlayerHandle, ExperimentHandle] {
  const [first] = useState(openPage);
  const handle = usePlayer(first.player);
  const [experiment, setExperiment] = useState(() => experimentOf(first));
  const { sample, before, drafts, look } = experiment;
  const change = (changes: Partial<Experiment>): void => setExperiment((now) => ({ ...now, ...changes }));
  /** コピーの番号。替わっていたら、前のコピーの結果は出さない（1F-01） */
  const turn = useRef(0);

  useAddressChange((text) => {
    turn.current += 1;
    const opened = text === '' ? openStart() : openText(text);
    if (typeof opened === 'string') {
      change({ notice: { kind: 'problem', problem: opened, isStart: false } });
      return;
    }
    setExperiment(experimentOf(opened));
    handle.open(opened.player);
  });
  /** 始めからやり直す。アドレスに残っている、前に開いた状態は消す */
  const restart = (player: Player, changes: Partial<Experiment>): void => {
    turn.current += 1;
    change({ ...changes, notice: null });
    handle.open(player);
    clearAddress();
  };

  const write: ExperimentHandle['write'] = (key, text) => setExperiment((now) => ({ ...now, drafts: { ...now.drafts, [key]: text } }));
  const choose: ExperimentHandle['choose'] = (next) => restart(createPlayer(sampleEngine(next)), { sample: next, before: null, drafts: {} });
  const rebuild: ExperimentHandle['rebuild'] = (changes) => {
    const { player, comparer } = handle;
    if (!player.finish()) return;
    const settings = { ...settingsOf(player.engine.definition), ...player.record.state.controls, ...changes };
    // 当てはめた値のほかは、書きかけのまま残す
    const rest = Object.fromEntries(Object.entries(drafts).filter(([key]) => !Object.hasOwn(changes, key)));
    const { outcome } = comparer;
    // まだ動かしていないうちに続けて組み替えたら、動かした結果のほうを「前」に残す
    restart(createPlayer(engineFrom(sample, settings)), { before: outcome.average.degrees > 0 ? outcome : (before ?? outcome), drafts: rest });
  };
  const see: ExperimentHandle['see'] = (changes) => setExperiment((now) => ({ ...now, look: { ...now.look, ...changes } }));
  const closeNotice = (): void => change({ notice: null });
  const copy: ExperimentHandle['copy'] = async () => {
    const mine = (turn.current += 1);
    handle.act((player) => player.release()); // つまみの値は、先に記録にする
    const text = textOf(sample, handle.player, look);
    if (text === null) {
      change({ notice: { kind: 'too-far' } });
      return false;
    }
    const address = addressWith(text);
    let isCopied = true;
    try {
      await navigator.clipboard.writeText(address);
    } catch {
      isCopied = false; // 許されていないか、https でない
    }
    if (mine !== turn.current) return null;
    change({ notice: isCopied ? null : { kind: 'manual', address } });
    return isCopied;
  };
  return [handle, { ...experiment, write, choose, rebuild, see, closeNotice, copy }];
}
