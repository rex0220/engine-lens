// JSON の中の場所と、JSON のオブジェクト（docs/architecture.md 11.4）。

/** 名前と番号の列。`["intake.area"]` という名前の項目と、`["intake", "area"]` を区別できる。全体のことなら空 */
export type Path = readonly (string | number)[];
/** JSON のオブジェクト。中の値は、まだ検査していない */
export type Fields = Readonly<Record<string, unknown>>;

export const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);

/** 場所を、JavaScript の式のように書く。`cylinders[0].bore`・`intake["a b"]` */
export const writePath = (path: Path): string =>
  path.reduce<string>((text, key) => {
    if (typeof key === 'number') return `${text}[${key}]`;
    if (!/^\w+$/.test(key)) return `${text}[${JSON.stringify(key)}]`;
    return text === '' ? key : `${text}.${key}`;
  }, '');
