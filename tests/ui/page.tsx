import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { StrictMode } from 'react';
import type { SampleId } from '../../src/samples';
import { type Language, TEXTS } from '../../src/text';
import { App } from '../../src/ui/App';
import { frame, isBooked } from './setup';

// 画面全体を描いて、利用者と同じように動かす。名前は、読み上げの名前で探す。

export function show(): void {
  render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
export const button = (name: string): HTMLButtonElement => screen.getByRole('button', { name });
/** 押す。押せないボタンなら、間違いとして止める */
export function press(name: string): void {
  if (button(name).disabled) throw new Error(`ボタン「${name}」を押せません`);
  fireEvent.click(button(name));
}
export const slider = (name: string): HTMLInputElement => screen.getByRole<HTMLInputElement>('slider', { name });
export const slide = (name: string, value: number): void => void fireEvent.change(slider(name), { target: { value: String(value) } });
export const choose = (sample: SampleId, language: Language = 'ja'): void => select(new RegExp(`^${TEXTS[language].sample}`), sample);
/** 動きが終わるまで、描画を進める */
export function settle(): void {
  for (let count = 0; isBooked(); count += 1) {
    if (count > 5000) throw new Error('動きが終わりません');
    frame();
  }
}
export const pass = (frames: number): void => {
  for (let count = 0; count < frames; count += 1) frame();
};
/** 計測の値。名前から引く */
export const meter = (name: string): string => within(screen.getByRole('region', { name: '計測' })).getByText(name, { selector: 'dt' }).nextElementSibling!.textContent;
/** 履歴の「いま / 最新」 */
export const history = (): string => slider('履歴').getAttribute('aria-valuetext')!;
/** 図。大きくても小さくても、同じ名前で探せる */
export const figure = (name: RegExp = /^断面図/): SVGSVGElement => screen.getByRole('img', { name }) as unknown as SVGSVGElement;
/** 図の部品。断面図のほかは、図の名前を渡す */
export const part = (name: string, of?: RegExp): Element | null => figure(of).querySelector(`[data-part="${name}"]`);
/** 進めないわけ。読み上げで知らせるもの */
export const reason = (): string => within(region('解説')).getByRole('status').textContent;
/** 欄 */
export const region = (name: string): HTMLElement => screen.getByRole('region', { name });
export const select = (name: string | RegExp, value: string): void => void fireEvent.change(screen.getByRole('combobox', { name }), { target: { value } });

export const dialogOrNull = (): HTMLDialogElement | null => document.querySelector('dialog');
export function dialog(): HTMLDialogElement {
  const found = dialogOrNull();
  if (found === null) throw new Error('案内が開いていません');
  return found;
}
/** `?` を押す。クリックではボタンにフォーカスが移らないブラウザーと同じに、フォーカスは動かさない */
export function openHelp(name = '使い方'): HTMLDialogElement {
  press(name);
  return dialog();
}
/** Esc。ブラウザーは cancel を出し、止められなければ閉じる */
export function pressEscape(): void {
  const element = dialog();
  act(() => {
    if (element.dispatchEvent(new Event('cancel', { cancelable: true }))) element.close();
  });
}
/** 案内のほかの画面。自動で付く ID は、案内を開くと番号がずれるので、除く */
export function background(): string {
  const page = document.body.cloneNode(true) as HTMLElement;
  page.querySelector('dialog')?.remove();
  return page.innerHTML.replace(/_r_[0-9a-z]+_/g, 'id');
}
