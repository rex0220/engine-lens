// 断面図の寸法の決め方の案（設計書 11.5、付録 I.2）。左の文字を、右に置き替える。
// ピストン: いつも内径 70 mm に拡大する。コンロッドが短いときは、部品の厚みを縮める。弁の模式の動きは、ピストンの手前で止める。
// ロータリー: いつも、頂点までを 60.2 mm に拡大する。
export const FIGURES = {
  'src/ui/model/cutaway.ts': [
    ["  if (engine.chambers.length === 1) return 1;\n", ''],
    ['export function bodyOf(engine: Engine): Body {', `/** 部品の厚みを縮める割合。クランクの中心から、下死点のピストンの軸までに、部品が入らないときだけ、1 より小さい */
const thinOf = ({ rod, stroke }: { readonly rod: number; readonly stroke: number }, enlargement: number): number => Math.min(1, ((rod - stroke / 2) * enlargement) / 60);
export function bodyOf(engine: Engine): Body {`],
    ['const headFor = (ratio: number): number => -(stroke / 2 + rod + CROWN + stroke / (ratio - 1));', 'const thin = thinOf({ rod, stroke }, 1);\n  const headFor = (ratio: number): number => -(stroke / 2 + rod + CROWN * thin + stroke / (ratio - 1));'],
    ['skirt: -(rod - stroke / 2 - 18),', 'skirt: -(rod - stroke / 2 - 18 * thin),\n    thin,'],
    ['bottom: radius * largest + MARGIN,', 'bottom: Math.max(radius * largest, stroke / 2 + 13) + MARGIN,'],
    ['  readonly halfBore: number;\n', '  readonly halfBore: number;\n  readonly thin: number;\n'],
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
    ['<circle r={6} className="fill-panel" />', '<circle r={6 * body.thin} className="fill-panel" />'],
  ],
  'src/ui/model/rotary.ts': [
    ['const at = ({ x, y }: PlanePoint): Vector => [x * 1000, -y * 1000];', 'let enlargement = 1;\nconst RADIUS = 60.2 * 0.001;\nconst at = ({ x, y }: PlanePoint): Vector => [x * 1000 * enlargement, -y * 1000 * enlargement];'],
    ['  const around = range(0, 358, 179);', '  enlargement = RADIUS / rotor.radius;\n  const around = range(0, 358, 179);'],
    ['const eccentricity = rotor.eccentricity * 1000;', 'const eccentricity = rotor.eccentricity * 1000 * enlargement;'],
    ['((rotor.radius / 2 + rotor.flank.height) * 1000 + 3', '((rotor.radius / 2 + rotor.flank.height) * 1000 * enlargement + 3'],
    ['  const bend = (rotor.flank.radius * 1000).toFixed(3);', '  enlargement = RADIUS / rotor.radius;\n  const bend = (rotor.flank.radius * 1000 * enlargement).toFixed(3);'],
  ],
  // 歯車が部屋の文字に重なる形（偏心量に比べて頂点が近い形）だけ、文字に縁取りを付ける。見本の形では、いまのまま
  'src/ui/panels/RotaryFigure.tsx': [
    ['className="cursor-pointer fill-canvas">', "className={`cursor-pointer fill-canvas${engine.rotor !== null && engine.rotor.radius / engine.rotor.eccentricity < 6.5 ? ' stroke-piston' : ''}`} {...(engine.rotor !== null && engine.rotor.radius / engine.rotor.eccentricity < 6.5 ? { strokeWidth: 3, style: { paintOrder: 'stroke' } } : {})}>"],
  ],
};
