(() => {
  const labels = new Map([
    ['белый',['бялый','белы','white','belyi']],
    ['чёрный',['черны','black','cherny','chernyi']],
    ['бежевый',['bej','bezh','beige','беж','беживый']],
    ['бело-серый',['белосеры','belosery']],
    ['мятный',['мяая']],
    ['тёмно-голубой',[]],
    ['тёмно-бежевый',[]],
    ['светло-серый',[]],
    ['светло-серый пепел',[]],
    ['синий',['blue','siniy','синй']],
    ['голубой',[]],
    ['серый',['gray','grey','seriy']],
    ['зелёный',['green','zeleniy']],
    ['красный',['red','krasniy']],
    ['коричневый',['brown','korichneviy']]
  ]);
  const key = name => name.toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/[\s\p{Pd}]/gu,'');
  const canonical = new Map();
  for (const [label,aliases] of labels) {
    const title = label[0].toLocaleUpperCase('ru') + label.slice(1);
    for (const name of [label,...aliases]) canonical.set(key(name),title);
  }
  globalThis.normalizeSkosColor = value => {
    if (typeof value !== 'string') return value;
    const text = value.trim().replace(/\s+/gu,' ');
    const name = text.replace(/[\s\p{Pd}]*\p{Nd}+$/u,'') || text;
    return canonical.get(key(name)) || name;
  };
})();
