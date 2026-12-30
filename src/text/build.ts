import { type Diagnostic, type Fields, writePath } from '../engine';
import { type Field, type Form, formOf, type PartKey, spotOf } from '../share/fields';
import type { buildJa } from './build-ja';

// 「作る」の、部品・欄・知らせの場所の名前（BLD-04、docs/architecture.md 11.3・11.4）。

export type BuildText = typeof buildJa;

/** 部品の名前。ロータリーなら、その形の名前 */
export const namePart = ({ parts, rotaryParts }: BuildText, part: PartKey, { isRotary }: Form): string => (isRotary && Object.hasOwn(rotaryParts, part) ? rotaryParts[part as keyof typeof rotaryParts] : parts[part]);
/** 欄の名前。軽油の進角は、噴射の時期（7.4）。`cylinder` は、気筒の ID なら、何番目か（0 から数える） */
export function nameField({ fields, timing, idOf }: BuildText, { place, kind }: Field, { fuel, isSingle }: Form, cylinder: number | null = null): string {
  if (kind === 'ids' && cylinder !== null && !isSingle) return idOf(cylinder + 1);
  return place === 'start.advance' && fuel === 'diesel' ? timing : fields[place];
}
/** 欄だけを文の中に書くときの名前。吸気と排気で同じ名前の欄には、部品の名前を付ける */
export function nameFully(text: BuildText, field: Field, form: Form, cylinder: number | null = null): string {
  const name = nameField(text, field, form, cylinder);
  const [section] = field.place.split('.');
  return (section === 'intake' || section === 'exhaust') && field.place !== 'intake.throttleArea' ? text.inside(namePart(text, section, form), name) : name;
}
/** 知らせの場所。部品と欄の名前で書き、欄に無ければ、JSON の中の場所を書く。`json` は、検査したもの */
export function namePlace(text: BuildText, diagnostic: Diagnostic, json: unknown): string {
  const spot = spotOf(diagnostic);
  if (spot !== null) {
    const form = formOf(json as Fields);
    const part = namePart(text, spot.part, form);
    return spot.field === null ? part : text.inside(part, nameField(text, spot.field, form, spot.cylinder));
  }
  const path = writePath(diagnostic.where);
  if (path === '') return text.places.all;
  return path === 'format' || path === 'version' ? text.places[path] : path;
}
