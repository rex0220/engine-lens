import { PART_KEYS, type PartKey } from '../../share/fields';

// 「作る」の図で、押した所の部品を決める（docs/architecture.md 11.5 の表、BLD-02）。
//
// 図の形には、部品の名前（`data-part`）が付いている。それで決まらない形には、見えない印（`data-pick`）が付いている。部屋（`data-room`）とその名前（`data-name`）は、どれもローター。
// 「動かす」の図では使わない。選んだ部品の色と、どの形も押せるようにする決まりは、theme.css の `.pick`。

const FIGURE_PARTS: ReadonlyMap<string, PartKey> = new Map(
  Object.entries({
    cylinder: ['piston', 'rod', 'gas', 'gas-name'],
    rotor: ['rotor', 'housing', 'chosen', 'letter', 'room-name'],
    crank: ['crank', 'flywheel', 'mark', 'shaft', 'arrow', 'turning', 'eccentric', 'arm'],
    intake: ['intake', 'intake-port', 'hidden-port'],
    exhaust: ['exhaust', 'exhausting'],
    extra: ['port-nozzle', 'direct-nozzle', 'hot-spot', 'closeup', 'collision'],
    start: ['plug', 'nozzle', 'spark-angle'],
  } satisfies Partial<Record<PartKey, readonly string[]>>).flatMap(([key, names]) => names.map((name) => [name, key as PartKey] as const)),
);
const isPart = (value: string): value is PartKey => PART_KEYS.some((key) => key === value);

/** 押した形の部品。いちばん上の形から外へたどり、初めに見つかったもの。何も描いていない所なら null */
export function partAt(target: Element): PartKey | null {
  for (let each: Element | null = target; each !== null; each = each.parentElement) {
    const [pick, part] = [each.getAttribute('data-pick'), each.getAttribute('data-part')];
    if (pick !== null && isPart(pick)) return pick;
    const found = part === null ? undefined : FIGURE_PARTS.get(part);
    if (found !== undefined) return found;
    if (each.hasAttribute('data-room') || each.hasAttribute('data-name')) return 'rotor';
  }
  return null;
}
