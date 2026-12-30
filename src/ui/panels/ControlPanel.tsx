import { type Ref, useState } from 'react';
import { isDiesel, isIgnitionOn } from '../../engine';
import type { Text } from '../../text';
import { degrees, fixed, load, percent } from '../../text/format';
import type { PlayerHandle } from '../hooks/use-player';
import { landmarksOf } from '../model/landmarks';
import { SKIPS, SLOWNESSES } from '../model/player';
import { Button, Segments } from './Button';
import { KnobSlider } from './KnobSlider';

const LABEL = 'flex flex-wrap items-center gap-1.5 text-[0.8125rem] whitespace-nowrap text-muted';

interface ControlPanelProps extends Pick<PlayerHandle, 'player' | 'act'> {
  /** 選んだ気筒（0 から数える）。「次の行程」と、点火の「直前へ」は、この気筒で数える（STP-11） */
  readonly cylinder: number;
  /** Run・Pause・「止める」のボタン */
  readonly runButton: Ref<HTMLButtonElement>;
  readonly text: Text;
}

/** 操作（UI-02・UI-06・STP-07・STP-12）。狭い窓では、主な 4 つのほかを畳む。 */
export function ControlPanel({ player, act, cylinder, runButton, text }: ControlPanelProps) {
  const [isOpen, setIsOpen] = useState(false);
  const t = text.controls;
  const { motion, record, oldest, latest } = player;
  const isOn = isIgnitionOn(record.state.controls);
  const landmarks = landmarksOf(player.engine);
  const hasInjection = isDiesel(player.engine);
  /** まとめて進めている間は、「止める」と Reset のほかを押せない（5.5） */
  const isLocked = motion === 'skip';
  const knob = { player, act, disabled: isLocked };
  const historyText = t.historyText(fixed(record.position, 0), fixed(latest, 0), oldest === 0 ? null : fixed(oldest, 0));

  return (
    <section aria-label={t.title} className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 rounded-md border border-line bg-panel px-2.5 py-1.5">
      <div className="flex flex-wrap gap-1.5">
        <Button ref={runButton} tone="run" className="min-w-23 max-md:min-w-20" onClick={() => act((p) => (p.motion === 'run' || p.motion === 'skip' ? p.pause() : p.run()))}>
          {isLocked ? t.end : motion === 'run' ? t.pause : t.run}
        </Button>
        <Button disabled={isLocked || record.position === oldest} onClick={() => act((p) => p.stepBack())}>
          {t.stepBack}
        </Button>
        <Button disabled={isLocked} onClick={() => act((p) => p.step())}>
          {t.step}
        </Button>
        <Button disabled={isLocked} onClick={() => act((p, hasTime) => p.nextStroke(cylinder, hasTime))}>
          {t.nextStroke}
        </Button>
        <button type="button" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)} className="rounded border border-line px-2 py-1 text-sm font-semibold hover:bg-raised md:hidden">
          {t.more}
        </button>
      </div>
      <div className={isOpen ? 'contents' : 'contents max-md:hidden'}>
        <div className="flex flex-wrap gap-1.5">
          {SKIPS.map((cycles) => (
            <Button key={cycles} disabled={isLocked} note={t.skipNote(cycles)} onClick={() => act((p) => p.skip(cycles))}>
              {t.skip(cycles)}
            </Button>
          ))}
          <Button note={t.resetNote} onClick={() => act((p) => p.reset())}>
            {t.reset}
          </Button>
        </div>
        <div className={LABEL}>
          <span aria-hidden="true">{t.speed}</span>
          <Segments
            label={t.speed}
            current={player.slowness}
            choices={SLOWNESSES.map((key) => ({ key, label: `1/${key}`, note: t.speedNote(key) }))}
            onChoose={(slowness) => act((p) => p.setSlowness(slowness))}
          />
        </div>
        <div className={LABEL}>
          <span aria-hidden="true">{t.before}</span>
          <Segments
            label={t.before}
            isDense={landmarks.length > 3}
            isDenser={landmarks.includes('backfire') || landmarks.includes('collision')}
            choices={landmarks.map((key) => ({ key, label: t.landmarks[key], note: key === 'spark' && player.engine.chambers.length > 1 ? t.beforeSpark(cylinder + 1) : t.beforeNotes[key], disabled: isLocked || !player.hasBefore(key, cylinder) }))}
            onChoose={(kind) => act((p) => p.goBefore(kind, cylinder))}
          />
        </div>
        <label className={`${LABEL} min-w-0 flex-[1_1_13.75rem]`}>
          {t.history}
          <input
            type="range"
            min={oldest}
            max={latest}
            value={record.position}
            disabled={isLocked || oldest === latest}
            aria-valuetext={historyText}
            onChange={({ target }) => act((p) => p.seek(Number(target.value)))}
            className="min-w-15 flex-1 accent-accent disabled:cursor-not-allowed disabled:opacity-50"
          />
          {/* 読み上げは、つまみの aria-valuetext に任せる。動いている間に、読み上げを続けない */}
          <span aria-hidden="true" className="min-w-20 text-right font-mono text-ink tabular-nums">
            {historyText}
          </span>
        </label>
        {hasInjection ? (
          <KnobSlider {...knob} name="amount" label={t.amount} min={0} max={1} step={0.01} write={(value) => percent(value, 0)} />
        ) : (
          <KnobSlider {...knob} name="throttle" label={t.throttle} min={0} max={1} step={0.001} write={(value) => percent(value, 1)} />
        )}
        <KnobSlider {...knob} name="load" label={t.load} min={0} max={50} step={0.5} write={load} />
        <KnobSlider {...knob} name="advance" label={hasInjection ? t.timing : t.advance} note={hasInjection ? t.timingNote : undefined} min={-20} max={60} step={1} write={degrees} />
        <label className={LABEL}>
          <input type="checkbox" checked={isOn} disabled={isLocked} onChange={({ target: { checked } }) => act((p) => p.control(hasInjection ? { injection: checked } : { spark: checked }))} className="size-4 accent-accent" />
          {hasInjection ? t.injection : t.spark}
        </label>
      </div>
    </section>
  );
}
