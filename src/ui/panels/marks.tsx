// 図に置く、火と衝突の印（docs/architecture.md 5.7・7.5・8.5・9.5）。どれも、真ん中を原点に描く。

interface MarkProps {
  readonly x: number;
  readonly y: number;
  /** 大きさの割合。1 なら、縦 14 ほど */
  readonly scale?: number;
  readonly part?: string;
}
const placeOf = ({ x, y, scale = 1 }: MarkProps): string => `translate(${x} ${y})${scale === 1 ? '' : ` scale(${scale})`}`;

/** 火花 */
export const Spark = (props: MarkProps) => (
  <path data-part={props.part ?? 'spark'} transform={placeOf(props)} d="M0 -11L2.6 -3.6L10.5 -3.4L4.2 1.4L6.5 9L0 4.4L-6.5 9L-4.2 1.4L-10.5 -3.4L-2.6 -3.6z" className="fill-spark stroke-burning" strokeWidth={1.5} />
);
/** 炎。燃えていることと、自然着火 */
export const Flame = (props: MarkProps) => (
  <path data-part={props.part ?? 'flame'} transform={placeOf(props)} d="M0.5 -7C3.5 -4 5 -1.5 5 1.5A5 5 0 0 1 -5 1.5C-5 -0.5 -4 -2 -3 -3C-2.6 -2 -2 -1.4 -1.2 -1.2C-1.6 -3.4 -1 -5.4 0.5 -7z" className="fill-burning" />
);
/** 縁を付けた炎。燃えているガスの色の上でも見えるようにする */
export const EdgedFlame = (props: MarkProps) => (
  <g className="stroke-panel" strokeWidth={1.5} style={{ paintOrder: 'stroke' }}>
    <Flame {...props} />
  </g>
);
/** ノッキング。跳ねる圧力の形 */
export const Jolt = (props: MarkProps) => (
  <g data-part={props.part ?? 'jolt'} transform={placeOf(props)} className="fill-none" strokeLinecap="round" strokeLinejoin="round">
    <path d="M-6 3L-3 -4L0 3L3 -4L6 3" className="stroke-panel" strokeWidth={4.5} />
    <path d="M-6 3L-3 -4L0 3L3 -4L6 3" className="stroke-spark" strokeWidth={2} />
  </g>
);
/** 噴射。左の 1 点から、右へ広がる */
export const Jet = (props: MarkProps) => (
  <g data-part={props.part ?? 'jet'} transform={placeOf(props)} className="fill-none" strokeLinecap="round">
    <path d="M-5 0L5 -4M-5 0H6M-5 0L5 4" className="stroke-panel" strokeWidth={4} />
    <path d="M-5 0L5 -4M-5 0H6M-5 0L5 4" className="stroke-ink" strokeWidth={1.6} />
  </g>
);
/** 弁とピストンの衝突。火花の星とは、形を変える */
export const Cross = (props: MarkProps) => (
  <g data-part={props.part ?? 'cross'} transform={placeOf(props)} className="fill-none" strokeLinecap="round">
    <path d="M-7 -7L7 7M7 -7L-7 7" className="stroke-ink" strokeWidth={7} />
    <path d="M-7 -7L7 7M7 -7L-7 7" className="stroke-error" strokeWidth={4} />
  </g>
);
