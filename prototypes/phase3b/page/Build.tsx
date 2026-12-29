import { type MouseEvent, useMemo, useState } from 'react';
import { type Engine, initialState, parseEngine } from '../../../src/engine';
import { SAMPLES } from '../../../src/samples';
import { sampleEngine } from '../../../src/share/experiment';
import { LANGUAGES, type Language, textFor } from '../../../src/text';
import { useSize } from '../../../src/ui/hooks/use-size';
import { Button, Segments } from '../../../src/ui/panels/Button';
import { Cutaway } from '../../../src/ui/panels/Cutaway';
import { HelpButton } from '../../../src/ui/panels/HelpButton';
import { Panel } from '../../../src/ui/panels/Panel';
import { RotaryFigure } from '../../../src/ui/panels/RotaryFigure';
import { type Field, get, type Json, partsOf, put } from './fields';
import { Timing } from './Timing';
import './build.css';

const INPUT = 'rounded border border-line bg-raised px-1 leading-5 text-ink';
const NAMES = {
  ja: { modes: ['動かす', '作る'], run: 'このエンジンを動かす', undo: '元に戻す', redo: 'やり直す', copy: '写す', now: 'いま動かしている実験', save: 'ファイルに書き出す', load: 'ファイルから読む', ok: '動かせます', no: '動かせません', tabs: ['部品', 'JSON'], check: '検査', old: '図は、検査を通った最後の形です。', caption: '寸法と時期は、値のとおりです。気筒の太さをいつも同じにして描き、部品の厚みと弁の動きは模式です。', size: (one: string, all: string, room: string) => `1 気筒 ${one}・合計 ${all}・燃焼室 ${room}`,
    notes: ['この値での結末は、確かめていません。部品の強さと、回転数の限界も、計算していません。', 'ノッキングを計算していません。「追加の計算」でオクタン価を入れると、計算します。', '弁とピストンのすき間を計算していません。「追加の計算」でベルトを入れると、計算します。'], kinds: ['エラー', '未対応', '注意'], range: (r: string) => r },
  en: { modes: ['Run', 'Build'], run: 'Run this engine', undo: 'Undo', redo: 'Redo', copy: 'Copy from', now: 'The engine now running', save: 'Save to a file', load: 'Open a file', ok: 'Ready to run', no: 'Cannot run', tabs: ['Parts', 'JSON'], check: 'Checks', old: 'The figure shows the last engine that passed the checks.', caption: 'Sizes and timings follow your values. The bore is always drawn at the same width; part thicknesses and valve travel are schematic.', size: (one: string, all: string, room: string) => `${one} per cylinder · ${all} in total · chamber ${room}`,
    notes: ['The outcome with these values has not been verified. Part strength and speed limits are not calculated either.', 'Knock is not calculated. Enter an octane number under “Extra calculations” to include it.', 'The gap between valves and piston is not calculated. Add a belt under “Extra calculations” to include it.'], kinds: ['Error', 'Unsupported', 'Note'], range: (r: string) => r },
} as const;
const laidOut = (json: Json): string => {
  const inline = (value: unknown): string => Array.isArray(value) ? `[${value.map(inline).join(', ')}]` : typeof value === 'object' && value !== null ? `{ ${Object.entries(value).map(([k, v]) => `${JSON.stringify(k)}: ${inline(v)}`).join(', ')} }` : JSON.stringify(value);
  return `{\n${Object.entries(json).map(([k, v]) => `  ${JSON.stringify(k)}: ${Array.isArray(v) ? `[\n${v.map((each) => `    ${inline(each)}`).join(',\n')}\n  ]` : inline(v)}`).join(',\n')}\n}\n`;
};
/** 図の部品から、部品の欄へ */
const PICKS: Readonly<Record<string, string>> = { piston: 'cylinder', rod: 'cylinder', gas: 'cylinder', flywheel: 'crank', crank: 'crank', mark: 'crank', shaft: 'crank', arrow: 'crank', eccentric: 'crank', arm: 'crank', intake: 'intake', 'intake-port': 'intake', exhaust: 'exhaust', exhausting: 'exhaust', plug: 'start', nozzle: 'start', 'port-nozzle': 'burn', 'direct-nozzle': 'burn', 'hot-spot': 'burn', rotor: 'rotor', housing: 'rotor' };

function FieldRow({ field, json, language, onPut }: { readonly field: Field; readonly json: Json; readonly language: Language; readonly onPut: (json: Json) => void }) {
  const value = field.path === 'layout' ? ('rotor' in json ? 'rotary' : ({ 1: '1', 2: json.cylinders[1]?.delay === 180 ? '2-180' : '2-360', 4: '4', 6: '6' } as Record<number, string>)[json.cylinders.length]) : get(json, field.path);
  const write = (next: unknown): void => onPut(put(json, field.path, next));
  return (
    <div className="flex flex-wrap items-center gap-x-1.5">
      <label className="text-muted" htmlFor={field.path}>{field[language]}</label>
      {field.kind === 'choice' ? <select id={field.path} className={`${INPUT} max-w-full py-px`} value={String(value)} onChange={({ target }) => write(target.value)}>{Object.entries(field.choices ?? {}).map(([key, names]) => <option key={key} value={key}>{names[language === 'ja' ? 0 : 1]}</option>)}</select>
        : field.kind === 'switch' ? <input id={field.path} type="checkbox" checked={value === true} onChange={({ target }) => write(target.checked)} />
        : <input id={field.path} className={`${INPUT} ${field.kind === 'text' ? 'min-w-0 flex-1' : 'w-20 text-right font-mono tabular-nums'}`} value={value === undefined ? '' : field.kind === 'percent' ? String(Number(value) * 100) : String(value)} onChange={({ target }) => write(field.kind === 'text' ? target.value : Number(target.value) / (field.kind === 'percent' ? 100 : 1))} />}
      <span className="text-muted">{field.unit}</span>
      {field.range === '' ? null : <span className="text-faint">{field.range}</span>}
    </div>
  );
}

function Figure({ engine, angle, text, onPick, chosen }: { readonly engine: Engine; readonly angle: number; readonly text: ReturnType<typeof textFor>; readonly onPick: (part: string) => void; readonly chosen: string }) {
  const [size, measure] = useSize();
  const state = { ...initialState(engine), angle };
  const shown = { position: 0, state, elapsed: null, events: [] } as never;
  const pick = ({ target }: MouseEvent): void => { const name = (target as Element).closest('[data-part]')?.getAttribute('data-part'); const part = PICKS[name ?? '']; if (part !== undefined) onPick(part); };
  const Drawn = engine.rotor === null ? Cutaway : RotaryFigure;
  return <div ref={measure} className="shape relative min-h-0 flex-1"><div className={`absolute inset-0 pick pick-${chosen}`} onClick={pick}>{size === null || size === undefined ? null : <Drawn engine={engine} shown={shown} cylinder={0} size={size} isSmall={false} strongest={null} returned={null} onChoose={() => {}} text={text} />}</div></div>;
}

export function Build() {
  const params = new URLSearchParams(location.search);
  const [language, setLanguage] = useState<Language>(params.get('lang') === 'en' ? 'en' : 'ja');
  const [json, setJson] = useState<Json>(() => {
    const first = structuredClone(sampleEngine((params.get('e') ?? 'idle-1') as keyof typeof SAMPLES).definition) as unknown as Json;
    const start = { format: 'engine-lens-engine', version: 1, ...first };
    return params.has('bad') ? put(put(start, 'cylinders.0.rod', 20), 'intake.area', 4000) : start;
  });
  const [chosen, setChosen] = useState(params.get('part') ?? 'cylinder');
  const [tab, setTab] = useState(params.get('tab') ?? 'parts');
  const result = useMemo(() => parseEngine(json), [json]);
  const [last, setLast] = useState<Engine>(() => sampleEngine('idle-1'));
  if (result.ok && result.engine !== last) setLast(result.engine);
  const engine = result.ok ? result.engine : last;
  const text = textFor(language, engine);
  const t = NAMES[language];
  const parts = partsOf(json);
  const part = parts.find(({ key }) => key === chosen) ?? parts[0]!;
  const [timing, measure] = useSize();
  const [least, most] = [0, engine.period / 4].map((angle) => engine.chambers[0].shapeAt(angle).volume * 1e6) as [number, number];
  const cc = (value: number): string => `${value.toFixed(1)} cc`;
  const findings = result.ok ? t.notes.slice(0, 'rotor' in json ? 1 : 3).map((message, i) => ({ kind: 2, place: i === 0 ? '' : parts.find(({ key }) => key === 'burn')?.[language] ?? '', message })) : result.diagnostics.map(({ kind, where, message }) => ({ kind: kind === 'error' ? 0 : 1, place: where, message }));
  return (
    <div className="page">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 max-md:gap-x-2 max-[32rem]:gap-x-1.5">
        <h1 className="text-lg leading-7 font-bold whitespace-nowrap max-md:text-base max-[32rem]:text-[0.9375rem]">{text.title}</h1>
        <Segments label="画面" current={1} choices={t.modes.map((label, key) => ({ key, label }))} onChoose={() => {}} isCompact isTight />
        <div className="ml-auto flex shrink-0 items-center gap-2 max-[32rem]:gap-1.5">
          <Segments label={text.language} current={language} choices={(Object.keys(LANGUAGES) as Language[]).map((key) => ({ key, label: key.toUpperCase() }))} onChoose={setLanguage} isCompact isTight />
          <HelpButton language={language} />
        </div>
      </header>
      <section className="bench flex flex-wrap items-center gap-x-2 gap-y-1">
        <Button tone="run" disabled={!result.ok}>{t.run}</Button>
        <span className={`text-sm font-semibold ${result.ok ? 'text-ok' : 'text-error'}`}>{result.ok ? t.ok : t.no}</span>
        <Button>{t.undo}</Button><Button disabled>{t.redo}</Button>
        <label className="flex items-center gap-1 text-sm text-muted">{t.copy}<select className={`${INPUT} py-0.5`}><option>{t.now}</option></select></label>
        <Button>{t.save}</Button><Button>{t.load}</Button>
      </section>
      <main className="build">
        <Panel title="図" area="draw">
          <div className="flex h-full flex-col gap-1">
            {result.ok ? null : <p className="text-xs text-changed">{t.old}</p>}
            <Figure engine={engine} angle={engine.rotor === null ? 60 : 90} text={text} onPick={(key) => { setTab('parts'); setChosen(key); }} chosen={chosen} />
            <div ref={measure} className="h-[4.5rem] shrink-0">{timing === null || timing === undefined ? null : <Timing engine={engine} text={text} width={timing.width} onPick={setChosen} />}</div>
            <p className="text-xs font-semibold">{t.size(cc(most - least), cc((most - least) * engine.chambers.length), cc(least))}</p>
            <p className="text-xs text-muted">{t.caption}</p>
          </div>
        </Panel>
        <Panel title="部品" area="parts" scrolls tools={<><Segments label="中身" current={tab} choices={['parts', 'json'].map((key, i) => ({ key, label: t.tabs[i]! }))} onChoose={setTab} isCompact />{tab === 'parts' ? <Segments label="部品" current={chosen} choices={parts.map((each) => ({ key: each.key, label: each[language] }))} onChoose={setChosen} isCompact /> : null}</>}>
          {tab === 'parts' ? <div className="entry text-xs">{part.fields.map((field) => <FieldRow key={field.path} field={field} json={json} language={language} onPut={setJson} />)}</div>
            : <textarea className="json size-full resize-none rounded border border-line bg-canvas p-1 font-mono text-xs leading-5 text-ink" value={laidOut(json)} readOnly wrap="off" />}
        </Panel>
        <Panel title={t.check} area="check" scrolls>
          <ul className="text-xs">{findings.map(({ kind, place, message }, i) => <li key={i} className="flex gap-1.5"><b className={['text-error', 'text-changed', 'text-muted'][kind]}>{t.kinds[kind]}</b><button type="button" className="text-left">{place === '' ? '' : `${place}: `}{message}</button></li>)}</ul>
        </Panel>
      </main>
    </div>
  );
}
