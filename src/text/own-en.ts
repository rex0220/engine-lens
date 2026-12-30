import type { Text } from './index';

// 自分のエンジンと、共有されたエンジンでだけ、替える英語の文（docs/architecture.md 11.6）。形は own-ja.ts と同じ。

export const ownEn = (base: Text): Text => ({
  ...base,
  changes: { ...base.changes, title: 'Changed from the original', standard: (value) => ` (original ${value})` },
  compare: { ...base.compare, title: 'The original and the current results' },
  cutaway: { ...base.cutaway, enlarged: () => 'The bore is always drawn at the same width.' },
  rotary: { ...base.rotary, note: `${base.rotary.note} The distance to the apex is always drawn at the same length.` },
  story: {
    ...base.story,
    hydrogen: { ...base.story.hydrogen, assumed: 'The temperature of the hot spot is a value you set.' },
    belt: {
      ...base.story.belt,
      assumed: 'The valve lift is a value you set. The angle of a tooth and the shapes (closed valves flush with the roof, a flat piston) are assumed.',
      blocked: (canGoBack) => `A valve is touching the piston, so the crank cannot move. Changing the controls does not help. ${canGoBack ? 'Press “◀ Step Back”, or change' : 'Change'} the belt slip on the Build screen and run the engine again.`,
    },
  },
  values: { ...base.values, omitted: omittedFor(base.values.omitted) },
});

const omittedFor = (omitted: Text['values']['omitted']): Text['values']['omitted'] =>
  Object.fromEntries(Object.entries(omitted).map(([key, text]) => [key, text.replace('This experiment does not calculate', 'For this engine, Engine Lens does not calculate')])) as typeof omitted;
