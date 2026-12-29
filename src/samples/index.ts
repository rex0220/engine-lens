import backfire1 from './backfire-1.json';
import balancer1 from './balancer-1.json';
import belt1 from './belt-1.json';
import dieselCold1 from './diesel-cold-1.json';
import dieselIdle1 from './diesel-idle-1.json';
import earlySpark1 from './early-spark-1.json';
import hydrogenIdle1 from './hydrogen-idle-1.json';
import idle1 from './idle-1.json';
import kickStart1 from './kick-start-1.json';
import knock1 from './knock-1.json';
import lightFlywheel1 from './light-flywheel-1.json';
import rotary1 from './rotary-1.json';

/**
 * 見本の ID と、定義と、気筒の並び（画面では「実験」と呼ぶ。設計書 5.4・6.4・7.4・8.4・9.4・10.4）。ピストンの定義は、どれも 1 気筒で書く（AD-28）。
 * 共有 URL に ID が入るので、公開した後は、ファイルの中身も並びも変えない。直すときは `idle-2` のように足す（SHR-01）。
 */
export const SAMPLES = Object.freeze({
  'idle-1': { definition: idle1, layout: '1' },
  'light-flywheel-1': { definition: lightFlywheel1, layout: '1' },
  'kick-start-1': { definition: kickStart1, layout: '1' },
  'early-spark-1': { definition: earlySpark1, layout: '1' },
  'balancer-1': { definition: balancer1, layout: '1' },
  'twin-1': { definition: idle1, layout: '2-360' },
  'four-1': { definition: idle1, layout: '4' },
  'six-1': { definition: idle1, layout: '6' },
  'knock-1': { definition: knock1, layout: '1' },
  'diesel-idle-1': { definition: dieselIdle1, layout: '1' },
  'diesel-cold-1': { definition: dieselCold1, layout: '1' },
  'hydrogen-idle-1': { definition: hydrogenIdle1, layout: '1' },
  'backfire-1': { definition: backfire1, layout: '1' },
  'belt-1': { definition: belt1, layout: '1' },
  'rotary-1': { definition: rotary1, layout: 'rotary' },
} as const);
export type SampleId = keyof typeof SAMPLES;
export const SAMPLE_IDS = Object.freeze(Object.keys(SAMPLES) as SampleId[]);
export const isSampleId = (value: string): value is SampleId => Object.hasOwn(SAMPLES, value);

const burning = (fuel: string) => (id: SampleId): boolean => SAMPLES[id].definition.fuel === fuel;
/** 選ぶ欄での分け方（UI-14） */
export const MODELS = Object.freeze({
  single: SAMPLE_IDS.filter((id) => SAMPLES[id].layout === '1' && burning('gasoline')(id)),
  multi: SAMPLE_IDS.filter((id) => SAMPLES[id].layout !== '1' && SAMPLES[id].layout !== 'rotary'),
  diesel: SAMPLE_IDS.filter(burning('diesel')),
  hydrogen: SAMPLE_IDS.filter(burning('hydrogen')),
  rotary: SAMPLE_IDS.filter((id) => SAMPLES[id].layout === 'rotary'),
});
export type Model = keyof typeof MODELS;
