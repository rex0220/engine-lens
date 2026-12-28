import { memo } from 'react';
import { type ChamberState, type Engine, inspect, isDiesel, isHydrogen, shake, type State, type Stroke } from '../../engine';
import { canAutoignite, collisionOf, delayOf, eventOf, happenedIn, isBackfire, narrowerOf, passedIn, phaseOf } from '../../explain';
import { clearanceText, delayWords, type Text } from '../../text';
import { degrees, force, ignitionDelay, mass } from '../../text/format';
import type { Size } from '../hooks/use-size';
import { type Body, bodyOf, type Pose, poseOf, polar, VALVE, type Vector } from '../model/cutaway';
import type { Shown } from '../model/reel';
import { FONT, widthOf } from './chart';
import { Closeup } from './Closeup';
import { Cross, EdgedFlame, Jolt } from './marks';

/** 描く範囲の幅の下限（mm）。狭いところでは、縦のほうを余らせる */
const LEAST_WIDTH = 280;
/** シリンダーの壁の厚み */
const WALL = 11;
/** 釣り合いおもりの、広がりの半分（度） */
const SPREAD = 65;
/** 回る向きの矢印の、半径と、両端の角度 */
const ARROW = { radius: 66, from: 100, to: 150 } as const;
const SHAFT: Vector = [-92, 0];
/** 台を揺らす力の矢印の、いちばん長いときの長さと、先の大きさ（mm） */
const SHAKE = { longest: 74, head: 15 } as const;
/** 燃焼室の横に書く、ガスの名前の左の端（mm） */
const NAME = 68;
/** 吸気管の側に書く文字の、右の端（mm） */
const PORT_NAME = -70;
/** 太字の幅の、ふつうの字に対する割合の見積もり */
const BOLD = 1.08;

/** 行程の色 */
export const GAS: Readonly<Record<Stroke, string>> = {
  intake: 'var(--color-intake)',
  compression: 'var(--color-compression)',
  expansion: 'var(--color-expansion)',
  exhaust: 'var(--color-exhaust)',
};

const point = ([x, y]: Vector): string => `${x} ${y}`;
/** 中心から、`angle` の向きへ左右に `spread` ずつ広がる扇形 */
const sector = (angle: number, spread: number, radius: number): string => `M0 0L${point(polar(angle - spread, radius))}A${radius} ${radius} 0 0 1 ${point(polar(angle + spread, radius))}z`;

/** 動かないところ: シリンダーと、上のふた。 */
const Block = memo(function Block({ head, skirt, halfBore }: Body) {
  const outer = halfBore + WALL;
  return (
    <g className="fill-block">
      <path d={`M${-outer} ${head}h${WALL}V${skirt}h${-WALL}zM${halfBore} ${head}h${WALL}V${skirt}h${-WALL}z`} />
      <path d={`M${-outer} ${head}v-34h${2 * outer}v34h${-WALL - 3}v-4h${-2 * (halfBore - 3)}v4z`} />
    </g>
  );
});

/** 弁と、その通り道。開いていれば、通り道に色を付ける。`side` は、左が -1、右が 1 */
function Valve({ side, head, lift, color }: { readonly side: -1 | 1; readonly head: number; readonly lift: number; readonly color: string }) {
  return (
    <>
      <path d={`M${32 * side} ${head - 4}q0 -18 ${34 * side} -18v10q${-12 * side} 0 ${-12 * side} 8z`} fill={lift > 0 ? color : 'var(--color-port)'} opacity={0.85} />
      <path data-part={side < 0 ? 'intake' : 'exhaust'} transform={`translate(${18 * side} ${head + lift})`} d={VALVE} className="fill-valve" />
    </>
  );
}

/** 点火プラグか、噴射ノズル（7.5）。先は、燃焼室の天井に少し出る */
const Tip = ({ head, isNozzle }: { readonly head: number; readonly isNozzle: boolean }) => (
  <path data-part={isNozzle ? 'nozzle' : 'plug'} d={isNozzle ? `M-5 ${head - 40}h10v24l-3 8v8l-2 3l-2 -3v-8l-3 -8z` : `M-3 ${head - 40}h6v36l-1 5h-4l-1 -5z`} className="fill-ink" />
);
/** 噴いた軽油の霧。ノズルの先から、左右へ */
const Mist = ({ head }: { readonly head: number }) => (
  <path data-part="mist" transform={`translate(0 ${head + 3})`} d="M4 0.5L30 1.5M3.5 2L27 9M-4 0.5L-30 1.5M-3.5 2L-27 9" className="fill-none stroke-ink" strokeWidth={2.4} strokeLinecap="round" strokeDasharray="0.1 4.2" />
);

/** 水素のノズルの長さと、先の高さ。吸気管では天井から上へ、作動室の横では天井から下へ（mm） */
const [NOZZLE, PORT, DIRECT] = [22, 20, 6];
/** 水素の噴射ノズル（8.5）。吸気管の上から中へ向くか、シリンダーの壁から作動室へ向く */
const HydrogenNozzle = ({ head, isDirect }: { readonly head: number; readonly isDirect: boolean }) => (
  <path
    data-part={isDirect ? 'direct-nozzle' : 'port-nozzle'}
    transform={isDirect ? `translate(-35 ${head + DIRECT}) rotate(-90)` : `translate(-52 ${head - PORT})`}
    d={`M-4 -${NOZZLE}h8v${NOZZLE - 12}l-2 5v5l-2 2l-2 -2v-5l-2 -5z`}
    className="fill-ink"
  />
);
/** 直噴した水素。ノズルの先から、作動室の中へ */
const Plume = ({ head }: { readonly head: number }) => (
  <path data-part="plume" transform={`translate(-34 ${head + DIRECT})`} d="M3 0L44 -1M3 0.8L40 11M2 1.6L31 21" className="fill-none stroke-ink" strokeWidth={2.4} strokeLinecap="round" strokeDasharray="0.1 4.2" />
);
/** 熱い所。排気弁の傘に付いて、弁と一緒に動く。色は温度によらない */
const HotSpot = ({ x, y }: { readonly x: number; readonly y: number }) => <circle data-part="hot-spot" cx={x} cy={y} r={3.2} className="fill-hot stroke-ink" strokeWidth={1.2} />;
/** 吸気側へ戻るガス。吸気管の中を、外へ */
const Backflow = ({ head }: { readonly head: number }) => {
  const line = `M-36 ${head - 8}Q-41 ${head - 14.5} -50 ${head - 14.5}H-64M-58 ${head - 20}L-64 ${head - 14.5}L-58 ${head - 9}`;
  return (
    <g data-part="backflow" className="fill-none" strokeLinecap="round" strokeLinejoin="round">
      <path d={line} className="stroke-panel" strokeWidth={6} />
      <path d={line} className="stroke-burning" strokeWidth={3} />
    </g>
  );
};

/** 往復する部品と、回る部品。 */
function Moving({ body, pose: { angle, pin, wrist, crown } }: { readonly body: Body; readonly pose: Pose }) {
  return (
    <>
      <rect data-part="piston" x={-body.halfBore + 0.5} y={crown} width={2 * body.halfBore - 1} height={48} rx={3} className="fill-piston" />
      <path d={`M${-body.halfBore + 1} ${crown + 7}h${2 * body.halfBore - 2}m0 6h${2 - 2 * body.halfBore}`} className="fill-none stroke-line" strokeWidth={2} />
      <g transform={`rotate(${angle})`} className="fill-crank">
        <circle r={20} />
        {body.counterweight > 0 ? <path d={sector(180, SPREAD, body.counterweight)} /> : null}
      </g>
      <path data-part="crank" d={`M0 0L${point(pin)}`} className="stroke-crank" strokeWidth={26} strokeLinecap="round" />
      <path data-part="rod" d={`M${point(pin)}L0 ${wrist}`} className="stroke-rod" strokeWidth={11} strokeLinecap="round" />
      <g className="fill-panel stroke-rod" strokeWidth={3}>
        <circle cy={wrist} r={7} />
        <circle cx={pin[0]} cy={pin[1]} r={9} />
      </g>
      <circle r={6} className="fill-panel" />
    </>
  );
}

/** バランサー軸。クランクと逆の向きに、同じ速さで回る。 */
function Shaft({ weight, angle }: { readonly weight: number; readonly angle: number }) {
  return (
    <g data-part="shaft" transform={`translate(${point(SHAFT)}) rotate(${-angle})`}>
      <circle r={9} className="fill-crank" />
      <path d={sector(180, 90, weight)} className="fill-shaft" />
      <circle r={3.5} className="fill-panel" />
    </g>
  );
}

/** 回っている向き。速さが 0 なら、何も描かない。 */
function TurnArrow({ omega }: { readonly omega: number }) {
  if (omega === 0) return null;
  const [from, to] = omega > 0 ? [ARROW.from, ARROW.to] : [ARROW.to, ARROW.from];
  const tip = polar(to, ARROW.radius);
  return (
    <g className="fill-none stroke-here" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round">
      <path data-part="arrow" d={`M${point(polar(from, ARROW.radius))}A${ARROW.radius} ${ARROW.radius} 0 0 ${omega > 0 ? 1 : 0} ${point(tip)}`} />
      <path transform={`translate(${point(tip)}) rotate(${omega > 0 ? to : to + 180})`} d="M-9 -7L0 0L-9 7" />
    </g>
  );
}

/** 台を揺らす力（UI-09）。クランクの中心から、力の向きへ出す。`share` は、いちばん長いときに対する割合。 */
function ShakeArrow({ angle, share }: { readonly angle: number; readonly share: number }) {
  const length = SHAKE.longest * share;
  const head = Math.min(SHAKE.head, length);
  return (
    <path
      data-part="shake"
      transform={`rotate(${angle})`}
      d={`M-3 0V${head - length}H${-head * 0.6}L0 ${-length}L${head * 0.6} ${head - length}H3V0z`}
      className="fill-shake stroke-panel"
      strokeWidth={2.5}
      style={{ paintOrder: 'stroke' }}
    />
  );
}

interface CutawayProps {
  readonly engine: Engine;
  readonly shown: Shown;
  /** 描く気筒（0 から数える） */
  readonly cylinder: number;
  readonly size: Size;
  /** 小さい図か。文字を出さない */
  readonly isSmall: boolean;
  /** 台を揺らす力の矢印の基準（N）。矢印を出さないなら null */
  readonly strongest: number | null;
  /** 見せ終えた区間で、吸気中に付いた火のために、吸気側へ戻ったガス（kg）。見せている途中か、水素でなければ null */
  readonly returned: number | null;
  readonly text: Text;
}

/** いまのガスの名前。行程か、燃えていれば「燃焼中」、噴いた軽油が火を待っていれば「着火待ち」 */
export function gasName(engine: Engine, state: State, text: Text, cylinder = 0): string {
  const { stroke, burning } = inspect(engine, state, cylinder);
  if (phaseOf(state.chambers[cylinder] as ChamberState) === 'waiting') return text.waiting;
  return burning ? text.burning : text.strokes[stroke];
}
/** 気筒の番号を添えた文字。1 気筒なら、そのまま */
export const withCylinder = ({ chambers }: Engine, cylinder: number, detail: string, text: Text): string => (chambers.length > 1 ? text.cylinder.detail(cylinder + 1, detail) : detail);

/** 断面図（UI-03・UI-11・UI-17・UI-18・UI-19）。 */
export function Cutaway({ engine, shown, cylinder, size, isSmall, strongest, returned, text }: CutawayProps) {
  const t = text.cutaway;
  const { state } = shown;
  const body = bodyOf(engine);
  const pose = poseOf(engine, state, cylinder);
  const { stroke, stopped, burning } = inspect(engine, state, cylinder);
  const isWaiting = phaseOf(state.chambers[cylinder] as ChamberState) === 'waiting';
  const color = isWaiting ? 'var(--color-waiting)' : burning ? 'var(--color-burning)' : GAS[stroke];
  const { spark, injection, ignition, knock } = happenedIn(shown, cylinder);
  const { definition } = engine;
  const isDirect = definition.fuel === 'hydrogen' && definition.supply === 'direct';
  const passed = isHydrogen(engine) ? passedIn(engine, shown, cylinder) : [];
  const injected = eventOf(passed, 'injection', cylinder);
  const isLitInIntake = eventOf(passed, 'intake-ignition', cylinder) !== null;
  // 量は、その区間を見せ終えてから書く（2cB-07）
  const backfire = isBackfire(returned) ? { name: t.backfire, amount: mass(returned) } : null;
  const supplied = injected !== null && shown.elapsed === null ? { name: t.hydrogen, amount: mass(injected.injected) } : null;
  const delay = ignition === null ? null : delayOf(engine, state, ignition, cylinder);
  const { angle: turned, time } = delay === null ? { angle: null, time: '' } : delayWords(delay);
  const waited = t.delay.text(turned, time);
  const newsWith = (waitedLines: readonly string[]): readonly string[] => [...(delay === null ? [] : [t.delay.title, ...waitedLines]), ...(knock === null ? [] : [t.knock])];
  // 火花より前の自然着火は、図には炎の印だけなので、読み上げに名前を足す（2bD-06）
  const early = ignition !== null && delay === null ? [text.wave.ignitions.early] : [];
  const byHotSpot = [...(isLitInIntake ? [text.wave.ignitions.intake] : []), ...[backfire, supplied].flatMap((each) => (each === null ? [] : [t.amount(each.name, each.amount)]))];
  /** 弁とピストン（9.5）。計算しない実験では null */
  const gap = narrowerOf(engine, state);
  const collision = collisionOf(engine, state);
  const contact = gap === null ? [] : [collision === null ? t.belt.gap(gap.valve, clearanceText(gap, text)) : t.belt.hit(collision.valves)];
  const gas = gasName(engine, state, text, cylinder);
  const { head } = body;

  const height = body.bottom - body.top;
  const width = Math.max(LEAST_WIDTH, (height * size.width) / size.height);
  /** 図の 1 mm が、画面の何ピクセルか */
  const scale = Math.min(size.width / width, size.height / height);
  // どの行程の名前も入る大きさにする。行程が替わっても、大きさは変わらない
  const written = [...Object.values(text.strokes), text.burning, ...(isDiesel(engine) ? [text.waiting, t.delay.title, t.delay.text(degrees(10.5), ignitionDelay(0.00999))] : canAutoignite(engine) ? [t.knock] : isHydrogen(engine) ? [t.backfire] : [])];
  const longest = Math.max(...written.map(widthOf)) * BOLD;
  /** 名前を書ける幅（ピクセル） */
  const room = (width / 2 - NAME) * scale;
  const fitting = (room * FONT) / longest;
  const font = Math.max(Math.min(11 * scale, 16, fitting), 12) / scale;
  const fits = (line: string, space: number): boolean => (widthOf(line) * BOLD * font * scale) / FONT <= space;
  /** ガスの名前の下に書く、この区間で起きたこと。動きを追わなくても、着いた図で読める（2bB-04）。1 行に入らなければ、角度と時間を分ける */
  const news = newsWith(turned === null || fits(waited, room) ? [waited] : [turned, time]);
  /** 吸気管の側に書く、名前と量。1 行に入らなければ、分ける */
  const linesOf = ({ name, amount }: { readonly name: string; readonly amount: string }): readonly string[] => (fits(t.amount(name, amount), (width / 2 + PORT_NAME) * scale) ? [t.amount(name, amount)] : [name, amount]);
  const { vertical, horizontal } = shake(engine, state);
  const shaking = Math.hypot(vertical, horizontal);
  /** 揺らす力の、名前と大きさの 2 行の、1 行目の高さ。文字が大きくなる低い図でも、2 行目が下に切れないところまで上げる */
  const shakeName = Math.min(ARROW.radius + font / 2, body.bottom - font * 1.5);
  /** バランサー軸の名前。拡大図の数値と重ならないように、軸の左か、入らなければ下に書く（9.5） */
  const shaftName = fits(t.shaft, (width / 2 + SHAFT[0] - body.shaftWeight - 6) * scale) ? { x: SHAFT[0] - body.shaftWeight - 4, y: SHAFT[1] + font * 0.35 } : { x: SHAFT[0] + 20, y: SHAFT[1] + body.shaftWeight + font * 1.15 };
  // 当たったところから先へは回らないので、向きの代わりに書く（9.5）
  const turning = collision !== null ? text.valves.collision : stopped ? t.stopped : state.omega === 0 ? t.still : state.omega < 0 ? t.reversed : null;

  return (
    <svg viewBox={`${-width / 2} ${body.top} ${width} ${height}`} role="img" aria-label={t.describe(withCylinder(engine, cylinder, gas, text), [...newsWith([waited]), ...early, ...byHotSpot, ...contact])} className="block size-full">
      <circle data-part="flywheel" r={body.flywheel} className="fill-flywheel stroke-line" strokeWidth={2} />
      <circle data-part="mark" cx={polar(pose.angle + 90, body.flywheel - 8)[0]} cy={polar(pose.angle + 90, body.flywheel - 8)[1]} r={3.5} className="fill-muted" />
      <rect data-part="gas" x={-body.halfBore} y={head} width={2 * body.halfBore} height={pose.crown - head} fill={color} opacity={0.78} />
      <Block {...body} />
      <Valve side={-1} head={head} lift={pose.intake} color="var(--color-intake)" />
      <Valve side={1} head={head} lift={pose.exhaust} color="var(--color-exhaust)" />
      {isHydrogen(engine) ? <HotSpot x={18} y={head + pose.exhaust - 1.5} /> : null}
      <Tip head={head} isNozzle={isDiesel(engine)} />
      {isHydrogen(engine) ? <HydrogenNozzle head={head} isDirect={isDirect} /> : null}
      <Moving body={body} pose={pose} />
      {body.shaftWeight > 0 ? <Shaft weight={body.shaftWeight} angle={pose.angle} /> : null}
      <TurnArrow omega={collision === null ? state.omega : 0} />
      {/* まだ 1 区間も進めていなければ、いまの力が基準になる */}
      {strongest === null || shaking === 0 ? null : <ShakeArrow angle={(Math.atan2(horizontal, vertical) * 180) / Math.PI} share={shaking / Math.max(strongest, shaking)} />}
      {/* 火花の印。点火した区間の、点火の角度から後にだけ出す */}
      {spark ? (
        <path data-part="spark" transform={`translate(0 ${head + 2})`} d="M0 -11L2.6 -3.6L10.5 -3.4L4.2 1.4L6.5 9L0 4.4L-6.5 9L-4.2 1.4L-10.5 -3.4L-2.6 -3.6z" className="fill-spark stroke-burning" strokeWidth={1.5} />
      ) : null}
      {injection && isDiesel(engine) ? <Mist head={head} /> : null}
      {ignition === null ? null : [-25, -11, 11, 25].map((x, i) => <EdgedFlame key={x} x={x} y={head + (i % 3 === 0 ? 5 : 8)} scale={0.85} part="ignition" />)}
      {knock === null ? null : [-23, 23].map((x) => <Jolt key={x} x={x} y={head + 6} scale={1.3} part="knock" />)}
      {injected === null ? null : <Plume head={head} />}
      {isLitInIntake ? <EdgedFlame x={18} y={head + pose.exhaust + 8} part="intake-ignition" /> : null}
      {backfire === null ? null : <Backflow head={head} />}
      {gap === null || isSmall ? null : <Closeup body={body} pose={pose} gap={gap} width={width} scale={scale} font={font} text={text} />}
      {collision?.valves.map((valve) => <Cross key={valve} x={valve === 'intake' ? -18 : 18} y={head + pose[valve]} scale={isSmall ? 1.6 : 1} part="collision" />)}
      {isSmall ? null : (
        <g fontSize={font} className="fill-ink">
          <path d={`M30 ${head + Math.min((pose.crown - head) / 2, 20)}L58 ${head + 24}h6`} className="fill-none stroke-ink" strokeWidth={1} />
          <text data-part="gas-name" x={NAME} y={head + 24 + font * 0.35} fontWeight={700}>
            {gas}
          </text>
          {news.map((line, i) => (
            <text key={line} data-part="news" x={NAME} y={head + 24 + font * (0.35 + 1.25 * (i + 1))} fontWeight={700}>
              {line}
            </text>
          ))}
          {/* 「吸気」の下の、作動室の横のノズルの高さから書く。上に書くと、低い図で切れる */}
          {[supplied, backfire].flatMap((each) => (each === null ? [] : linesOf(each))).map((line, i) => (
            <text key={i} data-part="port-news" x={PORT_NAME} y={head + Math.max(DIRECT + font * 0.35, font * 1.25 - 13) + font * 1.25 * i} textAnchor="end" fontWeight={700}>
              {line}
            </text>
          ))}
          <g className="fill-muted">
            <text x={PORT_NAME} y={head - 13} textAnchor="end">
              {t.intake}
            </text>
            <text x={70} y={head - 13}>
              {t.exhaust}
            </text>
            {body.shaftWeight > 0 ? (
              <text {...(gap === null ? { x: SHAFT[0] + 20, y: SHAFT[1] - 36 } : shaftName)} textAnchor="end">
                {t.shaft}
              </text>
            ) : null}
          </g>
          {strongest === null ? null : (
            <g textAnchor="end">
              <text x={-62} y={shakeName} className="fill-muted">
                {t.shake}
              </text>
              <text data-part="shake-size" x={-62} y={shakeName + font * 1.2} fontWeight={700}>
                {force(shaking)}
              </text>
            </g>
          )}
          {turning === null ? null : (
            <text data-part="turning" x={62} y={ARROW.radius + font / 2} fontWeight={700} className="fill-changed">
              {turning}
            </text>
          )}
        </g>
      )}
    </svg>
  );
}
