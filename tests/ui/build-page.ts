import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import type { SampleId } from '../../src/samples';
import { type Origin, settingsOf } from '../../src/share/experiment';
import { FIRST_LOOK } from '../../src/share/look';
import { BUILD_TEXTS, type Language } from '../../src/text';
import { laidOut } from '../../src/ui/model/json-text';
import { writtenOf } from '../../src/ui/model/opened';
import { createPlayer } from '../../src/ui/model/player';
import { full } from '../definitions';
import { engineOf, type Json } from '../helpers';
import { button, press, region } from './page';

// 「作る」の画面を、利用者と同じように動かす（docs/architecture.md 11.5）。名前は、読み上げの名前で探す。

export const t = BUILD_TEXTS.ja;
/** 作りかけを覚える、localStorage の鍵 */
export const KEY = 'engine-lens-draft';

/** 読み上げは、1 秒止まってから出る。その時計を、テストが進める */
export function withTimers(): void {
  beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
  afterEach(() => void vi.useRealTimers());
}
/** 断面図も描けるように、置いた場所の大きさを決める。happy-dom は、どれも 0 と答える */
export function withDrawing(): void {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 420, 400));
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly tell: () => void) {}
        observe(): void {
          this.tell();
        }
        disconnect(): void {}
      },
    );
  });
}
export const wait = (milliseconds: number): void => act(() => void vi.advanceTimersByTime(milliseconds));

export const enterBuild = (language: Language = 'ja'): void => press(BUILD_TEXTS[language].modes.names.build);
export const leaveBuild = (): void => press(t.modes.names.run);
export const run = (): void => press(t.bench.run);
export const canRun = (): boolean => !button(t.bench.run).disabled;
/** 動かせるかどうか。動かすボタンの説明でもある */
export const verdict = (): string => document.getElementById(button(t.bench.run).getAttribute('aria-describedby')!)!.textContent;

type Input = HTMLInputElement | HTMLTextAreaElement;
export const field = (name: string): Input => screen.getByRole<Input>('textbox', { name });
export const fieldOrNull = (name: string): Input | null => screen.queryByRole<Input>('textbox', { name });
export const pick = (name: string): HTMLSelectElement => screen.getByRole<HTMLSelectElement>('combobox', { name });
/** 打つ。欄にフォーカスを移してから、文字を変える */
export function type(name: string, text: string): void {
  const input = field(name);
  act(() => input.focus());
  fireEvent.change(input, { target: { value: text } });
}
export const leave = (): void => act(() => (document.activeElement as HTMLElement).blur());
/** ブラウザーと同じに、入れ方の種類を付けて、欄の文字を変える */
export function enter(input: Input, value: string, inputType: string, isComposing = false): void {
  // React の知らないところで、ブラウザーが欄の文字を変える
  act(() => Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!.call(input, value));
  fireEvent(input, new InputEvent('input', { bubbles: true, inputType, isComposing }));
}
/** 選ぶ。先にフォーカスを移す */
export function choosing(name: string, value: string): void {
  act(() => pick(name).focus());
  fireEvent.change(pick(name), { target: { value } });
}

/** 部品の欄を開いて、その部品を選ぶ */
export function openPart(name: string): void {
  press(t.contents.parts);
  press(name);
}
export const area = (): HTMLTextAreaElement => field(t.json.label) as HTMLTextAreaElement;
export function jsonText(): string {
  press(t.contents.json);
  return area().value;
}
export const json = (): Json => JSON.parse(jsonText());
/** JSON の欄に、まるごと書く */
export function write(text: string): void {
  press(t.contents.json);
  type(t.json.label, text);
}
/** JSON を書き換えて、1 回の変更にする */
export function rewrite(change: (json: Json) => void): void {
  const now = json();
  change(now);
  write(laidOut(now));
  leave();
}
/** 共有されたエンジンを開く */
export function share(change: (json: Json) => void, origin: Origin = { sample: 'idle-1', settings: settingsOf('idle-1') }): void {
  const definition = full('idle-1');
  change(definition);
  const written = writtenOf({ ...origin, origin, player: createPlayer(engineOf(definition)), look: FIRST_LOOK });
  if (!written.ok) throw new Error(written.why);
  history.replaceState(null, '', `/#${written.text}`);
  fireEvent(window, new Event('hashchange'));
}
/** 実験を写す */
export function copySample(sample: SampleId): void {
  fireEvent.change(pick(t.bench.source), { target: { value: sample } });
  press(t.bench.copy);
}

/** 検査の結果の文 */
export const checks = (): readonly string[] => [...document.querySelectorAll(`ul[aria-label="${t.check.list}"] > li`)].map(({ textContent }) => textContent);
/** 検査の結果を押す */
export const goto = (index: number): void => void fireEvent.click(document.querySelectorAll(`ul[aria-label="${t.check.list}"] button`)[index]!);
/** 出ている知らせと、読み上げの文。空のものは除く */
export const told = (): readonly string[] => [...document.querySelectorAll('[role="status"], [role="alert"]')].map(({ textContent }) => textContent).filter((text) => text !== '');
/** 作りかけの知らせの行 */
export const notice = (): string => document.querySelector('.told [role="status"]')!.textContent;
/** 保存の知らせ。無ければ null */
export const stored = (): string | null => screen.queryByRole('alert')?.textContent ?? null;
/** 容積の数の行 */
export const volumes = (): string => [...region(t.figure.title).querySelectorAll('p')].map(({ textContent }) => textContent).find((text) => text.includes(' cc')) ?? '';
/** 選んだ部品の、欄のまとまりの名前 */
export const partName = (): string | null => document.getElementById('build-part')?.getAttribute('aria-label') ?? null;

/** 修飾キーを押しながら打つ */
export const chord = (key: string, options: object = {}): void => void fireEvent.keyDown(document.activeElement!, { key, ctrlKey: true, ...options });
/** ファイルを選ぶ */
export function pickFile(file: File): void {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  fireEvent.change(input);
}
/** 後から届く結果（ファイル）を 1 つ待つ */
export const arrive = (): Promise<void> => act(async () => void (await new Promise((done) => setImmediate(done))));
