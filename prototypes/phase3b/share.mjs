// 自分のエンジンの定義を URL に入れる書き方の、3 つの案の比べ（SHR-07、設計書 11.7、付録 I.5）。
import { deflateRawSync } from 'node:zlib';
import { writeOwn } from './own.mjs';

const base64 = (bytes) => Buffer.from(bytes).toString('base64url');
/** 書く値と、名前。採用した書き方（own.mjs）の表から作る */
const itemsOf = (definition) => writeOwn(definition).split(',').map((each) => [each.slice(0, each.indexOf(':')), each.slice(each.indexOf(':') + 1)]);
/** 案 1（採用）: いまの `set` と同じ、`名前:値` */
export const named = writeOwn;
/** 案 2: 決まった順に、値だけ */
export const listed = (definition) => itemsOf(definition).map(([, value]) => value).join();
/** 案 3: 空白を省いた JSON を縮める（Watch Lens のやり方） */
export const deflated = (definition) => base64(deflateRawSync(JSON.stringify(definition), { level: 9 }));
