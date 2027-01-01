import { helpParts } from '../../text/help';

/** 案内の、印（`[名前]`）の付いた文。画面にある名前を目立たせる（docs/architecture.md 5.13） */
export function Marked({ text }: { readonly text: string }) {
  return helpParts(text).map(({ kind, text: part }, i) => {
    if (kind === 'text') return part;
    return (
      <strong key={i} className="font-semibold text-accent">
        {part}
      </strong>
    );
  });
}
