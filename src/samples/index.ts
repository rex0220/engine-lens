import balancer1 from './balancer-1.json';
import earlySpark1 from './early-spark-1.json';
import idle1 from './idle-1.json';
import kickStart1 from './kick-start-1.json';
import lightFlywheel1 from './light-flywheel-1.json';

/**
 * 見本の ID と定義（画面では「実験」と呼ぶ。設計書 5.4）。
 * 共有 URL に ID が入るので、公開した後は、ファイルの中身を変えない。直すときは `idle-2` のように足す（SHR-01）。
 */
export const SAMPLES = Object.freeze({
  'idle-1': idle1,
  'light-flywheel-1': lightFlywheel1,
  'kick-start-1': kickStart1,
  'early-spark-1': earlySpark1,
  'balancer-1': balancer1,
});
export type SampleId = keyof typeof SAMPLES;
