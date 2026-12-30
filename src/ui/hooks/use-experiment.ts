import { useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import type { Engine } from '../../engine';
import type { SampleId } from '../../samples';
import { build, type BuildKey, type BuildSettings, isWeightKey, type Origin, type Settings, settingsFrom, type WeightKey } from '../../share/experiment';
import { type LayoutId, ROTARY } from '../../share/layout';
import { type Look, lookFor } from '../../share/look';
import type { Outcome } from '../model/compare';
import { type Notice, type Opened, openStart, openSteps, writtenOf } from '../model/opened';
import { createPlayer } from '../model/player';
import { createTrials, type Trial } from '../model/trials';
import { pace } from './pace';
import { addressText, addressWith, clearAddress, useAddressChange } from './use-address';
import { type PlayerHandle, usePlayer } from './use-player';

/** 書きかけの名前。質量とおもりは、ピストンとロータリーで別のものなので、分けて控える（AD-57） */
type DraftKey = BuildKey | `${typeof ROTARY}-${WeightKey}`;
export const draftKeyOf = (key: BuildKey, layout: LayoutId): DraftKey => (layout === ROTARY && isWeightKey(key) ? `${ROTARY}-${key}` : key);
/** 組み替えの欄に書いた、まだ当てはめていない文字 */
export type Drafts = Partial<Readonly<Record<DraftKey, string>>>;

/** 画面。「動かす」か「作る」 */
export type Screen = 'run' | 'build';

interface Experiment {
  readonly screen: Screen;
  readonly sample: SampleId;
  /** 自分のエンジンを動かしているなら、その写した元。実験なら null */
  readonly origin: Origin | null;
  /** その自分のエンジンは、共有 URL から開いたものか */
  readonly isShared: boolean;
  /** 自分のエンジンの写した元を動かした結果。まだ動かしていないか、実験なら null（AD-64） */
  readonly trial: Trial | null;
  /** 組み替える前に、動かした結果。まだ組み替えていなければ null */
  readonly before: Outcome | null;
  readonly drafts: Drafts;
  /** 見え方。見本を選び直しても、組み替えても引き継ぐ。気筒の数が変わったときに、合わないところだけを直す（2aB-02） */
  readonly look: Look;
  readonly notice: Notice | null;
}

/** 動かしている実験（docs/architecture.md 5.11・5.12、AD-24）。 */
export interface ExperimentHandle extends Experiment {
  readonly write: (key: DraftKey, text: string) => void;
  /** 見本を選ぶ。組み替えた値と、前の結果は消える */
  readonly choose: (sample: SampleId) => void;
  /** 値を変えて、始めからやり直す。いまの操作の値を、初めの値に引き継ぐ */
  readonly rebuild: (changes: Partial<BuildSettings>) => void;
  /** 「作る」へ入る。動いているエンジンは止まり、記録は残る */
  readonly enter: () => void;
  /** 「動かす」へ戻る。止まった所から続けられる */
  readonly leave: () => void;
  /** 作ったエンジンに替えて、「動かす」へ移る。初めの状態で止まっている */
  readonly runOwn: (engine: Engine, origin: Origin) => void;
  readonly see: (changes: Partial<Look>) => void;
  readonly closeNotice: () => void;
  /**
   * いまの記録と見え方の URL をコピーし、できたかを返す。できなければ、知らせを出す。
   * 待つ間に、もう一度コピーするか、別の実験や URL を開いたら null で、何も出さない
   */
  readonly copy: () => Promise<boolean | null>;
}

/** ページを開いたときの画面（5.12）。`waiting` は、これから区切って開く、自分のエンジンの共有 URL（11.7）。無ければ null */
interface First {
  readonly opened: Opened;
  readonly waiting: string | null;
}
function openPage(): First {
  const text = addressText();
  if (text === '') return { opened: openStart(), waiting: null };
  const step = openSteps(text).next();
  if (step.done !== true) return { opened: openStart({ kind: 'checking' }), waiting: text };
  const { value: opened } = step;
  return { opened: typeof opened === 'string' ? openStart({ kind: 'problem', problem: opened, isStart: true }) : opened, waiting: null };
}
const experimentOf = ({ sample, origin, look, notice }: Opened, trial: Trial | null = null): Experiment => ({ screen: 'run', sample, origin, isShared: origin !== null, trial, look, notice, before: null, drafts: {} });

export function useExperiment(): readonly [PlayerHandle, ExperimentHandle] {
  const [{ opened: first, waiting }] = useState(openPage);
  const handle = usePlayer(first.player, first.settings, first.look.cylinder);
  const [experiment, setExperiment] = useState(() => experimentOf(first));
  const { sample, origin, before, drafts, look } = experiment;
  const [trials] = useState(createTrials);
  const change = (changes: Partial<Experiment>): void => setExperiment((now) => ({ ...now, ...changes }));
  /** コピーの番号。替わっていたら、前のコピーの結果は出さない（1F-01） */
  const turn = useRef(0);
  /** 開いている URL の番号。替わっていたら、前の URL は開かない */
  const opening = useRef(0);

  /** いまの実験を離れる。1 区間でも動かしていたら、結果を覚える（AD-64） */
  const depart = (): void => {
    turn.current += 1;
    opening.current += 1;
    const { player, comparer, settings } = handle;
    if (origin !== null || !player.hasRun) return;
    if (player.motion === 'skip') player.pause(); // そこまでの記録で終わる
    const outcome = comparer.finish();
    if (outcome.average.degrees > 0) trials.keep({ origin: { sample, settings }, engine: player.engine, outcome });
  };
  const trialOf = (from: Origin | null): Trial | null => (from === null ? null : trials.of(from));
  const show = (opened: Opened): void => {
    depart();
    setExperiment(experimentOf(opened, trialOf(opened.origin)));
    handle.open(opened.player, opened.settings, opened.look.cylinder);
  };
  /** URL を開く。自分のエンジンは、検査が終わるまで、画面はそのままで待つ（11.4）。`isStart` は、代わりに標準のアイドルを出しているか */
  const openAddress = (text: string, isStart: boolean): void => {
    turn.current += 1;
    const mine = (opening.current += 1);
    pace(openSteps(text), {
      isWanted: () => mine === opening.current,
      onWait: () => change({ notice: { kind: 'checking' } }),
      onDone: (opened) => (typeof opened === 'string' ? change({ notice: { kind: 'problem', problem: opened, isStart } }) : show(opened)),
    });
  };
  useAddressChange((text) => (text === '' ? show(openStart()) : openAddress(text, false)));
  const openWaiting = useEffectEvent(() => {
    if (waiting !== null) openAddress(waiting, true);
  });
  // 描く前に始める。その場で終われば、標準のアイドルを見せない
  useLayoutEffect(() => {
    openWaiting();
    return () => void (opening.current += 1);
  }, []);
  /** 始めからやり直す。アドレスに残っている、前に開いた状態は消す */
  const restart = (engine: Engine, settings: Settings, changes: Pick<Experiment, 'sample' | 'origin' | 'before' | 'drafts'>): void => {
    depart();
    const fitted = lookFor(look, engine.chambers.length);
    change({ ...changes, isShared: false, trial: trialOf(changes.origin), screen: 'run', look: fitted, notice: null });
    handle.open(createPlayer(engine), settings, fitted.cylinder);
    clearAddress();
  };

  const write: ExperimentHandle['write'] = (key, text) => setExperiment((now) => ({ ...now, drafts: { ...now.drafts, [key]: text } }));
  const choose: ExperimentHandle['choose'] = (next) => {
    const { engine, settings } = build(next);
    restart(engine, settings, { sample: next, origin: null, before: null, drafts: {} });
  };
  const rebuild: ExperimentHandle['rebuild'] = (changes) => {
    const { player, comparer } = handle;
    if (!player.finish()) return;
    const settings = { ...handle.settings, ...player.record.state.controls, ...changes };
    // 当てはめた値のほかは、書きかけのまま残す。質量とおもりは、もう片方の形の控えも消す
    const applied = (Object.keys(changes) as BuildKey[]).flatMap((key) => [key, draftKeyOf(key, ROTARY)]);
    const rest = Object.fromEntries(Object.entries(drafts).filter(([key]) => !applied.some((each) => each === key)));
    const outcome = comparer.finish();
    // まだ動かしていないうちに続けて組み替えたら、動かした結果のほうを「前」に残す
    restart(build(sample, settings).engine, settings, { sample, origin: null, before: outcome.average.degrees > 0 ? outcome : (before ?? outcome), drafts: rest });
  };
  const enter = (): void => {
    turn.current += 1; // コピーの途中なら、その知らせは出さない
    handle.act((player) => player.stop());
    change({ screen: 'build' });
  };
  const leave = (): void => change({ screen: 'run' });
  const runOwn: ExperimentHandle['runOwn'] = (engine, from) => restart(engine, settingsFrom(engine.definition), { sample: from.sample, origin: from, before: null, drafts: {} });
  const see: ExperimentHandle['see'] = (changes) => {
    // 解説も、すぐその気筒のものに書き直す（2aB-04）
    if (changes.cylinder !== undefined) handle.teller.see(changes.cylinder);
    setExperiment((now) => ({ ...now, look: { ...now.look, ...changes } }));
  };
  const closeNotice = (): void => change({ notice: null });
  const copy: ExperimentHandle['copy'] = async () => {
    const mine = (turn.current += 1);
    handle.act((player) => player.release()); // つまみの値は、先に記録にする
    const written = writtenOf({ sample, settings: handle.settings, origin, player: handle.player, look });
    if (!written.ok) {
      change({ notice: { kind: written.why === 'long' ? 'too-long' : 'too-far' } });
      return false;
    }
    const { isShort } = written;
    const address = addressWith(written.text);
    let isCopied = true;
    try {
      await navigator.clipboard.writeText(address);
    } catch {
      isCopied = false; // 許されていないか、https でない
    }
    if (mine !== turn.current) return null;
    const notice: Notice | null = isCopied ? (isShort ? { kind: 'short' } : null) : { kind: 'manual', address, isShort };
    // 知らせることが無くても、URL を開いている途中なら、それは消さない
    setExperiment((now) => ({ ...now, notice: notice ?? (now.notice?.kind === 'checking' ? now.notice : null) }));
    return isCopied;
  };
  return [handle, { ...experiment, write, choose, rebuild, enter, leave, runOwn, see, closeNotice, copy }];
}
