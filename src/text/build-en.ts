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
};
