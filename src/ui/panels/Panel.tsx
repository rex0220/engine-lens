import type { ReactNode } from 'react';

interface PanelProps {
  readonly title: string;
  /** 並びでの場所（layout.css） */
  readonly area?: string;
  /** 入り切らないときに、中だけを送るか */
  readonly scrolls?: boolean;
  readonly children: ReactNode;
}

/** パネルの枠。見出しと中身を持つ、画面の 1 区画。 */
export function Panel({ title, area = '', scrolls = false, children }: PanelProps) {
  return (
    <section aria-label={title} className={`flex min-h-0 min-w-0 flex-col rounded-md border border-line bg-panel px-2.5 py-1.5 ${area}`}>
      <h2 className="text-[0.8125rem] leading-5 font-semibold text-muted">{title}</h2>
      <div className={`min-h-0 flex-1 ${scrolls ? 'scroll-pane' : ''}`}>{children}</div>
    </section>
  );
}

/** まだ作っていない欄（docs/architecture.md 5.6）。 */
export function NotYet({ title, area, note }: { readonly title: string; readonly area?: string; readonly note: string }) {
  return (
    <Panel title={title} {...(area === undefined ? {} : { area })}>
      <p className="text-sm text-faint">{note}</p>
    </Panel>
  );
}
