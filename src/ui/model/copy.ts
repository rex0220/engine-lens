import { type Controls, type Fields, FORMAT, isFields, VERSION } from '../../engine';
import type { Origin } from '../../share/experiment';
import type { Draft } from './draft';
import { laidOut } from './json-text';

// エンジンを写して、作りかけを作る（BLD-01、docs/architecture.md 11.5）。

/** `definition` を写す。`controls` は、いまの操作の値で、始めの値にする。`origin` は、組み立てたときの値で、いまの操作の値は混ぜない */
export function copyOf(definition: Fields, controls: Controls | null, name: string, origin: Origin): Draft {
  const start = { ...(isFields(definition.start) ? definition.start : {}), ...controls };
  return { text: laidOut({ format: FORMAT, version: VERSION, ...definition, name, start }), origin };
}
