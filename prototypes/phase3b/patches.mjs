// 断面図の寸法の決め方の案（設計書 11.5、付録 I.2）。左の文字を、右に置き替える。
// ピストン: いつも内径 70 mm に拡大する。コンロッドが短いときは、部品の厚みを縮める。弁の模式の動きは、ピストンの手前で止める。
// 並びの図: 下の端を、クランクの大きさから決める。部品の厚みは、断面図と同じ割合で縮める。気筒の間は、番号の幅より狭めない。
// ベルトの拡大図: 弁の傘が枠の下に出るときだけ、枠の中身を上へずらす。
// ロータリー: いつも、頂点までを 60.2 mm に拡大する。
export const FIGURES = {
  'src/ui/model/cutaway.ts': [
    ["  if (engine.chambers.length === 1) return 1;\n", ''],
    ['export function bodyOf(engine: Engine): Body {', `/** 部品の厚みを縮める割合。クランクの中心から、下死点のピストンの軸までに、部品が入らないときだけ、1 より小さい */
const thinOf = ({ rod, stroke }: { readonly rod: number; readonly stroke: number }, enlargement: number): number => Math.min(1, ((rod - stroke / 2) * enlargement) / 60);
export function bodyOf(engine: Engine): Body {`],
    ['const headFor = (ratio: number): number => -(stroke / 2 + rod + CROWN + stroke / (ratio - 1));', 'const thin = thinOf({ rod, stroke }, 1);\n  const headFor = (ratio: number): number => -(stroke / 2 + rod + CROWN * thin + stroke / (ratio - 1));'],
    ['skirt: -(rod - stroke / 2 - 18),', 'skirt: -(rod - stroke / 2 - 18 * thin),\n    thin,\n    reach: stroke / 2,'],
    ['bottom: radius * largest + MARGIN,', 'bottom: Math.max(radius * largest, stroke / 2 + 13) + MARGIN,'],
    ['  readonly halfBore: number;\n', '  readonly halfBore: number;\n  readonly thin: number;\n  readonly reach: number;\n'],
    ['valveTrain === null ? (LIFT * valveAreaAt(chamber[valve], angle, engine.period)) / chamber[valve].area : valveTrain.liftAt(valve, angle) * 1000;',
      'valveTrain === null ? Math.min((LIFT * valveAreaAt(chamber[valve], angle, engine.period)) / chamber[valve].area, room) : valveTrain.liftAt(valve, angle) * 1000 * enlargement;'],
    ['  const liftOf = (valve: ValveName): number =>', `  const { stroke, compressionRatio } = pistonOf(engine).cylinder;
  /** 天井からピストンの上の面まで */
  const room = (stroke / (compressionRatio - 1) + pistonAt(angle).travel * 1000) * enlargement;
  const liftOf = (valve: ValveName): number =>`],
    ['crown: wrist - CROWN,', 'crown: wrist - CROWN * thinOf(pistonOf(engine).cylinder, enlargement),'],
  ],
  'src/ui/panels/Cutaway.tsx': [
    ['height={48} rx={3}', 'height={48 * body.thin} rx={3 * body.thin}'],
    ['${crown + 7}h${2 * body.halfBore - 2}m0 6h', '${crown + 7 * body.thin}h${2 * body.halfBore - 2}m0 ${6 * body.thin}h'],
    ['className="fill-none stroke-line" strokeWidth={2} />\n      <g transform', 'className="fill-none stroke-line" strokeWidth={2 * body.thin} />\n      <g transform'],
    ['sector(180, SPREAD, body.counterweight)', 'sector(180, SPREAD, body.counterweight * body.thin)'],
    ['<circle r={20} />', '<circle r={20 * body.thin} />'],
    ['className="stroke-crank" strokeWidth={26} strokeLinecap="round" />', 'className="stroke-crank" strokeWidth={26 * body.thin} strokeLinecap="round" />'],
    ['className="stroke-rod" strokeWidth={11} strokeLinecap="round" />', 'className="stroke-rod" strokeWidth={11 * body.thin} strokeLinecap="round" />'],
    ['<g className="fill-panel stroke-rod" strokeWidth={3}>', '<g className="fill-panel stroke-rod" strokeWidth={3 * body.thin}>'],
    ['<circle cy={wrist} r={7} />', '<circle cy={wrist} r={7 * body.thin} />'],
    ['cy={pin[1]} r={9} />', 'cy={pin[1]} r={9 * body.thin} />'],
    ['<circle r={6} className="fill-panel" />', '<circle data-pick="crank" r={6 * body.thin} className="fill-panel" />'],
    // 「作る」で押したときの部品（3bB-10）。いまの図で名前の付いていない形にだけ、印を足す。見える形は変わらない
    ['<g className="fill-block">', '<g data-pick="cylinder" className="fill-block">'],
    ['      <path d={`M${32 * side} ${head - 4}q0', "      <path data-pick={side < 0 ? 'intake' : 'exhaust'} d={`M${32 * side} ${head - 4}q0"],
    ['      <path d={`M${-body.halfBore + 1} ', '      <path data-pick="cylinder" d={`M${-body.halfBore + 1} '],
    ['<g transform={`rotate(${angle})`} className="fill-crank">', '<g data-pick="crank" transform={`rotate(${angle})`} className="fill-crank">'],
    ['<g className="fill-panel stroke-rod"', '<g data-pick="cylinder" className="fill-panel stroke-rod"'],
    ['<text x={PORT_NAME} y={head - 13}', '<text data-pick="intake" x={PORT_NAME} y={head - 13}'],
    ['<text x={70} y={head - 13}>', '<text data-pick="exhaust" x={70} y={head - 13}>'],
    ['<g className="fill-none stroke-here" strokeWidth={4}', '<g data-pick="crank" className="fill-none stroke-here" strokeWidth={4}'],
    ['<text {...(gap === null ?', '<text data-pick="crank" {...(gap === null ?'],
    ['L58 ${head + 24}h6`} className', 'L58 ${head + 24}h6`} data-pick="cylinder" className'],
  ],
  'src/ui/model/rotary.ts': [
    ['const at = ({ x, y }: PlanePoint): Vector => [x * 1000, -y * 1000];', 'let enlargement = 1;\nconst RADIUS = 60.2 * 0.001;\nconst at = ({ x, y }: PlanePoint): Vector => [x * 1000 * enlargement, -y * 1000 * enlargement];'],
    ['  const around = range(0, 358, 179);', '  enlargement = RADIUS / rotor.radius;\n  const around = range(0, 358, 179);'],
    ['const eccentricity = rotor.eccentricity * 1000;', 'const eccentricity = rotor.eccentricity * 1000 * enlargement;'],
    ['((rotor.radius / 2 + rotor.flank.height) * 1000 + 3', '((rotor.radius / 2 + rotor.flank.height) * 1000 * enlargement + 3'],
    ['  const bend = (rotor.flank.radius * 1000).toFixed(3);', '  enlargement = RADIUS / rotor.radius;\n  const bend = (rotor.flank.radius * 1000 * enlargement).toFixed(3);'],
  ],
  'src/ui/model/row.ts': [
    ['export function rowPlan({ chambers }: Engine, { highest }: Body,', `/** 気筒と気筒の間の、いちばん狭いもの（ピクセル）。番号と、燃えている印が入る幅 */
const CLOSEST = 26;
export function rowPlan({ chambers }: Engine, { highest, reach, thin }: Body,`],
    ['const tall = BELOW - highest;', '// クランクのピンと、腕の太さの半分が入るところまで。公開済みの並びでは、46 のまま\n  const below = Math.max(BELOW, reach + 11 * thin + 2);\n  const tall = below - highest;'],
    ['const pitch = Math.min(width / count, PITCH.most * scale);', 'const pitch = Math.min(width / count, Math.max(PITCH.most * scale, CLOSEST));'],
    ['bottom: axis + BELOW * scale,', 'bottom: axis + below * scale,'],
  ],
  'src/ui/panels/RowFigure.tsx': [
    ['  readonly halfBore: number;\n', '  readonly halfBore: number;\n  readonly thin: number;\n'],
    ['title, halfBore, head,', 'title, halfBore, thin, head,'],
    ['<rect data-part="piston" x={-halfBore + 3} y={crown} width={2 * halfBore - 6} height={PART.piston} rx={3}', '<rect data-part="piston" x={-halfBore + 3} y={crown} width={2 * halfBore - 6} height={PART.piston * thin} rx={3 * thin}'],
    ['strokeWidth={PART.web} strokeLinecap', 'strokeWidth={PART.web * thin} strokeLinecap'],
    ['strokeWidth={PART.rod} strokeLinecap', 'strokeWidth={PART.rod * thin} strokeLinecap'],
    ['strokeWidth={PART.shaft * scale} opacity', 'strokeWidth={PART.shaft * body.thin * scale} opacity'],
  ],
  'src/ui/panels/Closeup.tsx': [
    ['  const [face, crown] = [ceiling + lift * ZOOM, ceiling + (pose.crown - body.head) * ZOOM];\n', ''],
    ['  const ceiling = top + FRAME.roof;\n  /** 弁の下の面と、ピストンの上の面 */\n', ''],
    ['  const bottom = top + height;\n', `  const bottom = top + height;
  /** 弁が大きく開いて、傘が枠の下に出るときだけ、中身を上へずらす。天井は枠の外になる。すき間は、10 mm ぶんまで見せる */
  const ceiling = top + FRAME.roof - Math.max(top + FRAME.roof + lift * ZOOM + BELOW - bottom, 0);
  /** 弁の下の面と、ピストンの上の面 */
  const [face, crown] = [ceiling + lift * ZOOM, ceiling + (pose.crown - body.head) * ZOOM];
`],
    ['/** 太字の幅の、', '/** 弁の下の面から、枠の下の端まで、いつも空けておく長さ（mm） */\nconst BELOW = 10;\n/** 太字の幅の、'],
    ['<rect x={left} y={top} width={wide} height={FRAME.roof} className="fill-block" />', '<rect x={left} y={ceiling - FRAME.roof} width={wide} height={FRAME.roof} className="fill-block" />'],
  ],
  // 歯車が部屋の文字に重なる形（偏心量に比べて頂点が近い形）だけ、文字に縁取りを付ける。見本の形では、いまのまま
  'src/ui/panels/RotaryFigure.tsx': [
    ['<path d={exhaust} className="fill-port" />', '<path data-pick="exhaust" d={exhaust} className="fill-port" />'],
    ['<path d={housing} className="fill-panel" />', '<path data-pick="rotor" d={housing} className="fill-panel" />'],
    ['<path d={gear(2 * eccentricity, TEETH.fixed)}', '<path data-pick="crank" d={gear(2 * eccentricity, TEETH.fixed)}'],
    ['<circle r={4} className="fill-panel stroke-rod"', '<circle data-pick="crank" r={4} className="fill-panel stroke-rod"'],
    ['<circle cx={center[0]} cy={center[1]} r={2.2}', '<circle data-pick="crank" cx={center[0]} cy={center[1]} r={2.2}'],
    ['      <path d={`M${point([start + widthOf(name) + 3, height - FONT * 0.35])}', "      <path data-pick={height === FONT ? 'intake' : 'exhaust'} d={`M${point([start + widthOf(name) + 3, height - FONT * 0.35])}"],
    ['<text data-part="port-name" x={start}', "<text data-part=\"port-name\" data-pick={height === FONT ? 'intake' : 'exhaust'} x={start}"],
    ['className="cursor-pointer fill-canvas">', "className={`cursor-pointer fill-canvas${engine.rotor !== null && engine.rotor.radius / engine.rotor.eccentricity < 6.5 ? ' stroke-piston' : ''}`} {...(engine.rotor !== null && engine.rotor.radius / engine.rotor.eccentricity < 6.5 ? { strokeWidth: 3, style: { paintOrder: 'stroke' } } : {})}>"],
  ],
};
