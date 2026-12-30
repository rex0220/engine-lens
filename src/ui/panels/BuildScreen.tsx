import { type KeyboardEvent, type Ref, type RefObject, useCallback, useRef, useState, useSyncExternalStore } from 'react';
import type { Diagnostic, Engine, Fields, FuelName } from '../../engine';
import { type Model, MODELS, type SampleId } from '../../samples';
import { changeFuel, changeLayout } from '../../share/change';
import { type Origin, settingsOf } from '../../share/experiment';
import { type Difference, differencesOf, type Field, formOf, type PartKey, partsOf, spotOf } from '../../share/fields';
import type { LayoutId } from '../../share/layout';
import { type Language, nameFully, namePart } from '../../text';
import { readFile } from '../hooks/read-file';
import type { Checker } from '../hooks/use-check';
import type { Contents, DraftBox } from '../hooks/use-draft';
import { useLater } from '../hooks/use-later';
import { useSettled } from '../hooks/use-settled';
import { copyOf } from '../model/copy';
import type { Deed, Draft } from '../model/draft';
import { definitionOf, type OptionalKey, restored, withOptional, withValue } from '../model/edit';
import { fileNameFor } from '../model/files';
import { bytesOf, type JsonTrouble, laidOut, MAX_BYTES, nearestNode, nodeAt } from '../model/json-text';
import { BuildFigure } from './BuildFigure';
import { Button, Segments } from './Button';
import { CheckPanel, countsOf } from './CheckPanel';
import { JsonField, type JsonHandle } from './JsonField';
import { Panel } from './Panel';
import { type Editing, PartFields } from './PartFields';
import { changedNames, deedName, fieldId, kilobytes, LIMIT, PART_ID, switchId, valueText, VERDICT_ID, type Words, wordsFor } from './words';

// 「作る」（BLD-01〜10、docs/architecture.md 11.3〜11.5）。動いているエンジンには触れず、作りかけだけを変える。

/** いま動かしているもの。「写す」で選べる */
export interface Running {
  /** 名前。実験なら実験の名前、自分のエンジンなら、定義に書いてある名前 */
  readonly name: string;
  readonly copy: () => Draft;
}
/** 写した結果。`name` は、写したエンジンの名前 */
export interface Arrival {
  readonly told: 'first' | 'copied' | 'same';
  readonly name: string;
}
interface BuildScreenProps {
  readonly box: DraftBox;
  readonly checker: Checker;
  readonly running: Running;
  readonly language: Language;
  /** 操作の段。知らせを閉じたときと、選んだ後に、ここへフォーカスを移す */
  readonly benchRef: RefObject<HTMLElement | null>;
  /** 入る前に、動いているエンジンを写したときの知らせ。無ければ null */
  readonly arrival: Arrival | null;
  readonly onRun: (engine: Engine, origin: Origin) => void;
}

/** 「写す」の一覧で、いま動かしているものを指す値 */
const RUNNING = 'running';
/** 貼り付け（`InputEvent` の inputType）。上限を超えたら、作りかけを変えない */
const PASTES: readonly string[] = ['insertFromPaste', 'insertFromDrop'];
/** 動かせるかどうかを読み上げるまで、入力が止まっている時間（ミリ秒） */
const SETTLES = 1000;
const CONTENTS: readonly Contents[] = ['parts', 'json'];

/** 実験を写す */
export function copySample(sample: SampleId, { t, text }: Words): Draft {
  const origin: Origin = { sample, settings: settingsOf(sample) };
  return copyOf(definitionOf(origin), null, t.copyOf(text.samples[sample]), origin);
}
/** 初めに見つかった所へ、フォーカスを移す */
function focusFirst(ids: readonly string[]): void {
  const found = ids.map((id) => document.getElementById(id)).find((each) => each !== null);
  found?.scrollIntoView({ block: 'nearest' });
  found?.focus({ preventScroll: true });
}
/** 欄へ、フォーカスを移す。`optional` の欄が閉じていれば「計算する」へ、どちらも無ければ部品へ */
export const focusField = ({ place, optional }: Field, cylinder: number | null): void => focusFirst([fieldId(place, cylinder), ...(optional === undefined ? [] : [switchId(optional)]), PART_ID]);
/** 書き出す。サーバーには送らない（GEN-03） */
function download(text: string, name: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000); // すぐに放すと、書き出しが間に合わないブラウザーがある
}

export function BuildScreen({ box, checker, running, language, benchRef, arrival, onRun }: BuildScreenProps) {
  const { drafts, stored, contents, chosen, isEach } = useSyncExternalStore(box.subscribe, box.read);
  const check = useSyncExternalStore(checker.subscribe, checker.read);
  const { now, past, future } = drafts;
  const { readable, findings, engine } = check;
  const words = wordsFor(language);
  const { t, text } = words;
  const later = useLater();

  /** 書きかけか、日本語の変換中で、まだ JSON に入っていない文字があるか。ある間は、動かせない */
  const [isPending, setIsPending] = useState(false);
  /** 知らせ。言語を替えたら文も替わるように、文を作る関数で持つ。無ければ null。同じ文が続いても読み上げるように、番号を付ける */
  const [notice, setNotice] = useState<{ readonly write: ((words: Words) => string) | null; readonly turn: number }>({ write: arrival === null ? null : ({ t: { notices } }) => notices[arrival.told](arrival.name), turn: 0 });
  const tell = (write: ((words: Words) => string) | null): void => setNotice(({ turn }) => ({ write, turn: turn + 1 }));
  const [source, setSource] = useState<SampleId | typeof RUNNING>(RUNNING);
  const json = useRef<JsonHandle>(null);
  const files = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [undoButton, redoButton, openButton] = [useRef<HTMLButtonElement>(null), useRef<HTMLButtonElement>(null), useRef<HTMLButtonElement>(null)];

  const parts = readable === null ? [] : partsOf(readable.json);
  /** 選んだ部品が無くなっていれば、「全体」 */
  const part = parts.find(({ key }) => key === chosen) ?? parts[0];
  /** 知らせが、いまの作りかけのものか。調べている間は、前のもののこともある */
  const isFresh = findings.text === now.text;

  const change = (next: string | null, deed: Deed, typing: string | null = null): void => {
    tell(null);
    if (next !== null) box.change({ text: next, origin: now.origin }, deed, typing);
  };
  const write: Editing['onWrite'] = (field, cylinder, written, isWhole) => {
    if (readable !== null) change(withValue(readable, field, cylinder, written), { kind: 'field', field, form: formOf(readable.json), cylinder }, isWhole ? null : fieldId(field.place, cylinder));
  };
  /** 並びか燃料を替える。一緒に変わった欄の名前を、並べて知らせる（11.3） */
  const replace: Editing['onReplace'] = (field, value) => {
    if (readable === null) return;
    const before = readable.json;
    const after = field.place === 'layout' ? changeLayout(before, value as LayoutId, isEach) : changeFuel(before, value as FuelName);
    if (after === before) return;
    change(laidOut(after), { kind: 'field', field, form: formOf(after), cylinder: null });
    const differences = differencesOf(before, after);
    if (changedNames(words, differences, field).length > 0) tell((each) => each.t.notices.changed(changedNames(each, differences, field)));
  };
  const switchOn = (name: OptionalKey, isOn: boolean): void => {
    const field = part?.fields.find(({ optional }) => optional === name);
    if (readable === null || field === undefined) return;
    change(withOptional(readable, name, isOn, definitionOf(now.origin)[name]), { kind: 'field', field, form: formOf(readable.json), cylinder: null });
  };
  /** 写した元の値に戻す。押したボタンは消えるので、その欄へ移る */
  const restore = (difference: Difference): void => {
    if (readable === null) return;
    const { field, form, cylinder, before } = difference;
    change(restored(readable, difference, definitionOf(now.origin)), { kind: 'restore', field, form, cylinder });
    const { json: was } = readable;
    tell((each) => {
      const name = nameFully(each.t, field, form, cylinder);
      return before === undefined ? each.t.notices.removed(name) : each.t.notices.restored(name, valueText(each, field, before, was));
    });
    later(() => focusField(field, cylinder));
  };
  const drop: Editing['onDrop'] = (field, cylinder, value) => {
    if (readable === null) return;
    const form = formOf(readable.json);
    tell((each) => each.t.notices.dropped(nameFully(each.t, field, form, cylinder), value));
  };
  const typeJson = (next: string, inputType: string): boolean => {
    const isPaste = PASTES.includes(inputType);
    const bytes = bytesOf(next);
    if (isPaste && bytes > MAX_BYTES) {
      tell((each) => each.t.notices.large(kilobytes(bytes), LIMIT));
      return false;
    }
    const isWhole = isPaste || inputType === 'insertReplacementText' || inputType.startsWith('deleteBy');
    change(next, { kind: isPaste ? 'paste' : 'json' }, isWhole ? null : 'json');
    return true;
  };

  /** 元に戻すか、やり直す。押したボタンが押せなくなったら、もう一方へ移る */
  const move = (isUndo: boolean): void => {
    const step = isUndo ? past.at(-1) : future[0];
    if (step === undefined) return;
    if (isUndo) box.undo();
    else box.redo();
    const { deed } = step;
    tell((each) => each.t.notices[isUndo ? 'undone' : 'redone'](deedName(each, deed)));
    later(() => {
      const [own, other] = isUndo ? [undoButton.current, redoButton.current] : [redoButton.current, undoButton.current];
      if (own?.disabled === true && (document.activeElement === own || document.activeElement === document.body)) other?.focus();
    });
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.nativeEvent.isComposing) return;
    const key = event.key.toLowerCase();
    const isRedo = (key === 'z' && event.shiftKey) || (key === 'y' && event.ctrlKey);
    if (key !== 'z' && !isRedo) return;
    event.preventDefault();
    const { activeElement } = document;
    if (isPending && activeElement instanceof HTMLElement) {
      // 書きかけの文字があれば、まずそれを捨てる
      activeElement.blur();
      activeElement.focus();
      return;
    }
    move(!isRedo);
  };

  /** 作りかけをまるごと替えて、知らせる。同じものなら、「元に戻す」で戻る先が無いので、そう言う */
  const bring = (next: Draft, kind: 'copy' | 'file', nameOf: (words: Words) => string): void => {
    const before = box.read().drafts.now;
    box.change(next, { kind });
    const told = box.read().drafts.now === before ? 'same' : kind === 'copy' ? 'copied' : 'loaded';
    tell((each) => each.t.notices[told](nameOf(each)));
  };
  const copy = (): void => {
    if (source === RUNNING) bring(running.copy(), 'copy', () => running.name);
    else bring(copySample(source, words), 'copy', (each) => each.text.samples[source]);
  };
  const load = async (file: File): Promise<void> => {
    const picked = box.pick();
    const result = await readFile(file);
    const state = picked();
    if (state === 'replaced') return;
    // 読む間に変えたものを、置き換えない（3bD-01）
    if (result.ok && state === 'changed') tell((each) => each.t.notices.passed(file.name));
    else if (result.ok) bring({ text: result.text, origin: box.read().drafts.now.origin }, 'file', () => file.name);
    else if (result.why === 'large') tell((each) => each.t.notices.large(kilobytes(result.bytes), LIMIT));
    else tell((each) => each.t.notices[result.why === 'not-text' ? 'notText' : 'unreadable']);
  };
  /** ほかのタブのものか、読めない保存と、どちらを残すかを選んだ。押したボタンは消えるので、操作の段へ移る */
  const settle = (isKept: boolean): void => {
    if (isKept) box.keep();
    const isRead = isKept || box.adopt();
    if (isRead) tell((each) => each.t.stored[isKept ? 'kept' : 'adopted']);
    benchRef.current?.focus({ preventScroll: true });
  };

  /** JSON の欄を開いて、その範囲を選ぶ */
  const openJson = (from = 0, to = from): void => {
    box.show({ contents: 'json' });
    later(() => json.current?.reveal(from, to));
  };
  const goHeading = (): void => heading.current?.focus();
  const goTrouble = (trouble: JsonTrouble): void => (isFresh ? openJson('at' in trouble ? trouble.at : 0) : goHeading());
  /** 検査の結果から、その欄か、JSON の行へ移る。欄で直せないものは、JSON へ。もうその場所が無ければ、検査の題名へ（11.5） */
  const goFound = (diagnostic: Diagnostic): void => {
    if (readable === null) return isFresh ? openJson() : goHeading();
    const spot = spotOf(diagnostic);
    const place = parts.find(({ key }) => key === spot?.part);
    if (spot !== null && place !== undefined && (spot.field === null ? diagnostic.code === 'unsupported' : place.fields.includes(spot.field))) {
      const { field, cylinder } = spot;
      box.show({ contents: 'parts', chosen: place.key });
      later(() => (field === null ? focusFirst([PART_ID]) : focusField(field, field.kind === 'ids' ? cylinder : null)));
      return;
    }
    const { where } = diagnostic;
    if (!isFresh && nodeAt(readable.root, where) === null) return goHeading();
    const { from, to } = nearestNode(readable.root, where);
    // 項目が足りないだけのときに、JSON の全部を選ばない
    openJson(from, from === readable.root.from ? from : to);
  };

  const counts = countsOf(findings, words);
  const verdict = counts ?? (isPending ? t.check.unfinished : t.check.ok);
  const heard = useSettled(check.isWorking ? '' : verdict, SETTLES);
  const onLeave = useCallback(() => box.leave(), [box]);
  const editing: Editing | null =
    readable === null
      ? null
      : {
          readable,
          origin: definitionOf(now.origin),
          isEach,
          isWrong: (field: Field, cylinder: number | null) =>
            isFresh &&
            findings.found.some((each) => {
              const spot = spotOf(each);
              return spot?.field === field && (field.kind !== 'ids' || spot.cylinder === (cylinder ?? 0));
            }),
          onWrite: write,
          onReplace: replace,
          onSwitch: switchOn,
          onRestore: restore,
          onSizing: (next) => box.show({ isEach: next }),
          onPending: setIsPending,
          onDrop: drop,
          onLeave,
          words,
        };
  const pickPart = (key: PartKey): void => {
    if (parts.some((each) => each.key === key)) box.show({ contents: 'parts', chosen: key }); // いまの JSON に無い部品なら、何も起きない
  };
  const form = formOf(readable?.json ?? ({} satisfies Fields));
  const button = 'rounded border border-changed px-2 leading-5 font-semibold whitespace-nowrap text-changed hover:bg-raised';
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5" onKeyDown={onKeyDown}>
      <section ref={benchRef as Ref<HTMLElement>} tabIndex={-1} aria-label={t.modes.build} className="flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-md border border-line bg-panel px-2.5 py-1.5">
        <Button
          tone="run"
          disabled={engine === null || isPending}
          describedBy={VERDICT_ID}
          onClick={() => {
            if (engine === null) return;
            box.leave();
            onRun(engine, now.origin);
          }}
        >
          {t.bench.run}
        </Button>
        <span id={VERDICT_ID} className={`text-sm font-semibold ${check.isSlow || (counts === null && isPending) ? 'text-changed' : counts === null ? 'text-ok' : 'text-error'}`}>
          {check.isSlow ? t.check.working : verdict}
        </span>
        <div className="flex gap-1.5">
          <Button ref={undoButton} disabled={past.length === 0} onClick={() => move(true)}>
            {t.bench.undo}
          </Button>
          <Button ref={redoButton} disabled={future.length === 0} onClick={() => move(false)}>
            {t.bench.redo}
          </Button>
        </div>
        <div className="flex min-w-0 items-center gap-1.5">
          <select
            aria-label={t.bench.source}
            value={source}
            onChange={({ target }) => setSource(target.value as typeof source)}
            className="w-80 min-w-0 rounded border border-line bg-raised px-1.5 py-1 text-sm font-semibold text-ink"
          >
            <option value={RUNNING}>{t.bench.running(running.name)}</option>
            {(Object.keys(MODELS) as Model[]).map((model) => (
              <optgroup key={model} label={text.models[model]}>
                {MODELS[model].map((id) => (
                  <option key={id} value={id}>
                    {text.samples[id]}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <Button onClick={copy}>{t.bench.copy}</Button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button onClick={() => download(now.text, fileNameFor(readable?.json))}>{t.bench.save}</Button>
          <Button onClick={() => files.current?.click()}>{t.bench.load}</Button>
        </div>
        <input
          ref={files}
          type="file"
          accept=".json,application/json"
          tabIndex={-1}
          aria-hidden="true"
          className="hidden"
          onChange={({ target }) => {
            const [file] = target.files ?? [];
            if (file !== undefined) void load(file);
            target.value = ''; // 同じファイルを続けて選んでも、読めるように
          }}
        />
        <p role="status" className="sr-only">
          {heard}
        </p>
        <p role="status" className="sr-only">
          {check.isSlow ? t.check.working : ''}
        </p>
      </section>
      {/* 欄を離れた瞬間に出ても、下の欄がずれて、押そうとしたものを外さないように、場所を取っておく */}
      <div className="told text-xs leading-5 wrap-anywhere">
        <p role="status" className="text-changed">
          {notice.write === null ? null : <span key={notice.turn}>{notice.write(words)}</span>}
        </p>
        {notice.write === null ? <p className="text-faint">{t.bench.note}</p> : null}
      </div>
      {stored === 'ok' ? null : (
        <div role="alert" className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-changed bg-panel px-2.5 py-1 text-xs text-changed">
          <span className="min-w-0 flex-[1_1_16rem]">{t.stored[stored]}</span>
          {stored === 'elsewhere' ? (
            <button type="button" onClick={() => settle(false)} className={button}>
              {t.stored.adopt}
            </button>
          ) : null}
          {stored === 'failed' ? null : (
            <button type="button" onClick={() => settle(true)} className={button}>
              {t.stored[stored === 'elsewhere' ? 'keep' : 'overwrite']}
            </button>
          )}
        </div>
      )}
      <main className="build">
        <BuildFigure engine={check.last} isStale={counts !== null} chosen={part?.key ?? chosen} onPick={pickPart} language={language} words={words} />
        <Panel
          title={t.contents.title}
          area="contents"
          scrolls
          onLost={() => (document.getElementById(PART_ID) ?? openButton.current)?.focus()}
          tools={
            <>
              <Segments label={t.contents.title} current={contents} choices={CONTENTS.map((key) => ({ key, label: t.contents[key] }))} onChoose={(key) => box.show({ contents: key })} isCompact />
              {contents === 'json' || part === undefined ? null : (
                <Segments label={t.contents.choose} current={part.key} choices={parts.map(({ key }) => ({ key, label: namePart(t, key, form) }))} onChoose={(key) => box.show({ chosen: key })} isCompact isDense />
              )}
            </>
          }
        >
          {contents === 'json' ? (
            <JsonField handle={json} text={now.text} isWrong={findings.trouble !== null} onChange={typeJson} onPending={setIsPending} onLeave={onLeave} words={words} />
          ) : editing === null || part === undefined ? (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <p className="text-changed">{t.entry.broken}</p>
              <Button ref={openButton} className="py-0.5" onClick={() => (findings.trouble === null ? openJson() : goTrouble(findings.trouble))}>
                {t.entry.openJson}
              </Button>
            </div>
          ) : (
            // 部品を替えたら、欄も作り直す。書きかけの文字を、ほかの部品の欄に残さない
            <PartFields key={part.key} part={part} editing={editing} />
          )}
        </Panel>
        <CheckPanel findings={findings} last={check.last} language={language} headingRef={heading} onLost={goHeading} onTrouble={goTrouble} onFound={goFound} words={words} />
      </main>
    </div>
  );
}
