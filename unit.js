/* === SKOS Finance 3.0 — Точная Юнит-экономика (только чтение из базы сайта) === */
(function () {
  window.unitState = { sub: 'WB', org: 'ALL', yr: '2026', mo: 'ALL', model: 'ALL', groupBy: 'MODEL', ...window.loadViewFilter('unit',{}) };
  window.unitCalcState = { mp: 'WB', model: '', price: 4500, buyout: 88, commPct: 37, acqPct: 1.5, logTo: 350, logBack: 50, pack: 65, taxPct: 6, drrPct: 5, targetMargin: 30 };

  function hidePages(keepId) {
    document.querySelectorAll('[id^="tab-"], [id^="page-"], [id^="sec-"], .tab-sec, .page').forEach(el => {
      const show = el.id === keepId;
      el.classList.toggle('hidden', !show);
      el.classList.toggle('active', show);
      el.style.display = show ? 'block' : 'none';
    });
  }

  window.mountUnitNav = function () {
    const abcBtn = document.getElementById('nav-abc');
    const abcSec = document.getElementById('tab-abc') || document.getElementById('page-abc') || document.getElementById('sec-abc') || document.querySelector('[id$="-abc"]');
    if (abcBtn && !document.getElementById('nav-unit')) {
      const btn = document.createElement('button');
      btn.id = 'nav-unit'; btn.type = 'button'; btn.className = 'nav-btn';
      btn.textContent = '🧮 Юнит-экономика (WB / Ozon / ЯМ)';
      btn.onclick = () => {
        document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        hidePages('page-unit');
        const crumb = document.getElementById('crumb');
        if (crumb) crumb.textContent = 'SKOS / Юнит-экономика';
        window.renderUnitTab();
      };
      abcBtn.insertAdjacentElement('afterend', btn);
    }
    if (abcSec && !document.getElementById('page-unit')) {
      const sec = document.createElement('div');
      sec.id = 'page-unit';
      sec.className = abcSec.className;
      sec.style.display = 'none';
      abcSec.insertAdjacentElement('afterend', sec);
    }
    document.querySelectorAll('.nav-btn:not(#nav-unit)').forEach(b => {
      if (!b.dataset.uClean) {
        b.dataset.uClean = '1';
        b.addEventListener('click', () => {
          document.getElementById('nav-unit')?.classList.remove('active');
          const u = document.getElementById('page-unit');
          if (u) { u.classList.add('hidden'); u.classList.remove('active'); u.style.display = 'none'; }
          document.querySelectorAll('[id^="tab-"], [id^="page-"], [id^="sec-"], .tab-sec, .page').forEach(el => {
            if (el.id !== 'page-unit') el.style.removeProperty('display');
          });
        }, true);
      }
    });
  };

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

    const map = new Map(), modelsSet = new Set(), rate = window.getRate();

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
      const cNet = uUsd > 0 ? (qN * uUsd * rate) : (qN > 0 ? window.num(s.cost || 0) : 0);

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
      const buyoutPct = totalTried > 0 ? (netQty / totalTried) * 100 : 0;
      const avgCheck = netQty > 0 ? x.netRev / netQty : 0;
      const costPct = x.netRev > 0 ? (x.cNet / x.netRev) * 100 : 0, costUnit = netQty > 0 ? x.cNet / netQty : 0;
      const logPct = x.netRev > 0 ? (x.log / x.netRev) * 100 : 0, logUnit = netQty > 0 ? x.log / netQty : 0;
      const commPct = x.netRev > 0 ? (x.comm / x.netRev) * 100 : 0, commUnit = netQty > 0 ? x.comm / netQty : 0;
      const margin = x.netRev - x.cNet - x.log - x.comm, margUnit = netQty > 0 ? margin / netQty : 0;
      const rentPct = x.netRev > 0 ? (margin / x.netRev) * 100 : 0;
      return Object.assign(x, { qS: totalTried, netQty, retPct, buyoutPct, avgCheck, costPct, costUnit, logPct, logUnit, commPct, commUnit, margin, margUnit, rentPct });
    }).sort((a, b) => b.netRev - a.netRev);

    return { rows, articles: Array.from(modelsSet).sort() };
  };
  window.renderUnitTab = function () {
    window.mountUnitNav();
    const sec = document.getElementById('page-unit'); if (!sec) return;
    const st = window.unitState, c = window.unitCalcState, rate = window.getRate();

    const nav = [['WB', '🟣 UNIT ВБ (факт)'], ['OZON', '🔵 UNIT Ozon (факт)'], ['YM', '🟡 UNIT ЯМ (факт)'], ['CALC', '🧮 Калькулятор цены (план)']]
      .map(([k, t]) => `<button type="button" class="btn ${st.sub === k ? 'btn-primary' : ''}" style="display:inline-flex;align-items:center" onclick="unitState.sub='${k}';unitState.model='ALL';saveViewFilter('unit',unitState);renderUnitTab()">${t}</button>`).join('');

    if (st.sub === 'CALC') {
      const modelEntries = window.directoryModels().filter(row=>!row.arch);
      if (!modelEntries.some(row=>row.art===c.model)) c.model = '';
      const usd = c.model ? window.resolveMarketplaceMeta(window.buildSkuIndex(window.directoryMonth()),'',c.model,'').usd : 0;
      const costRub = usd * rate, bRate = Math.max(0.1, Math.min(1, window.num(c.buyout) / 100));
      const realLog = (window.num(c.logTo) + (1 - bRate) * window.num(c.logBack)) / bRate;
      const varPct = (window.num(c.commPct) + window.num(c.acqPct) + window.num(c.taxPct) + window.num(c.drrPct)) / 100;
      const fixRub = costRub + realLog + window.num(c.pack), profit = window.num(c.price) * (1 - varPct) - fixRub;
      const marginPct = window.num(c.price) > 0 ? (profit / window.num(c.price)) * 100 : 0;
      const breakEven = fixRub / Math.max(0.05, 1 - varPct), recPrice = fixRub / Math.max(0.05, 1 - varPct - Math.min(0.7, window.num(c.targetMargin) / 100));
      sec.innerHTML = `<div class="card"><div class="card-header"><div class="card-title">🧮 Калькулятор Юнит-экономики SKOS</div></div><div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">${nav}</div>
        <div class="form-grid" style="margin-bottom:12px">
          <div style="grid-column:span 2"><label>Папка-модель (Курс: ${rate} ₽/$)</label><select class="select" onchange="unitCalcState.model=this.value;renderUnitTab()"><option value="">— Выберите модель —</option>${window.getDictOptions(modelEntries.map(row=>({...row,name:row.art,
            dirLabel:row.dirLabel===row.art ? row.art : row.art+' · '+row.dirLabel})),c.model)}</select></div>
          <div><label>Цена ₽</label><input type="number" class="input" value="${c.price}" onchange="unitCalcState.price=num(this.value);renderUnitTab()"></div>
          <div><label>% Выкупа</label><input type="number" class="input" value="${c.buyout}" onchange="unitCalcState.buyout=num(this.value);renderUnitTab()"></div>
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
    const { rows, articles, reportCount, summaryOnly, unreconciledSummary } = window.buildUnitRows(st.sub);
    const visibleArticles = new Set(articles);
    const models = active.filter(row=>visibleArticles.has(row.art)).map(row=>({...row,name:row.art,
      dirLabel:row.dirLabel===row.art ? row.art : row.art+' · '+row.dirLabel}));
    const ym = st.sub === 'YM';
    const byVariant = st.groupBy === 'VARIANT';
    let yrOpts = '<option value="ALL">Все года</option>';
    for (let y = 2020; y <= 2050; y++) yrOpts += `<option value="${y}"${String(y) === st.yr ? ' selected' : ''}>${y}</option>`;
    const mos = [['ALL', 'Все месяцы'], ['01', 'Январь'], ['02', 'Февраль'], ['03', 'Март'], ['04', 'Апрель'], ['05', 'Май'], ['06', 'Июнь'], ['07', 'Июль'], ['08', 'Август'], ['09', 'Сентябрь'], ['10', 'Октябрь'], ['11', 'Ноябрь'], ['12', 'Декабрь']];
    const moOpts = mos.map(([k, v]) => `<option value="${k}"${k === st.mo ? ' selected' : ''}>${v}</option>`).join('');
    const tot = rows.reduce((a, r) => { a.qS += r.qS; a.qR += r.qR; a.qN += r.netQty; a.rN += r.netRev; a.cN += r.cNet; a.l += r.log; a.cm += r.comm; a.ad += r.ads || 0; a.m += r.margin; return a; }, { qS: 0, qR: 0, qN: 0, rN: 0, cN: 0, l: 0, cm: 0, ad: 0, m: 0 });
    const tRet = tot.qS > 0 ? (tot.qR / tot.qS) * 100 : 0, tBuy = tot.qS > 0 ? Math.max(0,tot.qN) / tot.qS * 100 : 0, tAvg = tot.qN > 0 ? tot.rN / tot.qN : 0;
    const tCostP = tot.rN > 0 ? (tot.cN / tot.rN) * 100 : 0, tCostU = tot.qN > 0 ? tot.cN / tot.qN : 0;
    const tLogP = tot.rN > 0 ? (tot.l / tot.rN) * 100 : 0, tLogU = tot.qN > 0 ? tot.l / tot.qN : 0;
    const tCommP = tot.rN > 0 ? (tot.cm / tot.rN) * 100 : 0, tCommU = tot.qN > 0 ? tot.cm / tot.qN : 0;
    const tMargU = tot.qN > 0 ? tot.m / tot.qN : 0, tRent = tot.rN > 0 ? (tot.m / tot.rN) * 100 : 0;

    const quantity = (show, value) => !ym || show ? value : '—';
    const fmtPct = number => number.toFixed(1) + '%';
    const percent = (available,value) => available ? fmtPct(value) : '—';
    const showTotalQuantity = !summaryOnly && (tot.qS > 0 || tot.qR > 0);
    const showTotalPercent = showTotalQuantity && tot.qS > 0;
    const showTotalEach = showTotalQuantity && !unreconciledSummary && tot.qN > 0;
    const totalLabel = ym && st.model === 'ALL' && reportCount
      ? 'ИТОГО ПО ОТЧЁТАМ (' + reportCount + ')'
      : 'ИТОГО (' + rows.length + ' строк)';
    const trs = rows.map(r => {
      const showQuantity = r.qS > 0 || r.qR > 0;
      const showEach = showQuantity && r.netQty > 0;
      return `<tr>
      <td>${window.esc(window.directoryName('orgs',r.org,r.per))}</td><td>${window.esc(r.per)}</td><td class="bold">${window.esc(r.article && r.article !== r.title ? r.article + ' — ' + r.title : r.title)}</td>
      ${byVariant ? `<td>${window.esc(window.directoryName('dictColors',r.color,r.per) || '—')}</td><td>${window.esc(window.directoryName('dictSizes',r.size,r.per) || '—')}</td>` : ''}
      <td class="num">${quantity(showQuantity, r.qS)}</td><td class="num text-red">${quantity(showQuantity, r.qR)}</td><td class="num bold">${quantity(showQuantity, r.netQty)}</td>
      <td class="num bold text-green">${percent(r.qS > 0,r.buyoutPct)}</td><td class="num">${percent(r.qS > 0,r.retPct)}</td>
      <td class="num bold">${window.fmtR(r.netRev)}</td><td class="num bold" style="background:#f8fafc">${quantity(showEach, window.fmtR(r.avgCheck))}</td>
      <td class="num">${window.fmtR(r.cNet)} (${r.costPct.toFixed(0)}%)</td><td class="num" style="background:#f8fafc">${quantity(showEach, window.fmtR(r.costUnit))}</td>
      <td class="num">${window.fmtR(r.log)} (${r.logPct.toFixed(0)}%)</td><td class="num" style="background:#f8fafc">${quantity(showEach, window.fmtR(r.logUnit))}</td>
      <td class="num">${window.fmtR(r.comm)} (${r.commPct.toFixed(0)}%)</td><td class="num" style="background:#f8fafc">${quantity(showEach, window.fmtR(r.commUnit))}</td>
      <td class="num">${window.fmtR(r.ads)}</td>
      ${byVariant ? `<td class="num">${showEach ? window.fmtR(r.adsUnit) : '—'}</td>` : ''}
      <td class="num bold ${r.margin >= 0 ? 'text-green' : 'text-red'}">${window.fmtR(r.margin)}</td>
      <td class="num bold ${r.margUnit >= 0 ? 'text-green' : 'text-red'}" style="background:#f0fdf4">${quantity(showEach, window.fmtR(r.margUnit))}</td>
      <td class="num"><span class="badge ${r.rentPct >= 25 ? 'badge-green' : (r.rentPct >= 10 ? 'badge-amber' : 'badge-red')}">${r.rentPct.toFixed(1)}%</span></td>
    </tr>`;
    }).join('');

    sec.innerHTML = `<div class="card"><div class="card-header"><div class="card-title">🧮 Юнит-экономика SKOS (${st.sub}) — ${byVariant ? 'По цветам и размерам' : 'По папкам-моделям'}</div></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">${nav}</div>
      <div class="form-grid" style="margin-bottom:10px">
        <div><label>Юрлицо / Аккаунт</label><select class="select" onchange="unitState.org=this.value;saveViewFilter('unit',unitState);renderUnitTab()"><option value="ALL">Все аккаунты</option>${window.getDictOptions(orgs,st.org)}</select></div>
        <div><label>Год (2020–2050)</label><select class="select" onchange="unitState.yr=this.value;saveViewFilter('unit',unitState);renderUnitTab()">${yrOpts}</select></div>
        <div><label>Месяц</label><select class="select" onchange="unitState.mo=this.value;saveViewFilter('unit',unitState);renderUnitTab()">${moOpts}</select></div>
        <div style="grid-column:span 2"><label>Модель (${models.length})</label><select class="select" onchange="unitState.model=this.value;saveViewFilter('unit',unitState);renderUnitTab()"><option value="ALL">Все модели</option>${window.getDictOptions(models,st.model)}</select></div>
        <div><label for="unit-group-by">Детализация</label><select id="unit-group-by" class="select" onchange="unitState.groupBy=this.value;saveViewFilter('unit',unitState);renderUnitTab()">
          <option value="MODEL" ${byVariant ? '' : 'selected'}>По моделям</option><option value="VARIANT" ${byVariant ? 'selected' : ''}>Артикул, цвет и размер</option>
        </select></div>
      </div>
      ${ym && rows.length && (summaryOnly || !showTotalQuantity) ? '<p role="status" class="kpi-sub">Нет детализации по товарам для части или всех выбранных отчётов. Общие суммы показаны по сводам. Количество и показатели на штуку доступны в строках с детализацией.</p>' : ''}
      ${byVariant ? '<p class="section-hint">Суммы на штуку рассчитаны по продажам за вычетом возвратов. Расходы без привязки показаны отдельной строкой.</p>' : ''}
      ${unreconciledSummary ? '<p role="status" class="kpi-sub">Суммы детализации расходятся со сводом. Разница показана в общих суммах без привязки к товару. Показатели на штуку доступны по товарам.</p>' : ''}
      <div style="overflow-x:auto"><table style="font-size:11.5px;white-space:nowrap">
        <thead>
          <tr><th>Аккаунт</th><th>Период</th><th>Папка-модель</th>${byVariant ? '<th>Цвет</th><th>Размер</th>' : ''}<th class="num">Прод</th><th class="num">Возвр</th><th class="num">Чист</th><th class="num">Выкуп %</th><th class="num">%возв</th><th class="num">Выручка ₽</th><th class="num" style="background:#eef2ff">Ср.чек/шт</th><th class="num">Себест ₽</th><th class="num" style="background:#eef2ff">Себ/шт</th><th class="num">Логист ₽</th><th class="num" style="background:#eef2ff">Лог/шт</th><th class="num">Комиссия и услуги</th><th class="num" style="background:#eef2ff">Ком/шт</th><th class="num">Продвижение ₽</th>${byVariant ? '<th class="num">Продвижение/шт</th>' : ''}<th class="num">Маржа ₽</th><th class="num" style="background:#dcfce7">Маржа/шт</th><th class="num">Рентаб</th></tr>
          <tr style="background:#f1f5f9;font-weight:800"><td colspan="${byVariant ? 5 : 3}">${totalLabel}</td><td class="num">${quantity(showTotalQuantity, tot.qS)}</td><td class="num text-red">${quantity(showTotalQuantity, tot.qR)}</td><td class="num">${quantity(showTotalQuantity, tot.qN)}</td><td class="num text-green">${percent(showTotalPercent,tBuy)}</td><td class="num">${percent(showTotalPercent,tRet)}</td><td class="num">${window.fmtR(tot.rN)}</td><td class="num">${quantity(showTotalEach, window.fmtR(tAvg))}</td><td class="num">${window.fmtR(tot.cN)} (${tCostP.toFixed(0)}%)</td><td class="num">${quantity(showTotalEach, window.fmtR(tCostU))}</td><td class="num">${window.fmtR(tot.l)} (${tLogP.toFixed(0)}%)</td><td class="num">${quantity(showTotalEach, window.fmtR(tLogU))}</td><td class="num">${window.fmtR(tot.cm)} (${tCommP.toFixed(0)}%)</td><td class="num">${quantity(showTotalEach, window.fmtR(tCommU))}</td><td class="num">${window.fmtR(tot.ad)}</td>${byVariant ? `<td class="num">${showTotalEach ? window.fmtR(tot.ad/tot.qN) : '—'}</td>` : ''}<td class="num ${tot.m >= 0 ? 'text-green' : 'text-red'}">${window.fmtR(tot.m)}</td><td class="num ${tMargU >= 0 ? 'text-green' : 'text-red'}">${quantity(showTotalEach, window.fmtR(tMargU))}</td><td class="num">${tRent.toFixed(1)}%</td></tr>
        </thead><tbody>${trs || `<tr><td colspan="${byVariant ? 23 : 20}">Нет данных за выбранный период</td></tr>`}</tbody>
      </table></div></div>`;
  };

  let _cloudTicks = 0;
  const _cloudWatch = setInterval(() => {
    window.mountUnitNav();
    if (window.db && (window.db.reports || []).length > 0) {
      _cloudTicks++;
      if (document.getElementById('nav-unit')?.classList.contains('active')) window.renderUnitTab();
      const svodBtn = document.getElementById('nav-svod');
      if (svodBtn && svodBtn.classList.contains('active')) {
        if (typeof window.onPerChange === 'function') window.onPerChange();
        if (typeof window.render === 'function') window.render();
      }
      if (_cloudTicks >= 4) clearInterval(_cloudWatch);
    }
  }, 500);
  window.mountUnitNav();
})();
