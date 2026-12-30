import type { Diagnostic, FuelName } from '../engine';
import type { BuildText } from './build';
import { en } from './en';

// 「作る」の英語の文。形は build-ja.ts と同じで、抜けは型検査で見つかる（docs/architecture.md 11.4）。

const { names, rotorMass, timing } = en.settings;
const FUELS: Readonly<Record<FuelName, string>> = { gasoline: 'gasoline', diesel: 'diesel', hydrogen: 'hydrogen' };
const choices = (values: readonly (string | boolean)[]): string => {
  const written = values.map((value) => JSON.stringify(value));
  return written.length > 2 ? `one of ${written.join(', ')}` : written.join(' or ');
};
const percent = (share: number): number => share * 100;
const letterCode = (letter: number): string => `U+${letter.toString(16).toUpperCase().padStart(4, '0')}`;

function unsupported(problem: Extract<Diagnostic, { readonly code: 'unsupported' }>): string {
  switch (problem.reason) {
    case 'rotary-fuel':
      return `Rotary engines cannot use ${FUELS[problem.fuel]} yet.`;
    case 'rotary-octane':
      return 'Knock cannot be calculated for rotary engines yet.';
    case 'rotary-belt':
      return 'Rotary engines have no valves, so belt slip cannot be calculated.';
    case 'rotary-kick':
      return 'Rotary engines cannot be started with a kick yet.';
    case 'rotary-shaft':
      return 'Rotary engines cannot have a balancer shaft yet.';
    case 'multi-fuel':
      return `Engines with 2 or more cylinders cannot use ${FUELS[problem.fuel]} yet.`;
    case 'multi-octane':
      return 'Knock cannot be calculated for engines with 2 or more cylinders yet.';
    case 'multi-belt':
      return 'Belt slip cannot be calculated for engines with 2 or more cylinders yet.';
    case 'multi-kick':
      return 'Engines with 2 or more cylinders cannot be started with a kick yet.';
    case 'multi-shaft':
      return 'Engines with 2 or more cylinders cannot have a balancer shaft yet.';
    case 'layout':
      return 'This number of cylinders with these delays cannot run yet.';
    case 'unequal':
      return 'Engines whose cylinders differ in size or mass cannot run yet.';
    case 'octane-belt':
      return 'Knock and belt slip cannot be calculated together yet.';
    case 'rotary-start':
      return 'With this combination of values, the starting state of chambers B and C cannot be calculated.';
    case 'piston-start':
      return 'With this combination of values, the starting state of the cylinders from no. 2 on cannot be calculated.';
  }
}

function range({ min, max, excluded, isWhole }: Extract<Diagnostic, { readonly code: 'range' }>): string {
  const noun = isWhole ? 'a whole number' : 'a number';
  if (max === null) return excluded === 'min' ? `${noun} greater than ${min}` : `${noun} that is ${min} or more`;
  const most = excluded === 'max' ? `less than ${max}` : `at most ${max}`;
  if (min === null) return `${noun} that is ${most}`;
  if (excluded === null) return isWhole ? `${noun} from ${min} to ${max}` : `from ${min} to ${max}`;
  return `${excluded === 'min' ? `greater than ${min}` : `at least ${min}`} and ${most}`;
}

function problem(diagnostic: Diagnostic): string {
  switch (diagnostic.code) {
    case 'not-object':
      return 'The definition must be a JSON object.';
    case 'format':
      return `The format must be "${diagnostic.format}".`;
    case 'version':
      return `Only version ${diagnostic.version} can be read.`;
    case 'missing':
      return 'This item is missing.';
    case 'unknown':
      return 'This item is not known.';
    case 'other-fuel':
      return `Only ${diagnostic.fuels.map((fuel) => FUELS[fuel]).join(' and ')} engines can have this item.`;
    case 'type':
      return `This must be ${{ object: 'an object', array: 'an array', number: 'a number' }[diagnostic.type]}.`;
    case 'choice':
      return `This must be ${choices(diagnostic.choices)}.`;
    case 'text':
      return `This must be text of 1 to ${diagnostic.max} characters.`;
    case 'letters':
      return `This has a character that cannot be used (${letterCode(diagnostic.letter)}). Control characters, characters that change the text direction, and broken characters cannot be used.`;
    case 'range':
      return `This must be ${range(diagnostic)}.`;
    case 'count':
      return `There must be 1 to ${diagnostic.max} cylinders.`;
    case 'same-id':
      return `There are 2 cylinders named "${diagnostic.id}".`;
    case 'first-delay':
      return 'The delay of cylinder no. 1 must be 0.';
    case 'times':
      return `This must be ${diagnostic.min} to ${diagnostic.max} times the ${diagnostic.base === 'stroke' ? 'stroke' : 'eccentricity'} (${diagnostic.value} mm).`;
    case 'piston-share':
      return `This must be ${percent(diagnostic.min)} to ${percent(diagnostic.max)}% of the piston area of cylinders[${diagnostic.cylinder}] (${diagnostic.piston.toFixed(1)} mm²).`;
    case 'exhaust-close':
      return `This must be ${diagnostic.min} to ${diagnostic.max}° after the exhaust port opens at ${diagnostic.open}° (from ${diagnostic.least} to ${diagnostic.most}).`;
    case 'flank':
      return diagnostic.fault === 'touching'
        ? `With this shape, this must be at most ${diagnostic.limit}. Above that, the rotor flanks hit the housing.`
        : `With this shape, this must be at least ${diagnostic.limit}. Below that, the rotor flanks curve inward.`;
    case 'port-area':
      if (diagnostic.fault === 'mouth') return `With this timing, the port opens only up to ${diagnostic.limit} mm². This must be at most that.`;
      return diagnostic.fault === 'least'
        ? `This must be at least ${diagnostic.limit} mm² (${percent(diagnostic.share)}% of the chord times the width of one chamber wall).`
        : `This must be at most ${diagnostic.limit} mm² (${percent(diagnostic.share)}% of the chord times the width of one chamber wall).`;
    case 'both-shapes':
      return 'This cannot be written together with cylinders. Write only cylinders for a piston engine, or only rotor for a rotary engine.';
    case 'unsupported':
      return unsupported(diagnostic);
    case 'rebuild-ratio':
      return `The compression ratio of a rotary engine must be from ${diagnostic.min} to ${diagnostic.max}.`;
    case 'rebuild-mass':
      return `The total reciprocating mass must be from ${diagnostic.min} to ${diagnostic.max}.`;
  }
}

const VALVE = { open: 'Opens at', close: 'Closes at', area: 'Flow area' };

export const buildEn: BuildText = {
  problem,
  parts: { whole: 'Engine', cylinder: 'Cylinder', rotor: 'Rotor', crank: 'Crank', intake: 'Intake valve', exhaust: 'Exhaust valve', extra: 'Extra calculations', start: 'Start and controls' },
  rotaryParts: { crank: 'Output shaft', intake: 'Intake port', exhaust: 'Exhaust port' },
  fields: {
    name: 'Name',
    layout: names.layout,
    fuel: 'Fuel',
    'cylinders.bore': 'Bore',
    'cylinders.stroke': 'Stroke',
    'cylinders.rod': 'Rod length',
    'cylinders.compressionRatio': names.ratio,
    'cylinders.reciprocatingMass': names.mass,
    'cylinders.id': 'Cylinder ID',
    'rotor.eccentricity': 'Eccentricity',
    'rotor.radius': 'Center to apex',
    'rotor.width': 'Width',
    'rotor.compressionRatio': names.ratio,
    'rotor.mass': rotorMass,
    'crankshaft.inertia': names.inertia,
    'crankshaft.friction': 'Constant friction',
    'crankshaft.frictionPerSpeed': 'Friction per speed',
    'balancer.counterweight': names.weight,
    'balancer.shaft': names.shaft,
    'intake.open': VALVE.open,
    'intake.close': VALVE.close,
    'intake.area': VALVE.area,
    'intake.throttleArea': 'Throttle area, wide open',
    'exhaust.open': VALVE.open,
    'exhaust.close': VALVE.close,
    'exhaust.area': VALVE.area,
    octane: names.octane,
    'belt.slip': names.slip,
    'belt.lift': 'Valve lift',
    wallTemperature: names.wall,
    supply: names.supply,
    hotSpot: names.spot,
    'start.from': names.from,
    'start.rpm': names.rpm,
    'start.throttle': names.throttle,
    'start.amount': names.amount,
    'start.load': names.load,
    'start.advance': names.advance,
    'start.spark': names.spark,
    'start.injection': names.injection,
  },
  timing,
  idOf: (n) => `ID of no. ${n}`,
  places: { all: 'The whole definition', format: 'Format (format)', version: 'Version (version)' },
  timingChart: {
    strokes: 'Strokes',
    intake: 'Intake',
    exhaust: 'Exhaust',
    between: (open, close) => `${open} to ${close}`,
    spark: (angle) => `spark at ${angle}`,
    injection: (angle) => `injection at ${angle}`,
    describe: (intake, exhaust, fired) => `Timing chart: ${[`intake ${intake}`, `exhaust ${exhaust}`, ...(fired === null ? [] : [fired])].join(', ')}`,
  },
  inside: (part, field) => `${part} › ${field}`,
  fuels: { gasoline: 'Gasoline', diesel: 'Diesel', hydrogen: 'Hydrogen' },
  nothing: 'none',
  teeth: 'teeth',
  ranges: {
    between: (min, max) => `${min} to ${max}`,
    whole: (min, max) => `whole number, ${min} to ${max}`,
    least: (min) => `${min} or more`,
    letters: (max) => `1 to ${max} characters`,
    fixed: en.rebuild.singleOnly,
    relative: {
      stroke: (min, max) => `${min} to ${max} times the stroke`,
      eccentricity: (min, max) => `${min} to ${max} times the eccentricity`,
      piston: (min, max) => `${min} to ${max}% of the piston area`,
      face: (min, max) => `${min} to ${max}% of the chord times the width of one chamber wall`,
      opening: (min, max) => `${min} to ${max}° after it opens`,
    },
    uneven: { bore: 'Make the bores equal first', stroke: 'Make the strokes equal first' },
  },
  modes: { title: 'Screen', run: 'Run', build: 'Build', names: { run: 'Run screen', build: 'Build screen' } },
  own: 'Your engine',
  shared: 'Shared engine',
  ownRebuild: { note: 'Change the values of your engine on the Build screen.', open: 'Open the Build screen', copy: 'Copy it and open the Build screen' },
  ownChanges: { restore: 'Restore on the Build screen', instead: (name, value) => ` (original: ${name} ${value})` },
  ownCompare: {
    none: (name) => `You have not run the original, “${name}”, yet. Run it, then press “Run this engine” again to compare the two.`,
    displacements: { one: 'Displacement per cylinder', all: 'Total displacement', either: 'Displacement per chamber or cylinder', turns: 'Displacement in 2 turns of the shaft' },
    each: (name) => `${name}, per cylinder`,
    omitted: 'Not calculated',
  },
  rebuilt: (name) => `${name} (rebuilt)`,
  ofShape: (name, isRotary) => `${name} (${isRotary ? 'rotary' : 'piston'})`,
  bench: {
    run: 'Run this engine',
    undo: 'Undo',
    redo: 'Redo',
    source: 'Engine to copy',
    running: (name) => `The engine now running (${name})`,
    copy: 'Copy',
    save: 'Save to a file',
    load: 'Open a file',
    note: 'The running engine stays as it is until you press “Run this engine”.',
  },
  copyOf: (name) => `Copy of ${name}`,
  figure: {
    title: 'Figure',
    none: 'The figure appears here once the engine passes the checks.',
    stale: 'Showing the last engine that passed.', // 幅 768 の窓でも 1 行に収める
    captions: {
      piston: 'Sizes and timings follow your values. The bore is always drawn at the same width. Part thicknesses and valve travel are schematic.',
      belt: 'Sizes, timings and valve lift follow your values. The bore is always drawn at the same width. Part thicknesses are schematic.',
      rotary: 'The shape and timings follow your values. The distance to the apex is always drawn at the same length. Wall thickness and gear teeth are schematic.',
    },
    hotSpot: 'The red dot on the exhaust valve is the hot spot.',
    single: (one, least) => `Displacement ${one} · chamber ${least}`,
    multi: (one, all, least, order) => `${one} per cylinder · ${all} in total · chamber ${least} · firing order ${order}`,
    rotary: (one, two, least) => `${one} per chamber · ${two} in 2 turns of the shaft · smallest ${least}`,
  },
  contents: { title: 'Contents', parts: 'Parts', json: 'JSON', choose: 'Choose a part' },
  entry: {
    choose: 'Choose one',
    uneven: 'differs by cylinder',
    origin: (value) => `Copied from ${value}`,
    list: (values) => values.join(', '),
    restore: 'Restore',
    restoreOf: (name, value) => `Restore: ${name} to ${value}`,
    sizing: { title: 'Next time you change the layout', each: 'Keep the size of each cylinder', whole: 'Keep the total displacement' },
    calculates: { octane: 'Calculate knock', belt: 'Calculate the valve-to-piston clearance' },
    formats: (format, version) => `Format ${format}, version ${version} (fixed)`,
    broken: 'Fix the JSON to edit the values here.',
    openJson: 'Open the JSON',
  },
  json: { label: 'JSON of the definition', note: 'Changes to the parts appear in the JSON at once, and changes to the JSON appear in the parts.' },
  check: {
    title: 'Checks',
    working: 'Checking',
    unfinished: 'Unfinished entry',
    ok: 'Ready to run',
    counts: (errors, unsupported) => [...(errors === 0 ? [] : [`${errors} ${errors === 1 ? 'error' : 'errors'}`]), ...(unsupported === 0 ? [] : [`${unsupported} unsupported`])].join(', '),
    list: 'Results of the checks',
    clean: 'No errors, and nothing unsupported.',
    notes: {
      title: 'Notes',
      unchecked: 'How this engine ends up has not been checked. The strength of the parts and the limits of the speed are not calculated either.',
      optional: 'To calculate knock, add an octane number. To calculate the clearance between the valves and the piston, add a belt. You cannot add both.',
      latePort: (angle) => `In the figure, the intake port comes into view ${angle} later than it opens. The calculation opens it at the angle you wrote.`,
      gear: 'In the figure, the gear sticks out of the rotor. A real engine could not have this shape, but it can be calculated.',
    },
    kinds: { error: 'Error', unsupported: 'Unsupported' },
    more: (count) => `${count} more`,
    at: (line, column) => `JSON line ${line}, column ${column}`,
    whole: 'JSON',
    large: (size, limit) => `This is too large (${size}). Keep it within ${limit}.`,
    empty: 'Nothing is written.',
    end: 'The text ends too early. A closing bracket or a quotation mark is missing.',
    syntax: 'This is not valid JSON.',
    deep: (most) => `The nesting is too deep. Keep it within ${most} levels.`,
    duplicate: (name) => `“${name}” appears twice.`,
  },
  notices: {
    undone: (what) => `Undone: ${what}`,
    redone: (what) => `Redone: ${what}`,
    deeds: { json: 'editing the JSON', paste: 'pasting', copy: 'copying', file: 'opening a file', adopt: 'reading from another tab', restore: (name) => `restoring ${name}` },
    first: (name) => `Copied “${name}”.`,
    copied: (name) => `Copied “${name}”. Undo brings back what you had.`,
    loaded: (name) => `Opened “${name}”. Undo brings back what you had.`,
    same: (name) => `“${name}” is the same as what you have now.`,
    passed: (name) => `Your engine changed while “${name}” was being read, so the file was not opened. To open it, choose it again.`,
    large: (size, limit) => `This was too large to read (${size}). The limit is ${limit}.`,
    notText: 'This is not a text file, so it was not read.',
    unreadable: 'The file could not be read.',
    dropped: (name, value) => `Dropped the unfinished entry in “${name}”${value === '' ? '' : ` and went back to ${value}`}.`,
    restored: (name, value) => `Restored “${name}” to ${value}, as copied.`,
    removed: (name) => `Restored “${name}” to none, as copied.`,
    changed: (names) => `This also changed: ${names.join(', ')}. You can undo it.`,
    running: (name) => `“${name}” is ready, stopped at its first state.`,
  },
  stored: {
    failed: 'The browser could not save this. To keep it, save it to a file.',
    unreadable: 'The engine saved earlier cannot be read. It stays as it is, and nothing new is saved, until you overwrite it.',
    elsewhere: 'Another tab changed the saved engine. Nothing is saved until you choose one.',
    overwrite: 'Overwrite it with this one',
    keep: 'Keep this one',
    adopt: 'Read the other one',
    kept: 'Kept this one, and saved it.',
    adopted: 'Read the one from the other tab. Undo brings back what you had.',
  },
};
