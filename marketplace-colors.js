(() => {
  const labels = new Map([
    ['белый',['бялый','белы','белые','white','belyi']],
    ['чёрный',['черны','чёрные','black','cherny','chernyi']],
    ['бежевый',['bej','bezh','beige','беж','беживый','бежевые']],
    ['бело-серый',['белосеры','бело-серые','belosery']],
    ['мятный',['мяая','мятные']],
    ['тёмно-голубой',['тёмно-голубые']],
    ['тёмно-бежевый',['тёмно-бежевые']],
    ['светло-серый',['светло-серые','светло-серая']],
    ['тёмно-серый',['тёмно-серые','тёмно-серая']],
    ['светло-серый пепел',[]],
    ['синий',['blue','siniy','синй','синие','синяя']],
    ['голубой',['голубые']],
    ['серый',['gray','grey','seriy','серые','серая']],
    ['зелёный',['green','zeleniy','зелёные']],
    ['красный',['red','krasniy','красные']],
    ['коричневый',['brown','korichneviy','коричневые']]
  ]);
  const key = name => name.toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/[\s\p{Pd}]/gu,'');
  const canonical = new Map();
  for (const [label,aliases] of labels) {
    const title = label[0].toLocaleUpperCase('ru') + label.slice(1);
    for (const name of [label,...aliases]) canonical.set(key(name),title);
  }
  globalThis.normalizeSkosColor = value => {
    if (typeof value !== 'string') return value;
    const text = value.normalize('NFKC').trim().replace(/\s+/gu,' ');
    const name = text.replace(/[\s\p{Pd}]*\p{Nd}+$/u,'') || text;
    const exact = canonical.get(key(name));
    if (exact) return exact;
    const checked = text.match(/^(.+?)(?:\s*в)?[\s\p{Pd}]*клетк[ау]$/iu);
    const base = checked && canonical.get(key(checked[1]));
    return base ? base + ' в клетку' : text;
  };

  globalThis.skosAbcColor = value => {
    const name = globalThis.normalizeSkosColor(value);
    const colorKey = typeof name === 'string' ? name.toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/\s*\p{Pd}\s*/gu,'-') : '';
    return !colorKey || /^(?:-+|0|базовый|без цвета|цвет не указан|не указан|__missing-color__)$/.test(colorKey)
      ? {label:'Цвет не указан',key:'__missing-color__'} : {label:name,key:colorKey};
  };
})();
