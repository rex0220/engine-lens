import { useState } from 'react';
import type { Engine } from '../../engine';
import { type SampleId, sampleEngine } from '../../samples';
import { type BuildKey, type BuildSettings, buildEngine, type Settings, settingsOf } from '../../share/experiment';
import type { Outcome } from '../model/compare';
import { type PlayerHandle, usePlayer } from './use-player';

/** 組み替えの欄に書いた、まだ当てはめていない文字 */
export type Drafts = Partial<Readonly<Record<BuildKey, string>>>;

/** 動かしている実験（docs/architecture.md 5.11、AD-24）。 */
export interface ExperimentHandle {
  readonly sample: SampleId;
  /** 組み替える前に、動かした結果。まだ組み替えていなければ null */
  readonly before: Outcome | null;
  readonly drafts: Drafts;
  readonly write: (key: BuildKey, text: string) => void;
  /** 見本を選ぶ。組み替えた値と、前の結果は消える */
  readonly choose: (sample: SampleId) => void;
  /** 値を変えて、始めからやり直す。いまの操作の値を、初めの値に引き継ぐ */
  readonly rebuild: (changes: Partial<BuildSettings>) => void;
}

function engineFrom(sample: SampleId, settings: Settings): Engine {
  const result = buildEngine(sample, settings);
  if (!result.ok) throw new Error(`組み替えの値が検査を通りません: ${JSON.stringify(result.diagnostics)}`);
  return result.engine;
}

export function useExperiment(first: SampleId): readonly [PlayerHandle, ExperimentHandle] {
  const handle = usePlayer(() => sampleEngine(first));
  const [{ sample, before, drafts }, setExperiment] = useState<Pick<ExperimentHandle, 'sample' | 'before' | 'drafts'>>({ sample: first, before: null, drafts: {} });

  const write: ExperimentHandle['write'] = (key, text) => setExperiment((now) => ({ ...now, drafts: { ...now.drafts, [key]: text } }));
  const choose: ExperimentHandle['choose'] = (next) => {
    setExperiment({ sample: next, before: null, drafts: {} });
    handle.open(sampleEngine(next));
  };
  const rebuild: ExperimentHandle['rebuild'] = (changes) => {
    const { player, comparer } = handle;
    if (!player.finish()) return;
    const settings = { ...settingsOf(player.engine.definition), ...player.record.state.controls, ...changes };
    // 当てはめた値のほかは、書きかけのまま残す
    const rest = Object.fromEntries(Object.entries(drafts).filter(([key]) => !Object.hasOwn(changes, key)));
    const { outcome } = comparer;
    // まだ動かしていないうちに続けて組み替えたら、動かした結果のほうを「前」に残す
    setExperiment({ sample, before: outcome.average.degrees > 0 ? outcome : (before ?? outcome), drafts: rest });
    handle.open(engineFrom(sample, settings));
  };
  return [handle, { sample, before, drafts, write, choose, rebuild }];
}
