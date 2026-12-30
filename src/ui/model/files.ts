// 書き出すファイルの名前（BLD-08、docs/architecture.md 11.4）。Watch Lens のものを写して直した。読むほうは hooks/read-file.ts。

const SUFFIX = '.json';
/** 名前を読めないか、何も残らないときの名前 */
const USUAL = 'engine-lens';
/** 名前の長さの上限（文字） */
const MOST = 40;
/** ファイルの名前に使えない文字と、Windows で使えない名前 */
const BARRED = /[\\/:*?"<>|\p{Cc}\p{Cs}\p{Bidi_Control}\u2028\u2029]/gu;
const RESERVED = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\..*)?$/i;

/** 名前の両端から除く文字。長い名前でも時間がかからないように、前と後ろから 1 文字ずつ見る */
const LOOSE = /[\s.-]/;
function trimmed(text: string): string {
  let [from, to] = [0, text.length];
  while (from < to && LOOSE.test(text[from] ?? '')) from += 1;
  while (to > from && LOOSE.test(text[to - 1] ?? '')) to -= 1;
  return text.slice(from, to);
}

/** 書き出すファイルの名前。エンジンの名前から作る */
export function fileNameFor(json: unknown): string {
  const name = typeof json === 'object' && json !== null && 'name' in json && typeof json.name === 'string' ? json.name : '';
  const plain = trimmed([...trimmed(name.replace(BARRED, '-'))].slice(0, MOST).join(''));
  return `${plain === '' || RESERVED.test(plain) ? USUAL : plain}${SUFFIX}`;
}
