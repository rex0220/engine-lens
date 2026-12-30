// 部品と欄の表の案（BLD-02、設計書 11.3）。画面の欄も、検査の結果の場所の名前も、共有 URL も、この表から作る。
export type Json = Record<string, any>;
export type Path = readonly (string | number)[];
export interface Field { readonly path: string; readonly ja: string; readonly en: string; readonly unit: string; readonly range: string; readonly kind?: 'text' | 'choice' | 'switch' | 'percent'; readonly choices?: Readonly<Record<string, readonly [string, string]>> }
export interface Part { readonly key: string; readonly ja: string; readonly en: string; readonly fields: readonly Field[] }
const f = (path: string, ja: string, en: string, unit: string, range: string, more: Partial<Field> = {}): Field => ({ path, ja, en, unit, range, ...more });
export const LAYOUT_NAMES = { '1': ['1 気筒', '1 cylinder'], '2-360': ['直列 2 気筒（360°）', 'Inline 2 (360°)'], '2-180': ['直列 2 気筒（180°）', 'Inline 2 (180°)'], '4': ['直列 4 気筒', 'Inline 4'], '6': ['直列 6 気筒', 'Inline 6'], rotary: ['ロータリー', 'Rotary'] } as const;

export function partsOf(json: Json): readonly Part[] {
  const isRotary = 'rotor' in json; const isDiesel = json.fuel === 'diesel'; const isHydrogen = json.fuel === 'hydrogen';
  const valve = (key: 'intake' | 'exhaust', open: string, close: string, area: string, extra: readonly Field[] = []): readonly Field[] => [f(`${key}.open`, '開く角度', 'Opens at', '°', open), f(`${key}.close`, '閉じる角度', 'Closes at', '°', close), f(`${key}.area`, '通り道の面積', 'Flow area', 'mm²', area), ...extra];
  return [
    { key: 'whole', ja: '全体', en: 'Engine', fields: [f('name', '名前', 'Name', '', '1〜100 文字', { kind: 'text' }), f('layout', '気筒の並び', 'Layout', '', '', { kind: 'choice', choices: LAYOUT_NAMES }), f('fuel', '燃料', 'Fuel', '', '', { kind: 'choice', choices: { gasoline: ['ガソリン', 'Gasoline'], diesel: ['軽油', 'Diesel'], hydrogen: ['水素', 'Hydrogen'] } })] },
    isRotary
      ? { key: 'rotor', ja: 'ローター', en: 'Rotor', fields: [f('rotor.eccentricity', '偏心量', 'Eccentricity', 'mm', '3〜25'), f('rotor.radius', '頂点までの長さ', 'Center to apex', 'mm', '43〜94.6'), f('rotor.width', '幅', 'Width', 'mm', '15〜200'), f('rotor.compressionRatio', '圧縮比', 'Compression ratio', '', '4〜14.09'), f('rotor.mass', 'ローターの質量', 'Rotor mass', 'kg', '0.01〜5')] }
      : { key: 'cylinder', ja: '気筒', en: 'Cylinder', fields: [f('cylinders.0.bore', '内径', 'Bore', 'mm', '20〜200'), f('cylinders.0.stroke', '行程', 'Stroke', 'mm', '20〜200'), f('cylinders.0.rod', 'コンロッドの長さ', 'Rod length', 'mm', '65〜325'), f('cylinders.0.compressionRatio', '圧縮比', 'Compression ratio', '', '4〜25'), f('cylinders.0.reciprocatingMass', '往復する部品の質量', 'Reciprocating mass', 'kg', '0.001〜5'), ...(json.cylinders as Json[]).map((_, i) => f(`cylinders.${i}.id`, json.cylinders.length === 1 ? '気筒の ID' : `${i + 1} 番の ID`, json.cylinders.length === 1 ? 'Cylinder ID' : `ID of no. ${i + 1}`, '', '1〜20 文字', { kind: 'text' }))] },
    { key: 'crank', ja: isRotary ? '出力軸' : 'クランク', en: isRotary ? 'Output shaft' : 'Crank', fields: [f('crankshaft.inertia', 'はずみ車の慣性', 'Flywheel inertia', 'kg·m²', '0.001〜10'), f('crankshaft.friction', '一定の摩擦', 'Constant friction', 'N·m', '0.1〜100'), f('crankshaft.frictionPerSpeed', '速さに比例する摩擦', 'Friction per speed', 'N·m/(rad/s)', '0.0001〜0.1'), f('balancer.counterweight', '釣り合いおもり', 'Counterweight', '%', '0〜100', { kind: 'percent' }), f('balancer.shaft', 'バランサー軸', 'Balancer shaft', '%', '0〜100', { kind: 'percent' })] },
    { key: 'intake', ja: isRotary ? '吸気口' : '吸気弁', en: isRotary ? 'Intake port' : 'Intake valve', fields: valve('intake', isRotary ? '−60〜80' : '−60〜40', isRotary ? '250〜380' : '150〜280', isRotary ? '24.3〜727.2' : '38.5〜1,154.5', isDiesel ? [] : [f('intake.throttleArea', '絞りの全開の面積', 'Throttle area, wide open', 'mm²', isRotary ? '0.3〜727.2' : '0.4〜1,154.5')]) },
    { key: 'exhaust', ja: isRotary ? '排気口' : '排気弁', en: isRotary ? 'Exhaust port' : 'Exhaust valve', fields: valve('exhaust', isRotary ? '640〜800' : '440〜570', isRotary ? '1,100〜1,185' : '680〜780', isRotary ? '24.3〜437.7' : '38.5〜1,154.5') },
    ...(isDiesel || isHydrogen || !isRotary ? [{ key: 'burn', ja: isDiesel ? '自然着火' : isHydrogen ? '水素' : '追加の計算', en: isDiesel ? 'Autoignition' : isHydrogen ? 'Hydrogen' : 'Extra calculations', fields: isDiesel
      ? [f('wallTemperature', '壁の温度', 'Wall temperature', '℃', '0〜250')]
      : isHydrogen ? [f('supply', '燃料の入れ方', 'Fuel supply', '', '', { kind: 'choice', choices: { port: ['吸気管への噴射', 'Port injection'], direct: ['直噴', 'Direct injection'] } }), f('hotSpot', '熱い所の温度', 'Hot-spot temperature', '℃', '200〜900')]
      : [f('octane', 'ノッキング: オクタン価', 'Knock: octane number', '', '80〜100'), f('belt.slip', 'ベルト: ずれ', 'Belt: slip', '', '−8〜8 コマ'), f('belt.lift', 'ベルト: 弁の揚程', 'Belt: valve lift', 'mm', '1〜15')] }] : []),
    { key: 'start', ja: '始め方と操作', en: 'Start & controls', fields: [f('start.from', '始め方', 'Start', '', '', { kind: 'choice', choices: { running: ['回転中から', 'Already turning'], kick: ['キックから', 'Kick'] } }), f('start.rpm', '初めの回転数', 'Initial speed', 'rpm', '100〜6,000'), isDiesel ? f('start.amount', '噴く量', 'Injection amount', '%', '0〜100', { kind: 'percent' }) : f('start.throttle', '絞り', 'Throttle', '%', '0〜100', { kind: 'percent' }), f('start.load', '負荷', 'Load', 'N·m', '0〜1,000'), f('start.advance', isDiesel ? '噴射の時期' : '進角', isDiesel ? 'Injection timing' : 'Spark advance', '°', '−20〜60'), isDiesel ? f('start.injection', '噴射', 'Injection', '', '', { kind: 'switch' }) : f('start.spark', '点火', 'Spark', '', '', { kind: 'switch' })] },
  ];
}
export const get = (json: Json, path: string): unknown => path.split('.').reduce<any>((value, key) => value?.[key], json);
export function put(json: Json, path: string, value: unknown): Json {
  const next = structuredClone(json); const keys = path.split('.'); const last = keys.pop() as string;
  // 気筒の寸法と質量は、全気筒に同時に書く（11.3）。ID だけは、気筒ごと
  if (keys[0] === 'cylinders' && last !== 'id' && Array.isArray(next.cylinders)) { for (const each of next.cylinders) each[last] = value; return next; }
  const holder = keys.reduce<any>((each, key) => (each[key] ??= {}), next); holder[last] = value; return next;
}
