/* === SKOS Finance 3.0 — Точная Юнит-экономика (только чтение из базы сайта) === */
(function () {
  window.unitState = { sub: 'WB', org: 'ALL', yr: 'ALL', mo: 'ALL', model: 'ALL', groupBy: 'MODEL', ...window.loadViewFilter('unit',{}) };
  window.unitCalcState = { mp: 'WB', model: '', price: 4500, buyout: 88, commPct: 37, acqPct: 1.5, logTo: 350, logBack: 50, pack: 65, taxPct: 6, drrPct: 5, targetMargin: 30 };

  function getModelCode(str) {
    const up = String(str || '').toUpperCase().replace(/SKOS[\s\-_]+/g, 'SKOS-');
    const m = up.match(/SKOS-([A-ZА-Я]{1,5})/);
    return (m && m) ? ('SKOS-' + m) : '';
  }

  function buildFolderDict() {
    const fNames = window.getFolderNames ? window.getFolderNames() : {};
    const codeToTitle = new Map(), skuToCode = new Map(), codeToUsd = new Map();

    Object.entries(fNames).forEach(([k, val]) => {
      const code = getModelCode(k + ' ' + val);
      if (code && !codeToTitle.has(code)) {
        const cleanName = String(val || '').replace(/^SKOS-[A-ZА-Я0-9]+\s*[—\-]\s*/i, '').trim();
        codeToTitle.set(code, cleanName ? `${code} — ${cleanName}` : code);
      }
    });

    (window.db?.skus || []).forEach(s => {
      const art = String(s.art || '').trim().toLowerCase();
      const bc = String(s.bc || '').trim().toLowerCase();
      const raw = (s.folder || '') + ' ' + (s.art || '') + ' ' + (s.name || '');
      const code = getModelCode(raw) || getModelCode(fNames[art] || '');
      const u = window.num(s.usd || s.costUsd || 0);

      if (code) {
        if (art) skuToCode.set(art, code);
        if (bc) skuToCode.set(bc, code);
        if (!codeToTitle.has(code)) {
          const nm = String(s.name || '').trim();
          codeToTitle.set(code, nm ? `${code} — ${nm}` : code);
        }
        if (u > 0 && !codeToUsd.has(code)) codeToUsd.set(code, u);
      } else if (art) {
        const fb = fNames[art] || s.name || s.art;
        skuToCode.set(art, fb);
        if (bc) skuToCode.set(bc, fb);
        if (u > 0 && !codeToUsd.has(fb)) codeToUsd.set(fb, u);
      }
    });

    return { codeToTitle, skuToCode, codeToUsd };
  }
  window.buildUnitRows = function (mpCode) {
    const { org, yr, mo, model } = window.unitState;
    const { codeToTitle, skuToCode, codeToUsd } = buildFolderDict();

    function resolveModel(s) {
      const a = String(s.art || '').trim().toLowerCase();
      const b = String(s.bc || '').trim().toLowerCase();
      const code = skuToCode.get(b) || skuToCode.get(a) || getModelCode((s.art || '') + ' ' + (s.name || ''));
      if (code) return { key: code, title: codeToTitle.get(code) || code };
      const fb = String(s.name || s.art || 'Без модели').trim();
      return { key: fb, title: fb };
    }

    const repMap = new Map(), repTotals = new Map();
    (window.db?.reports || []).forEach(r => {
      repMap.set(String(r.id), r);
      const rMp = String(r.mp || '').toUpperCase();
      if (rMp !== mpCode) return;
      const rPer = String(r.per || r.period || r.month || '');
      if (!rPer || rPer.includes('undefined')) return;
      const k = `${r.org || ''}|||${rPer}`;
      const cur = repTotals.get(k) || { rev: 0, log: 0, comm: 0, retQty: 0 };
      cur.rev += window.num(r.rev || 0);
      cur.log += window.num(r.log || 0);
      cur.comm += window.num(r.comm || 0) + window.num(r.ads || 0);
      cur.retQty += window.num(r.retQty || r.rq || 0);
      repTotals.set(k, cur);
    });

    const map = new Map(), modelsSet = new Set();

    (window.db?.itemSales || []).forEach(s => {
      const r = repMap.get(String(s.repId || s.rId || s.reportId || ''));
      if (!r && s.repId) return; // пропускаем удалённые отчёты
      const mp = String(r ? r.mp : (s.mp || '')).toUpperCase();
      if (mp !== mpCode) return;

      const rOrg = r ? r.org : (s.org || 'ИП Каримов Артем');
      const rPer = String(r ? (r.per || '') : (s.per || ''));
      if (!rPer || rPer.includes('undefined')) return;

      const mod = resolveModel(s);
      modelsSet.add(mod.title);

      if (org !== 'ALL' && rOrg !== org) return;
      if (yr !== 'ALL' && !rPer.startsWith(yr)) return;
      if (mo !== 'ALL' && rPer.slice(5, 7) !== mo) return;
      if (model !== 'ALL' && mod.title !== model) return;

      const qN = Math.max(0, window.num(s.sold ?? s.q ?? s.qty ?? 0));
      const qR = Math.max(0, window.num(s.rq ?? s.retQty ?? 0));
      const netRev = window.num(s.rev || 0);

      const rt = repTotals.get(`${rOrg}|||${rPer}`);
      const share = (rt && rt.rev > 0 && netRev > 0) ? (netRev / rt.rev) : 0;

      const uUsd = codeToUsd.get(mod.key) || window.num(s.usd || 0);
      const cNet = uUsd > 0 ? (qN * uUsd * window.getAccountingRate(rPer)) : (qN > 0 ? window.num(s.cost || 0) : 0);

      const sLog = window.num(s.log || 0);
      const sComm = window.num(s.comm || 0) + window.num(s.ads || 0);
      const log = sLog > 0 ? sLog : (rt && rt.log > 0 ? rt.log * share : 0);
      const comm = sComm > 0 ? sComm : (rt && rt.comm > 0 ? rt.comm * share : 0);

      const groupKey = `${rOrg}|||${rPer}|||${mod.title}`;
      const cur = map.get(groupKey) || { org: rOrg, per: rPer, title: mod.title, qS: 0, qR: 0, qN: 0, netRev: 0, cNet: 0, log: 0, comm: 0 };
      cur.qN += qN;
      cur.qR += qR;
      cur.qS += (qN + qR);
      cur.netRev += netRev;
      cur.cNet += cNet;
      cur.log += log;
      cur.comm += comm;
      map.set(groupKey, cur);
    });

    const rows = Array.from(map.values()).map(x => {
      const netQty = x.qN;
      const totalTried = x.qS > 0 ? x.qS : (netQty + x.qR);
      const retPct = totalTried > 0 ? (x.qR / totalTried) * 100 : 0;
      const avgCheck = netQty > 0 ? x.netRev / netQty : 0;
      const costPct = x.netRev > 0 ? (x.cNet / x.netRev) * 100 : 0, costUnit = netQty > 0 ? x.cNet / netQty : 0;
      const logPct = x.netRev > 0 ? (x.log / x.netRev) * 100 : 0, logUnit = netQty > 0 ? x.log / netQty : 0;
      const commPct = x.netRev > 0 ? (x.comm / x.netRev) * 100 : 0, commUnit = netQty > 0 ? x.comm / netQty : 0;
      const margin = x.netRev - x.cNet - x.log - x.comm, margUnit = netQty > 0 ? margin / netQty : 0;
      const rentPct = x.netRev > 0 ? (margin / x.netRev) * 100 : 0;
      return Object.assign(x, { qS: totalTried, netQty, retPct, avgCheck, costPct, costUnit, logPct, logUnit, commPct, commUnit, margin, margUnit, rentPct });
    }).sort((a, b) => b.netRev - a.netRev);

    return { rows, articles: Array.from(modelsSet).sort() };
  };
  const rub = amount=>amount == null ? '—' : window.fmtReportRub(amount);
  const decimal = new Intl.NumberFormat('ru-RU',{maximumFractionDigits:0});
  const percent = new Intl.NumberFormat('ru-RU',{style:'percent',maximumFractionDigits:1});
  const share = (amount,total) => amount!=null && total>0 ? percent.format(amount/total) : '—';
  const unitAmount = (value,quantity) => value!=null && quantity>0 ? value/quantity : null;
  const costNote = '<span title="Часть себестоимости отсутствует" aria-label="Часть себестоимости отсутствует">*</span>';
  const feesNote = '<span title="Учтены доступные расходы" aria-label="Учтены доступные расходы">*</span>';
  const quantityNote = '<span title="Количество подтверждено частично" aria-label="Количество подтверждено частично">*</span>';
  const rowKind = row => row.kind || (!row.article ? 'unallocated' :
    ['Без папки','Без артикула','Без распределения по товарам'].includes(row.article) ? 'unmatched' : 'model');

  function unitOverview(total,rows,unitAvailable,covered,totalMissingCost) {
    const useCovered = covered?.qN>0 && !covered.feesPartial;
    const figures = useCovered ? covered : total;
    const onUnit = unitAvailable || useCovered;
    const {qN,rN,cN,l,cm,ad,m} = figures;
    const expenses = l+cm+ad;
    const incompleteCost = useCovered ? covered.missingCost : totalMissingCost;
    const availableCost = incompleteCost && cN===0 ? null : cN;
    const costTitle = incompleteCost ? onUnit ? 'Учтённая себестоимость на 1 шт.' : 'Учтённая себестоимость' :
      onUnit ? 'Себестоимость 1 шт.' : 'Себестоимость';
    const marginTitle = incompleteCost ? onUnit ? 'Остаток до полной себестоимости на 1 шт.' : 'Остаток до полной себестоимости' :
      onUnit ? 'Маржа на 1 шт.' : 'Маржинальная прибыль';
    const display = amount=>rub(!rows.length ? null : onUnit ? unitAmount(amount,qN) : amount);
    const cards = [
      [onUnit ? 'Выручка на 1 шт.' : 'Чистая выручка', rN, '', onUnit ? decimal.format(qN)+' чистых продаж' : ''],
      [costTitle, availableCost, incompleteCost ? '' : share(cN,rN),
        incompleteCost ? (availableCost==null ? 'Нет данных о себестоимости' : 'По доступной себестоимости') : onUnit ? 'Всего '+rub(cN) : ''],
      [onUnit ? 'Расходы МП на 1 шт.' : 'Расходы МП', expenses, share(expenses,rN),
        rows.length ? 'Логистика '+display(l)+' · комиссия '+display(cm)+' · реклама '+display(ad) : ''],
      [marginTitle, m, incompleteCost ? '' : share(m,rN),
        incompleteCost ? 'По учтённой себестоимости' : onUnit ? 'Всего '+rub(m) : '']
    ];
    const scope = onUnit ? 'На одну чистую продажу' : 'За выбранный период';
    let note = '';
    if (useCovered) {
      note = `Карточки и структура цены рассчитаны по строкам с подтверждённым количеством. Выручка этой части — ${rub(covered.rN)}, выручка за весь выбранный период — ${rub(total.rN)}.`;
    } else if (covered?.feesPartial) {
      note = 'Подтверждённые штуки и их выручка указаны под итогом. Расходы по продажам и возвратам в отчёте даны общей суммой.';
    } else if (!onUnit && rows.length) {
      note = 'Показаны суммы за период. Для расчёта на штуку нужны выручка и количество чистых продаж из одних и тех же данных отчёта.';
    }
    return `${note ? `<p role="status" class="section-hint">${note}</p>` : ''}
      <div class="unit-kpis" aria-label="${scope}">${cards.map(([name,value,pct,detail],i)=>`
      <article class="unit-kpi">
        <div class="unit-kpi-heading"><h3>${name}${incompleteCost && (i===1 || i===3) ? ' '+costNote : ''}</h3>${pct && pct!=='—' ? `<span class="badge ${i===3 ? (value>=0 ? 'badge-green' : 'badge-red') : 'badge-blue'}">${pct}</span>` : ''}</div>
        <strong class="${i===3 && !incompleteCost ? (value>=0 ? 'text-green' : 'text-red') : ''}">${display(value)}</strong>
        ${detail ? `<p>${detail}</p>` : ''}
      </article>`).join('')}</div>
      <div class="unit-charts">
        <section class="unit-chart"><h3>${onUnit ? 'Структура цены 1 товара (100%)' : 'Структура выручки за период'}</h3>${unitDonut(figures,onUnit ? qN : null,incompleteCost)}</section>
        <section class="unit-chart"><h3>Топ-10 моделей по маржинальной прибыли (₽)</h3>${modelRanking(rows)}</section>
      </div>`;
  }

  function unitDonut({m,l,cN,cm,ad,rN},quantity,incompleteCost) {
    if (!(rN>0)) return '<p class="section-hint">Доли доступны при положительной выручке.</p>';
    const parts = [[incompleteCost ? 'Остаток до полной себестоимости' : 'Маржа',m,'margin'],['Логистика',l,'log'],
      [incompleteCost ? 'Учтённая себестоимость' : 'Себестоимость',incompleteCost && cN===0 ? null : cN,'cost'],
      ['Комиссия МП',cm,'fee'],['Реклама и продвижение',ad,'ads']];
    const sum = parts.reduce((total,[,amount])=>total+Math.max(0,amount),0);
    const expenses = l+cN+cm+ad;
    const variableShare = (cm+ad)/rN;
    const breakEven = quantity>0 && variableShare<1 ? Math.ceil(Math.max(0,(cN+l)/quantity/(1-variableShare))*100-1e-8)/100 : null;
    const unitSummary = quantity>0 && !incompleteCost ? [
      ['Цена реализации (100%)',rN/quantity],
      ['Себестоимость и расходы МП на 1 шт.',expenses/quantity,share(expenses,rN)],
      ['Маржа на 1 шт.',m/quantity,share(m,rN)],
      ['Цена безубыточности',breakEven,'0% маржи','Себестоимость и логистика на штуку фиксированы. Комиссия и реклама сохраняют долю от цены.']
    ] : [];
    let offset = 0;
    const arcs = parts.map(([label,amount,code])=>{
      const size = Math.max(0,amount)/sum*100;
      if (!size) return '';
      const gap = size<100 ? Math.min(size*.28,.95) : 0;
      const arc = `<circle class="unit-slice-${code}" cx="77" cy="77" r="58" pathLength="100"
        stroke-dasharray="${size-gap} ${100-size+gap}" stroke-dashoffset="${-offset-gap/2}"><title>${label} · ${share(amount,rN)}</title></circle>`;
      offset += size;
      return arc;
    }).join('');
    return `<div class="unit-donut">
      <svg viewBox="10 10 134 134" role="img" aria-label="${quantity ? 'Доли составляющих цены товара' : 'Доли выручки за период'}">
        <circle cx="77" cy="77" r="58"/><g transform="rotate(-90 77 77)">${arcs}</g>
        <text x="77" y="76" text-anchor="middle">${quantity ? rub(rN/quantity) : '100%'}</text>
        <text x="77" y="94" text-anchor="middle" class="unit-donut-caption">${quantity ? 'за продажу' : 'выручки'}</text>
      </svg>
      <dl>${parts.map(([label,amount,code])=>`<div><dt class="unit-slice-${code} ${amount<0 ? 'unit-negative' : ''}">${label}</dt>
        <dd>${rub(quantity ? unitAmount(amount,quantity) : amount)} <small>${share(amount,rN)}</small></dd></div>`).join('')}</dl>
    </div>${parts.some(([,amount])=>amount<0) ? '<p class="section-hint">Кольцо показывает положительные статьи. Отрицательные суммы указаны в легенде.</p>' : ''}
    ${unitSummary.length ? `<dl class="unit-price-summary" aria-label="Итоги на одну продажу">${unitSummary.map(([label,amount,detail,hint])=>`<div${hint ? ` title="${hint}"` : ''}>
      <dt>${label}</dt><dd>${rub(amount)}${detail ? `<small>${detail}</small>` : ''}</dd></div>`).join('')}</dl>` : ''}`;
  }

  function modelRanking(rows) {
    const byArticle = new Map();
    for (const row of rows) {
      if (rowKind(row)!=='model' || !row.article) continue;
      const item = byArticle.get(row.article) || {code:String(row.articleCode || row.article),title:row.title,profit:0};
      item.profit += row.margin;
      item.missingCost ||= Boolean(row.missingCost);
      item.feesPartial ||= Boolean(row.feesPartial);
      item.feesAllocated ||= Boolean(row.feesAllocated);
      byArticle.set(row.article,item);
    }
    const items = [...byArticle.values()].sort((a,b)=>b.profit-a.profit || a.code.localeCompare(b.code,'ru')).slice(0,10);
    if (!items.length) return '<p class="section-hint">Нет сопоставленных моделей за период.</p>';
    const notes = [
      items.some(row=>row.missingCost) ? 'Для позиций без себестоимости учтено 0 ₽.' : '',
      items.some(row=>row.feesPartial) ? 'В отдельных моделях учтены доступные расходы.' : '',
      items.some(row=>row.feesAllocated) ? 'Общие расходы распределены по выручке, при её отсутствии — по чистым продажам в штуках.' : ''
    ].filter(Boolean);
    const min = Math.min(0,...items.map(row=>row.profit)), max = Math.max(0,...items.map(row=>row.profit));
    const span = max-min || 1, zero = (0-min)/span*100;
    return `<ol class="unit-ranking" style="--unit-zero:${zero}%">${items.map(row=>{
      const left = (Math.min(0,row.profit)-min)/span*100, width = Math.abs(row.profit)/span*100;
      return `<li><strong title="${window.esc(row.title)}">${window.esc(row.code)}</strong>
        <span class="unit-bar" aria-hidden="true"><i class="${row.profit<0 ? 'unit-negative' : ''}" style="left:${left}%;width:${width}%"></i></span>
        <span class="unit-ranking-value">${rub(row.profit)}${row.missingCost || row.feesPartial ? ' '+(row.missingCost ? costNote : feesNote) : ''}</span></li>`;
    }).join('')}</ol>${notes.length ? `<p class="section-hint">${notes.join(' ')}</p>` : ''}`;
  }

  window.renderUnitTab = function () {
    const sec = document.getElementById('page-unit'); if (!sec) return;
    const st = window.unitState, c = window.unitCalcState, rate = window.getAccountingRate();

    const nav = [['WB', '🟣 UNIT ВБ (факт)'], ['OZON', '🔵 UNIT Ozon (факт)'], ['YM', '🟡 UNIT ЯМ (факт)'], ['CALC', '🧮 Калькулятор цены (план)']]
      .map(([k, t]) => `<button type="button" class="btn ${st.sub === k ? 'btn-primary' : ''}" style="display:inline-flex;align-items:center" onclick="unitState.sub='${k}';unitState.model='ALL';saveViewFilter('unit',unitState);renderUnitTab()">${t}</button>`).join('');

    if (st.sub === 'CALC') {
      const modelEntries = window.directoryModels().filter(row=>!row.arch);
      if (!modelEntries.some(row=>row.art===c.model)) c.model = '';
      const usd = c.model ? window.resolveMarketplaceMeta(window.buildSkuIndex(window.directoryMonth()),'',c.model,'').usd : 0;
      const costRub = window.directoryModelRubCost(c.model,window.directoryMonth()) ?? usd * rate, bRate = Math.max(0.1, Math.min(1, window.num(c.buyout) / 100));
      const realLog = (window.num(c.logTo) + (1 - bRate) * window.num(c.logBack)) / bRate;
      const varPct = (window.num(c.commPct) + window.num(c.acqPct) + window.num(c.taxPct) + window.num(c.drrPct)) / 100;
      const fixRub = costRub + realLog + window.num(c.pack), profit = window.num(c.price) * (1 - varPct) - fixRub;
      const marginPct = window.num(c.price) > 0 ? (profit / window.num(c.price)) * 100 : 0;
      const breakEven = fixRub / Math.max(0.05, 1 - varPct), recPrice = fixRub / Math.max(0.05, 1 - varPct - Math.min(0.7, window.num(c.targetMargin) / 100));
      sec.innerHTML = `<div class="card"><div class="card-header"><div class="card-title">🧮 Калькулятор Юнит-экономики SKOS</div></div><div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">${nav}</div>
        <div class="form-grid" data-view-filters style="margin-bottom:12px">
          <div style="grid-column:span 2"><label>Папка-модель (Курс: ${rate} ₽/$)</label><select class="select" onchange="unitCalcState.model=this.value;renderUnitTab()"><option value="">— Выберите модель —</option>${window.getDictOptions(modelEntries.map(row=>({...row,name:row.art,
            dirLabel:window.directoryModelCaption(row)})),c.model)}</select></div>
          <div><label>Цена ₽</label><input type="number" class="input" value="${c.price}" onchange="unitCalcState.price=num(this.value);renderUnitTab()"></div>
          <div><label for="unit-plan-buyout">Плановый выкуп, %</label><input id="unit-plan-buyout" type="number" class="input" value="${c.buyout}" onchange="unitCalcState.buyout=num(this.value);renderUnitTab()"></div>
          <div><label>Комиссия %</label><input type="number" step="0.1" class="input" value="${c.commPct}" onchange="unitCalcState.commPct=num(this.value);renderUnitTab()"></div>
          <div><label>Эквайринг %</label><input type="number" step="0.1" class="input" value="${c.acqPct}" onchange="unitCalcState.acqPct=num(this.value);renderUnitTab()"></div>
          <div><label>Логистика туда ₽</label><input type="number" class="input" value="${c.logTo}" onchange="unitCalcState.logTo=num(this.value);renderUnitTab()"></div>
          <div><label>Возврат ₽</label><input type="number" class="input" value="${c.logBack}" onchange="unitCalcState.logBack=num(this.value);renderUnitTab()"></div>
          <div><label>Упаковка ₽</label><input type="number" class="input" value="${c.pack}" onchange="unitCalcState.pack=num(this.value);renderUnitTab()"></div>
          <div><label>Налог %</label><input type="number" step="0.1" class="input" value="${c.taxPct}" onchange="unitCalcState.taxPct=num(this.value);renderUnitTab()"></div>
          <div><label>ДРР %</label><input type="number" step="0.1" class="input" value="${c.drrPct}" onchange="unitCalcState.drrPct=num(this.value);renderUnitTab()"></div>
          <div><label>Цель маржи %</label><input type="number" class="input" value="${c.targetMargin}" onchange="unitCalcState.targetMargin=num(this.value);renderUnitTab()"></div>
        </div>
        <div class="kpi-grid">
          <div class="kpi-card"><div>Себест. (${usd.toFixed(2)} $)</div><div class="kpi-val">${window.fmtR(costRub)}</div></div>
          <div class="kpi-card"><div>Логист. с выкупом</div><div class="kpi-val">${window.fmtR(realLog)}</div></div>
          <div class="kpi-card highlight"><div>Прибыль с 1 шт</div><div class="kpi-val ${profit >= 0 ? 'text-green' : 'text-red'}">${window.fmtR(profit)} (${marginPct.toFixed(1)}%)</div></div>
          <div class="kpi-card" style="background:#fef2f2"><div>Мин. цена в ноль</div><div class="kpi-val text-red">${window.fmtR(breakEven)}</div></div>
          <div class="kpi-card" style="background:#f0fdf4"><div>Реком. цена (${c.targetMargin}%)</div><div class="kpi-val text-green">${window.fmtR(recPrice)}</div></div>
        </div></div>`;
      return;
    }

    const period = st.yr + '-' + st.mo;
    const orgs = window.directoryRows('orgs',period).filter(row=>!row.arch);
    if (st.org !== 'ALL' && !orgs.some(row=>row.name===st.org)) st.org = 'ALL';
    const active = window.directoryModels(period).filter(row=>!row.arch);
    if (st.model !== 'ALL' && !active.some(row=>[row.art,row.name,row.dirLabel].includes(st.model))) st.model = 'ALL';
    const { rows, articles, reportCount, summaryOnly, unreconciledSummary, detailOverview, costsFromItems, costsFromDirectory, partialReportCost } = window.buildUnitRows(st.sub);
    const visibleArticles = new Set(articles);
    const models = active.filter(row=>visibleArticles.has(row.art)).map(row=>({...row,name:row.art,
      dirLabel:window.directoryModelCaption(row)}));
    const ym = st.sub === 'YM';
    const byVariant = st.groupBy === 'VARIANT';
    const modelRows = rows.filter(row=>rowKind(row)==='model');
    const otherRows = rows.filter(row=>rowKind(row)!=='model');
    if (byVariant) modelRows.sort((a,b)=>String(a.per).localeCompare(String(b.per)) ||
      String(a.org).localeCompare(String(b.org),'ru') || String(a.articleCode).localeCompare(String(b.articleCode),'ru') ||
      String(a.color || '').localeCompare(String(b.color || ''),'ru') || window.compareSkosSizes(a.size,b.size));
    const tableRows = [...modelRows,...otherRows];
    let yrOpts = '<option value="ALL">Все годы</option>';
    for (let y = 2020; y <= 2050; y++) yrOpts += `<option value="${y}"${String(y) === st.yr ? ' selected' : ''}>${y}</option>`;
    const mos = [['ALL', 'Все месяцы'], ['01', 'Январь'], ['02', 'Февраль'], ['03', 'Март'], ['04', 'Апрель'], ['05', 'Май'], ['06', 'Июнь'], ['07', 'Июль'], ['08', 'Август'], ['09', 'Сентябрь'], ['10', 'Октябрь'], ['11', 'Ноябрь'], ['12', 'Декабрь']];
    const moOpts = mos.map(([k, v]) => `<option value="${k}"${k === st.mo ? ' selected' : ''}>${v}</option>`).join('');
    const tot = rows.reduce((a, r) => { a.qS += r.qS; a.qR += r.qR; a.qN += r.netQty; a.rN += r.netRev; a.cN += r.cNet; a.l += r.log; a.cm += r.comm; a.ad += r.ads || 0; a.m += r.margin; return a; }, { qS: 0, qR: 0, qN: 0, rN: 0, cN: 0, l: 0, cm: 0, ad: 0, m: 0 });
    const tRent = tot.rN>0 ? tot.m/tot.rN*100 : 0;
    const totalMissingCost = partialReportCost || rows.some(row=>row.missingCost) || Boolean(summaryOnly && tot.rN && !tot.cN);

    const quantity = (value,partial) => Number.isSafeInteger(value) ? decimal.format(value)+(partial ? ' '+quantityNote : '') : '—';
    const percentOfUnits = (available,value) => available ? percent.format(value/100) : '—';
    const legacyQuantity = !summaryOnly && !rows.some(row=>row.missingQuantity) && (tot.qS>0 || tot.qR>0);
    const counts = detailOverview?.quantities || {sold:legacyQuantity ? tot.qS : null,returned:legacyQuantity ? tot.qR : null,
      net:legacyQuantity ? tot.qN : null};
    const matchedTotal = detailOverview ? detailOverview.partial===false : !unreconciledSummary;
    const showTotalEach = matchedTotal && counts.net>0 && !detailOverview?.feesPartial;
    const covered = (!matchedTotal || detailOverview?.feesPartial) && detailOverview?.hasQuantity ? detailOverview : null;
    const totalLabel = ym && st.model === 'ALL' && reportCount
      ? 'ИТОГО ПО ОТЧЁТАМ (' + reportCount + ')'
      : 'ИТОГО (' + rows.length + ' строк)';
    const each = (amount,count,show) => rub(show ? unitAmount(amount,count) : null);
    const costCell = (amount,revenue,note = '') => `<td class="num">${rub(note && amount===0 ? null : amount)}${note ? ' '+note : ` <small>(${share(amount,revenue)})</small>`}</td>`;
    const cells = (r,hasEach) => {
      const sales = `
      <td class="num">${quantity(r.qS,r.soldPartial)}</td><td class="num text-red">${quantity(r.qR,r.returnedPartial)}</td><td class="num bold">${quantity(r.netQty,r.netPartial)}</td>
      <td class="num">${percentOfUnits(r.qS>0 && r.qR!=null && !r.soldPartial && !r.returnedPartial,r.retPct)}</td>
      <td class="num bold">${each(r.netRev,r.netQty,hasEach)}</td><td class="num bold">${rub(r.netRev)}</td>`;
      const cost = `${costCell(r.cNet,r.netRev,r.missingCost ? costNote : '')}<td class="num">${each(r.cNet,r.netQty,hasEach && !r.missingCost)}</td>`;
      const feeTag = r.feesPartial ? feesNote : '';
      const marginTag = r.missingCost ? costNote : feeTag;
      const expensesOnUnit = hasEach && !r.feesPartial;
      const marginColor = marginTag ? '' : r.margin>=0 ? 'text-green' : 'text-red';
      return `${sales}${cost}
      ${costCell(r.log,r.netRev,feeTag)}<td class="num">${each(r.log,r.netQty,expensesOnUnit)}</td>
      ${costCell(r.comm,r.netRev,feeTag)}<td class="num">${each(r.comm,r.netQty,expensesOnUnit)}</td>
      ${costCell(r.ads,r.netRev,feeTag)}${byVariant ? `<td class="num">${each(r.ads,r.netQty,expensesOnUnit)}</td>` : ''}
      <td class="num bold ${marginColor}">${rub(r.margin)}${marginTag ? ' '+marginTag : ''}</td>
      <td class="num bold ${marginColor}">${each(r.margin,r.netQty,expensesOnUnit && !r.missingCost)}</td>
      <td class="num">${marginTag ? '—' : `<span class="badge ${r.rentPct>=25 ? 'badge-green' : r.rentPct>=10 ? 'badge-amber' : 'badge-red'}">${share(r.margin,r.netRev)}</span>`}</td>`;
    };
    const directoryLabels = new Map();
    const labelAt = (directory,value,period) => {
      const key = JSON.stringify([directory,value,period]);
      if (!directoryLabels.has(key)) directoryLabels.set(key,window.directoryName(directory,value,period));
      return directoryLabels.get(key);
    };
    const rowHtml = r => {
      const kind = rowKind(r);
      const label = kind==='model' ? window.directoryModelCaption({articleCode:r.articleCode,dirLabel:r.title}) :
        kind==='unmatched' ? 'Товары без сопоставления' : 'Общие суммы отчёта';
      return `<tr>
        <td>${window.esc(labelAt('orgs',r.org,r.per))}</td><td>${window.esc(r.per)}</td><td class="bold">${window.esc(label)}</td>
        ${byVariant ? `<td>${window.esc(labelAt('dictColors',r.color,r.per) || '—')}</td><td>${window.esc(labelAt('dictSizes',r.size,r.per) || '—')}</td>` : ''}
        ${cells({...r,
          qS:(r.soldKnown ?? (!r.missingQuantity && (r.qS>0 || r.qR>0))) ? r.qS : null,
          qR:(r.returnsKnown ?? (!r.missingQuantity && (r.qS>0 || r.qR>0))) ? r.qR : null,
          netQty:(r.netKnown ?? (!r.missingQuantity && (r.qS>0 || r.qR>0))) ? r.netQty : null
        },!r.netPartial && (r.netKnown ?? !r.missingQuantity) && r.netQty>0)}</tr>`;
    };
    const total = {qS:counts.sold,qR:counts.returned,netQty:counts.net,soldPartial:counts.soldPartial,
      returnedPartial:counts.returnedPartial,netPartial:counts.netPartial,netRev:tot.rN,cNet:tot.cN,log:tot.l,comm:tot.cm,ads:tot.ad,margin:tot.m,
      retPct:counts.sold>0 ? 100*counts.returned/counts.sold : 0,rentPct:tRent,missingCost:totalMissingCost};
    const coveredRow = covered && {qS:covered.unpaired ? null : covered.qS,qR:covered.unpaired ? null : covered.qR,netQty:covered.qN,netRev:covered.rN,cNet:covered.cN,
      log:covered.l,comm:covered.cm,ads:covered.ad,margin:covered.m,missingCost:covered.missingCost,feesPartial:covered.feesPartial,
      retPct:covered.qS>0 ? 100*covered.qR/covered.qS : 0,rentPct:covered.rN>0 ? 100*covered.m/covered.rN : 0};

    sec.innerHTML = `<div class="card"><div class="card-header"><div class="card-title">🧮 Юнит-экономика SKOS (${st.sub}) — ${byVariant ? 'По цветам и размерам' : 'По папкам-моделям'}</div></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">${nav}</div>
      <div class="form-grid" data-view-filters style="margin-bottom:10px">
        <div><label>Юрлицо / Аккаунт</label><select class="select" onchange="unitState.org=this.value;saveViewFilter('unit',unitState);renderUnitTab()"><option value="ALL">Все аккаунты</option>${window.getDictOptions(orgs,st.org)}</select></div>
        <div><label for="unit-year">Год</label><select id="unit-year" class="select" onchange="unitState.yr=this.value;saveViewFilter('unit',unitState);renderUnitTab()">${yrOpts}</select></div>
        <div><label>Месяц</label><select class="select" onchange="unitState.mo=this.value;saveViewFilter('unit',unitState);renderUnitTab()">${moOpts}</select></div>
        <div style="grid-column:span 2"><label>Модель (${models.length})</label><select class="select" onchange="unitState.model=this.value;saveViewFilter('unit',unitState);renderUnitTab()"><option value="ALL">Все модели</option>${window.getDictOptions(models,st.model)}</select></div>
        <div><label for="unit-group-by">Детализация</label><select id="unit-group-by" class="select" onchange="unitState.groupBy=this.value;saveViewFilter('unit',unitState);renderUnitTab()">
          <option value="MODEL" ${byVariant ? '' : 'selected'}>По моделям</option><option value="VARIANT" ${byVariant ? 'selected' : ''}>Артикул, цвет и размер</option>
        </select></div>
      </div>
      ${unitOverview({...tot,qN:counts.net},rows,showTotalEach,covered,totalMissingCost)}
      ${totalMissingCost ? '<p class="section-hint">* Для части продаж себестоимость отсутствует. В таблице показан остаток после учтённых расходов.</p>' : ''}
      ${costsFromDirectory ? '<p class="section-hint">Там, где в отчёте отсутствует себестоимость, она рассчитана по подтверждённым штукам и цене из справочника за месяц.</p>' :
        costsFromItems ? '<p class="section-hint">Для отчётов без итога себестоимости учтены сохранённые стоимости товарных строк.</p>' : ''}
      ${otherRows.length ? '<p class="section-hint">Итоги включают товары без сопоставления и общие суммы отчёта, если они есть в выбранном периоде.</p>' : ''}
      ${unreconciledSummary ? '<p role="status" class="kpi-sub">Суммы детализации расходятся со сводом. Разница показана в общих суммах без привязки к товару.</p>' : ''}
      <div class="unit-table-scroll" tabindex="0" role="region" aria-label="Таблица юнит-экономики">
        <table class="unit-report-table">
          <thead><tr><th>Аккаунт</th><th>Период</th><th>Папка-модель</th>${byVariant ? '<th>Цвет</th><th>Размер</th>' : ''}
            <th class="num">Прод</th><th class="num">Возвр</th><th class="num">Чист</th><th class="num">Возврат %</th>
            <th class="num">Выручка/шт</th><th class="num">Выручка ₽</th><th class="num">Себест ₽ (%)</th><th class="num">Себ/шт</th>
            <th class="num">Логист ₽ (%)</th><th class="num">Лог/шт</th><th class="num">Комиссия ₽ (%)</th><th class="num">Ком/шт</th>
            <th class="num">Реклама ₽ (%)</th>${byVariant ? '<th class="num">Реклама/шт</th>' : ''}<th class="num">Маржа ₽</th>
            <th class="num">Маржа/шт</th><th class="num">Рентаб %</th></tr>
          <tr class="unit-total"><td colspan="${byVariant ? 5 : 3}">${totalLabel}</td>${cells(total,showTotalEach)}</tr>
          ${coveredRow ? `<tr class="unit-covered"><th scope="row" colspan="${byVariant ? 5 : 3}">С количеством из отчётов</th>${cells(coveredRow,covered.qN>0)}</tr>` : ''}</thead>
          <tbody>${rows.length ? '' : `<tr><td colspan="${byVariant ? 22 : 19}">Нет данных за выбранный период</td></tr>`}</tbody>
        </table>
      </div></div>
      ${st.model==='ALL' ? window.manualMarketplaceReference?.({year:st.yr,month:st.mo,org:st.org,market:st.sub}) || '' : ''}`;
    return {rows:tableRows,rowHtml};
  };

})();
