// ブラウザーに覚えるもの（docs/architecture.md 5.9・11.4）。localStorage が使えないブラウザーの設定でも、覚えないだけで動く。

const PREFIX = 'engine-lens-';

export function recall(key: string): string | null {
  try {
    return localStorage.getItem(PREFIX + key);
  } catch {
    return null;
  }
}

/** 覚えられたか。覚えられなくても、画面は動く */
export function remember(key: string, value: string): boolean {
  try {
    localStorage.setItem(PREFIX + key, value);
    return true;
  } catch {
    return false;
  }
}

/** ほかのタブが、それを書いたら、書いた値を知らせる。消したときは知らせない。戻り値は、やめる関数 */
export function onWritten(key: string, tell: (value: string) => void): () => void {
  const listen = ({ key: changed, newValue }: StorageEvent): void => {
    if (changed === PREFIX + key && newValue !== null) tell(newValue);
  };
  addEventListener('storage', listen);
  return () => removeEventListener('storage', listen);
}
