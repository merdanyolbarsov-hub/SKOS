import {parseSummaryMoney,sumSummaryCents} from './summary-accounting.mjs';
import {buildTaxEstimate,estimateTaxDay,readTaxFacts,taxEstimateProfile,taxEstimateStart,validTaxDate} from './summary-tax-estimate.mjs';

const RUB = new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'});
const dateFmt = new Intl.DateTimeFormat('ru-RU',{dateStyle:'long',timeZone:'UTC'});
const rub = cents=>Number.isSafeInteger(cents) ? RUB.format(cents/100) : 'Нет данных';
const dateLabel = day=>dateFmt.format(new Date(day+'T00:00:00Z'));
const el = (doc,tag,text='',cls='')=>{
  const node=doc.createElement(tag);
  if (text) node.textContent=text;
  if (cls) node.className=cls;
  return node;
};
const button = (doc,title,cls='btn')=>Object.assign(el(doc,'button',title,cls),{type:'button'});
const states = db=>db?.erp?.skosTaxEstimate?.version===1 ? db.erp.skosTaxEstimate.organizations ?? {} : {};
const stateFor = (db,name)=>{
  const all=states(db), row=Object.hasOwn(all,name) ? all[name] : null;
  return row && typeof row==='object' ? row : {};
};
const resolveFor = (w,orgs)=>w.skosSummaryMarketplace?.legalEntities(orgs) ||
  (value=>orgs.find(row=>row.id===value)?.name ?? value);
const percent = bps=>String(bps/100).replace('.',',')+' %';
const maxByDate=(day,today)=>day<today ? day : today;

export function taxSelectedDay(scope={},today) {
  if (validTaxDate(scope.through)) return maxByDate(scope.through,today);
  const year = /^\d{4}$/u.test(scope.year) ? Number(scope.year) : Number(today.slice(0,4));
  const month = /^0[1-9]$|^1[0-2]$/u.test(scope.month) ? Number(scope.month) : 12;
  const last = new Date(Date.UTC(year,month,0)).toISOString().slice(0,10);
  return maxByDate(last,today);
}

export function createTaxEstimateView(w=window,doc=document) {
  const section = doc.getElementById('tab-dash'), host = doc.getElementById('summary-kpis');
  if (!section || !host) return {paint() {}};
  const dialog = el(doc,'dialog','','summary-metric-dialog');
  dialog.setAttribute('aria-labelledby','summary-estimated-tax-title');
  const bar=el(doc,'div','','summary-dialog-header');
  const title=el(doc,'h2','Примерный налог');
  title.id='summary-estimated-tax-title';
  const close=button(doc,'×');
  close.setAttribute('aria-label','Закрыть');
  close.onclick=()=>dialog.close();
  bar.append(title,close);
  const info=el(doc,'p','','summary-metric-note');
  const controls=el(doc,'div','','summary-period-fields');
  const date=Object.assign(el(doc,'input','','input'),{type:'date',min:'2020-01-01',required:true});
  const org=el(doc,'select','','filter-select');
  const orgLabel=el(doc,'label','Организация'), dateTitle=el(doc,'label','Выбранный день');
  orgLabel.append(org); dateTitle.append(date);
  controls.append(orgLabel,dateTitle);
  const formHost=el(doc,'div');
  const report=el(doc,'div','','summary-metric-table');
  dialog.append(bar,info,controls,report,formHost);
  section.append(dialog);

  const trigger=button(doc,'','summary-kpi-card');
  trigger.dataset.summaryEstimatedTax='';
  trigger.setAttribute('aria-haspopup','dialog');
  const value=el(doc,'strong','','summary-kpi-value');
  const meta=el(doc,'small','','summary-kpi-meta');
  trigger.append(el(doc,'span','Примерный налог','summary-kpi-label'),value,meta);
  let current=null,lastKey='',chosenOrg='',chosenDay='';
  const editable=owner=>!w.__skosReadOnly &&
    w.skosOrganizationArchive?.isActive?.(owner,w.db)!==false;
  function paintCard() {
    const grid=host.querySelector('.summary-kpi-grid');
    if (!grid || !current?.names.length) { trigger.remove(); return; }
    if (trigger.parentNode!==grid) grid.append(trigger);
    const amounts=current.names.map(name=>{
      const {profiles,daily}=stateFor(w.db,name) || {};
      return estimateTaxDay(current.today,profiles,daily);
    });
    value.textContent=rub(sumSummaryCents(amounts));
    const selected=chosenDay && chosenDay!==current.today ? ' · Выбран '+chosenDay : '';
    meta.textContent = 'Сегодня МСК · по юрлицам'+selected;
  }

  const inputField = (label,type,name)=> {
    const wrap=el(doc,'label',label);
    const input=Object.assign(el(doc,'input','','input'),{type,name,required:true});
    wrap.append(input);
    return {wrap,input};
  };
  function saveOwner(owner,change) {
    if (!editable(owner)) return false;
    const db=w.db;
    if (!db.erp || typeof db.erp!=='object') db.erp={};
    const next=change(stateFor(db,owner));
    db.erp.skosTaxEstimate={version:1,organizations:{...states(db),[owner]:next}};
    w.save?.(true);
    return true;
  }
  function editor(owner,model) {
    formHost.replaceChildren();
    if (!editable(owner) || chosenDay<taxEstimateStart) return;
    const settings=el(doc,'details');
    settings.append(el(doc,'summary','Настройки режима, ставки и налоговая база'));
    const config=el(doc,'form');
    const configFields=el(doc,'div','','summary-period-fields');
    const regime=inputField('Налоговый режим (по данным бухгалтера)','text','regime');
    regime.input.maxLength=80;
    const from=inputField('Ставка действует с','date','from');
    from.input.min=taxEstimateStart;
    from.input.max='2050-12-31';
    const rate=inputField('Ставка, %','number','rate');
    Object.assign(rate.input,{min:'0',max:'100',step:'0.01'});
    const basis=el(doc,'select','','filter-select'), baseLabel=el(doc,'label','Вид расчётной базы');
    basis.append(Object.assign(el(doc,'option','Облагаемые доходы'),{value:'income'}),
      Object.assign(el(doc,'option','Облагаемые доходы минус принимаемые расходы'),{value:'net'}));
    basis.value='income';
    baseLabel.append(basis);
    from.input.value=chosenDay;
    if (model.setting) {
      regime.input.value=model.setting.regime;
      rate.input.value=String(model.setting.rateBps/100);
      basis.value=model.setting.basis;
    }
    configFields.append(regime.wrap,from.wrap,rate.wrap,baseLabel);
    const configSubmit=Object.assign(button(doc,'Сохранить настройки оценки'),{type:'submit'});
    const status=el(doc,'p','','summary-metric-note');
    status.setAttribute('role','status');
    config.append(configFields,configSubmit,status);
    config.onsubmit=event=>{
      event.preventDefault();
      const entry=taxEstimateProfile({from:from.input.value,regime:regime.input.value,
        rateBps:parseSummaryMoney(rate.input.value),basis:basis.value});
      if (!entry || !saveOwner(owner,state=>({...state,profiles:[
        ...(Array.isArray(state.profiles) ? state.profiles : []).filter(row=>row.from!==entry.from),entry]}))) {
        status.textContent='Не удалось сохранить: проверьте дату, ставку и права доступа.';
        return;
      }
      paintCard(); paintDialog('Настройки оценки сохранены.',true);
    };
    settings.append(config);
    if (model.profiles.length) {
      const timeline=el(doc,'ul');
      for (const profile of model.profiles) timeline.append(el(doc,'li',
        profile.from+' · '+profile.regime+' · '+percent(profile.rateBps)));
      settings.append(timeline);
    }

    const daily=el(doc,'form'), fields=el(doc,'div','','summary-period-fields');
    const income=inputField('Облагаемые доходы за '+chosenDay+', ₽','number','income');
    income.input.step='0.01';
    const expense=inputField('Принимаемые расходы, ₽','number','expense');
    Object.assign(expense.input,{min:'0',step:'0.01',required:model.setting?.basis==='net'});
    const known=stateFor(w.db,owner).daily?.[chosenDay];
    if (Number.isSafeInteger(known?.incomeCents)) income.input.value=String(known.incomeCents/100);
    if (Number.isSafeInteger(known?.expenseCents)) expense.input.value=String(known.expenseCents/100);
    if (model.setting?.basis!=='net') expense.wrap.hidden=true;
    fields.append(income.wrap,expense.wrap);
    const dailySubmit=Object.assign(button(doc,'Сохранить базу дня'),{type:'submit',disabled:!model.setting});
    const dailyStatus=el(doc,'p','','summary-metric-note');
    dailyStatus.setAttribute('role','status');
    daily.append(el(doc,'p','Введите подтверждённые суммы за день. Ноль вводится явно; пустая дата не считается нулём.',
      'summary-metric-note'),fields,dailySubmit,dailyStatus);
    daily.onsubmit=event=>{
      event.preventDefault();
      if (!model.setting) return;
      const incomeCents=parseSummaryMoney(income.input.value);
      const expenseCents=model.setting.basis==='net' ? parseSummaryMoney(expense.input.value) : null;
      if (incomeCents==null || (model.setting.basis==='net' && (expenseCents==null || expenseCents<0)) ||
          !saveOwner(owner,state=>({...state,daily:{...state.daily,[chosenDay]:{incomeCents,
            ...(expenseCents==null ? {} : {expenseCents})}}}))) {
        dailyStatus.textContent='Проверьте значения и права доступа.';
        return;
      }
      paintCard(); paintDialog('База дня сохранена.',true);
    };
    settings.append(daily);
    formHost.append(settings);
  }

  function paintDialog(message='',keepEditor=false) {
    if (!current) return;
    date.value=chosenDay; date.max=current.today;
    org.replaceChildren();
    for (const name of current.names) org.append(Object.assign(el(doc,'option',name),{value:name}));
    org.value=chosenOrg;
    const model=buildTaxEstimate({...stateFor(w.db,chosenOrg),day:chosenDay,today:current.today});
    report.replaceChildren(); formHost.replaceChildren();
    if (!model || !chosenOrg) return;
    info.textContent=[message,'Справочная оценка с 01.12.2026 по юрлицу целиком, без фильтров площадки и схемы. Ставка не подставляется автоматически. Минимальный налог, льготы, ступенчатые ставки и зачёт ЕНС не рассчитываются; ДДС и налоговые начисления не изменяются.'].filter(Boolean).join(' ');
    const facts=readTaxFacts({day:chosenDay,owner:chosenOrg,resolve:current.resolve,
      accruals:w.db.taxes ?? [],payments:w.recordedTaxCashMovements?.() ?? []});
    const table=el(doc,'table'), body=el(doc,'tbody');
    const row=(label,text)=>{
      const tr=el(doc,'tr'), caption=el(doc,'th',label);
      caption.scope='row';
      tr.append(caption,el(doc,'td',text,'num'));
      body.append(tr);
    };
    const seen=measure=>measure.expected===0 ? '' : ' · '+measure.covered+'/'+measure.expected+' дн.'+
      (measure.clipped ? ' (с 01.12.2026)' : '');
    const amount=(text,measure)=>row(text,rub(measure.value)+seen(measure));
    row('Режим и ставка на выбранный день',model.setting ? model.setting.regime+' · '+percent(model.setting.rateBps) : 'Не заданы');
    amount('Примерный налог сегодня · '+dateLabel(model.today),model.todayEstimate);
    amount('Примерный налог за '+dateLabel(model.day),model.selected);
    row('Облагаемые доходы за выбранный день',rub(model.selected.income));
    if (model.setting?.basis==='net') row('Принимаемые расходы за выбранный день',rub(model.selected.expense));
    row('Расчётная налоговая база за выбранный день',rub(model.selected.base));
    amount('Накоплено с начала месяца',model.month);
    amount('Накоплено с начала квартала',model.quarter);
    amount('Накоплено с начала года',model.year);
    row('Прогноз на конец месяца',rub(model.monthForecast));
    row('Прогноз на конец квартала',rub(model.quarterForecast));
    row('Фактически начислено · по месяц выбранного дня',rub(facts.booked));
    row('Фактически уплачено · по выбранный день',rub(facts.paid));
    row('Остаток к уплате по записям нового периода',rub(facts.remaining));
    table.append(body);
    report.append(table,el(doc,'p','Прогноз линейный: нужен непрерывный ряд минимум из трёх дней, полный период с его начала и неизменная ставка. Факты: начисления по журналу с декабря 2026 г., оплата по ДДС. Остаток не подтверждает задолженность по ЕНС или сальдо за прошлые периоды.',
      'summary-metric-note'));
    editor(chosenOrg,model);
    if (keepEditor && formHost.firstElementChild) formHost.firstElementChild.open=true;
  }
  trigger.onclick=()=>{paintDialog();if (!dialog.open) dialog.showModal();};
  date.onchange=()=>{
    if (!validTaxDate(date.value) || date.value>current.today) { date.value=chosenDay; return; }
    chosenDay=date.value; paintCard(); paintDialog();
  };
  org.onchange=()=>{chosenOrg=org.value; paintDialog();};
  return {paint(scope,today) {
    if (!w.db || !validTaxDate(today)) return;
    const organizations=w.db.orgs || [];
    const resolve=resolveFor(w,w.db.orgs || []);
    const allowed=owner=>w.skosOrganizationArchive?.visible?.(owner,w.db)!==false;
    const selection=scope?.org && scope.org!=='ALL' ? resolve(scope.org) : null;
    const names=[...new Set(organizations.map(row=>resolve(row?.id || row?.name)).filter(name=>name && allowed(name)))];
    current={today,names:selection ? names.filter(name=>name===selection) : names,resolve};
    const nextKey=JSON.stringify([scope?.year,scope?.month,scope?.from,scope?.through,today]);
    const periodChanged=nextKey!==lastKey;
    const organizationChanged=!current.names.includes(chosenOrg);
    if (periodChanged) {lastKey=nextKey; chosenDay=taxSelectedDay(scope,today);}
    if (organizationChanged) chosenOrg=current.names[0] ?? '';
    if (!current.names.length && dialog.open) dialog.close();
    paintCard();
    if (dialog.open && (periodChanged || organizationChanged)) paintDialog();
  }};
}
