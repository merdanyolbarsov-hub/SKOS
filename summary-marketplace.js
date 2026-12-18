(() => {
  const financeScope = globalThis.marketplaceFinanceScope;
  const codes = new Set(['WB','OZON','YM']);
  function normalizeMarketplace(value) {
    const market = financeScope.marketplace(value);
    if (/^(?:yandex|яндекс)$/iu.test(market)) return 'YM';
    return market==='ALL' || codes.has(market) ? market : '';
  }

  const suffix = value=>typeof value==='string' ? /\s*\(([^()]+)\)\s*$/u.exec(value) : null;

  function shopParts(key) {
    if (typeof key!=='string' || !key.startsWith('[')) return null;
    try {
      const parts = JSON.parse(key);
      const market = normalizeMarketplace(parts?.[1]);
      if (Array.isArray(parts) && parts.length===3 && codes.has(market)) return [parts[0],market,String(parts[2] ?? '').trim()];
    } catch {}
    return null;
  }

  function recordMarketplace(row,primaryField='mp') {
    for (const field of new Set([primaryField,'mp','marketplace','platform','market','source'])) {
      const market = normalizeMarketplace(row?.[field]);
      if (codes.has(market)) return market;
    }
    const market = shopParts(row?.marketplaceShop)?.[1] ?? normalizeMarketplace(suffix(row?.org)?.[1]);
    return codes.has(market) ? market : '';
  }

  function legalEntities(rows) {
    const resolve = financeScope.aggregateLegalEntities(rows);
    const known = new Set(rows.map(row=>resolve(row?.name)).filter(Boolean));
    return (value,market='')=>{
      const name = resolve(value);
      if (known.has(name)) return name;
      const match = suffix(name);
      const tagged = normalizeMarketplace(match?.[1]);
      if (!match || !codes.has(tagged) || (market && market!=='ALL' && tagged!==market)) return name;
      const owner = resolve(name.slice(0,match.index));
      return known.has(owner) ? owner : name;
    };
  }

  globalThis.skosSummaryMarketplace = Object.freeze({normalizeMarketplace,recordMarketplace,legalEntities,shopParts});
})();
