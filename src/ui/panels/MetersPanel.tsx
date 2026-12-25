import { inspect } from '../../engine';
import type { Text } from '../../text';
import { degrees, percent, pressure, speed, temperature, torque } from '../../text/format';
import type { Player } from '../model/player';

/** 計測（UI-05）。図と同じ瞬間の値を出す（5.5）。 */
export function MetersPanel({ player: { engine, shown }, text: { meters: t } }: { readonly player: Player; readonly text: Text }) {
  const { state } = shown;
  const reading = inspect(engine, state);
  const rows: readonly { readonly label: string; readonly value: string; readonly note?: string }[] = [
    { label: t.angle, value: degrees(state.angle) },
    { label: t.speed, value: speed(reading.rpm) },
    { label: t.pressure, value: pressure(reading.pressure) },
    { label: t.temperature, value: temperature(reading.temperature) },
    { label: t.torque, value: torque(reading.torque.net) },
    { label: t.flywheel, value: percent(reading.kineticEnergy / state.cycleEnergy, 0), note: t.flywheelNote },
  ];
  return (
    <section aria-label={t.title} className="meters-panel rounded-md border border-line bg-panel px-2.5 py-1.5">
      <dl className="meters">
        {rows.map(({ label, value, note }) => (
          <div key={label} title={note} className="min-w-0">
            <dt className="truncate text-[0.71875rem] leading-4 text-muted">{label}</dt>
            <dd className="font-mono text-[0.9375rem] leading-6 font-semibold whitespace-nowrap tabular-nums max-md:text-[0.84375rem]">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
