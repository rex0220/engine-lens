// 「写した元と違う値」を、JSON の場所でなく、欄の意味で比べる案（3bR-07、設計書 11.3・11.6・11.9、付録 I.7）。
// 意味が違うもの（進角と噴射の時期、弁と口の面積など）は、同じ場所に書いてあっても、別の項目にする。
const isRotary = (json) => 'rotor' in json;
const isDiesel = (json) => json.fuel === 'diesel';
const isSingle = (json) => !isRotary(json) && json.cylinders.length === 1;
/** 意味の名前と、JSON の場所。形（ピストン・ロータリー）と燃料で決まる */
export function placesOf(json) {
  const rotary = isRotary(json); const shape = rotary ? 'ロータリー' : 'ピストン'; const kind = isDiesel(json) ? '軽油' : '火花';
  return new Map([
    ...['inertia', 'friction', 'frictionPerSpeed'].map((key) => [key, `crankshaft.${key}`]),
    ['圧縮比', rotary ? 'rotor.compressionRatio' : 'cylinders.0.compressionRatio'],
    ...(rotary ? ['eccentricity', 'radius', 'width', 'mass'].map((key) => [`ローターの ${key}`, `rotor.${key}`]) : ['bore', 'stroke', 'rod', 'reciprocatingMass'].map((key) => [`気筒の ${key}`, `cylinders.0.${key}`])),
    [`${shape}のおもり`, 'balancer.counterweight'], ['バランサー軸', 'balancer.shaft'],
    ...['intake', 'exhaust'].flatMap((name) => ['open', 'close', 'area'].map((key) => [`${shape}の ${name}.${key}`, `${name}.${key}`])),
    ...(isDiesel(json) ? [['壁の温度', 'wallTemperature'], ['噴く量', 'start.amount'], ['噴射', 'start.injection']] : [[`${shape}の絞りの面積`, 'intake.throttleArea'], ['絞り', 'start.throttle'], ['点火', 'start.spark']]),
    ...(json.fuel === 'hydrogen' ? [['燃料の入れ方', 'supply'], ['熱い所の温度', 'hotSpot']] : []),
    ...(json.fuel === 'gasoline' && isSingle(json) ? [['オクタン価', 'octane'], ['ベルト', 'belt']] : []),
    ['始め方', 'start.from'], ['初めの回転数', 'start.rpm'], ['負荷', 'start.load'], [`${kind}の時期`, 'start.advance'],
  ]);
}
const get = (json, path) => path.split('.').reduce((value, key) => value?.[key], json);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** 違う値の一覧。`before`・`now` が `undefined` なら「無し」と書く。`canRestore` なら「戻す」を出す */
export function changesOf(source, now) {
  const [was, is] = [placesOf(source), placesOf(now)];
  return [...new Set([...was.keys(), ...is.keys()])].flatMap((name) => {
    const [before, value] = [was.has(name) ? get(source, was.get(name)) : undefined, is.has(name) ? get(now, is.get(name)) : undefined];
    if (same(before, value)) return [];
    // いまの形と燃料に、その欄があり、写した元にも同じ意味の値がある（足せる項目は、無くてもよい）。2 気筒以上とロータリーの、始め方とバランサー軸は、1 つの値しか選べない
    const isFixed = !isSingle(now) && (name === '始め方' || name === 'バランサー軸');
    return [{ name, before, now: value, canRestore: is.has(name) && (before !== undefined || name === 'オクタン価' || name === 'ベルト') && !isFixed }];
  });
}
export function restore(source, now, name) {
  const next = structuredClone(now); const [from, to] = [placesOf(source).get(name), placesOf(now).get(name)]; const value = from === undefined ? undefined : structuredClone(get(source, from));
  const keys = to.split('.'); const last = keys.pop();
  for (const holder of keys[0] === 'cylinders' ? next.cylinders : [keys.reduce((each, key) => each[key], next)]) if (value === undefined) delete holder[last]; else holder[last] = value;
  return next;
}
