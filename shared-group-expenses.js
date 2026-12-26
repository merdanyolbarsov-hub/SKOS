// Private management-only overhead, by accounting month. Not allocated and not a tax deduction.
(()=>{
 const W=window,D=document;
 const validMonth=m=>/^\d{4}-(0[1-9]|1[0-2])$/.test(m||'');
 const validAmount=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1e12&&Math.abs(v*100-Math.round(v*100))<.001;
 const entries=(db,from,through)=>Object.entries(db?.erp?.groupExpenseTotalsV1||{}).filter(([m,v])=>validMonth(m)&&m>=from&&m<=through&&validAmount(v)).sort(([a],[b])=>a.localeCompare(b));
 const total=(db,from,through)=>{const rs=entries(db,from,through);return rs.length?rs.reduce((sum,[,v])=>sum+Math.round(v*100),0):null;};
 W.SkosGroupExpenses={entries,total,validAmount};
 const monthNow=()=>W.today?.().slice(0,7)||new Date().toISOString().slice(0,7);
 let month='',busy=false;
 const drafts=new Map();
 const fmt=v=>typeof v==='number'&&Number.isFinite(v)?v.toLocaleString('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2}):'—';
 function render(){
  const root=D.getElementById('skos-group-expenses');if(!root||!W.db||busy)return;
  month||=monthNow();const saved=W.db.erp?.groupExpenseTotalsV1?.[month];
  const can=W.directoryCanChange?.(month)&&!W.__skosReadOnly;
  root.innerHTML='<h3>Общие расходы SKOS · все 3 магазина</h3><p>Одна общая сумма за месяц. Уменьшает только общий управленческий результат, не распределяется и не вычитается из расчётной налоговой базы. Не дублируйте эти расходы в журнале юрлиц.</p><div class="form-grid"><div><label for="group-exp-month">Учётный месяц</label><input id="group-exp-month" class="input" type="month"></div><div><label for="group-exp-value">Общая сумма, ₽</label><input id="group-exp-value" class="input" type="number" min="0" max="1000000000000" step="0.01" inputmode="decimal" placeholder="Введите общую сумму"></div><div><button type="button" class="btn btn-primary" id="group-exp-save">Сохранить общие расходы в облако</button></div></div><p>Сохранённая сумма: <strong id="group-exp-total"></strong></p><p role="status" id="group-exp-status"></p>';
  const get=id=>D.getElementById(id),mi=get('group-exp-month'),input=get('group-exp-value'),btn=get('group-exp-save'),status=get('group-exp-status');
  mi.value=month;input.value=drafts.has(month)?drafts.get(month):validAmount(saved)?saved:'';input.readOnly=!can;btn.disabled=!can;get('group-exp-total').textContent=fmt(saved);
  mi.onchange=()=>{if(validMonth(mi.value)){month=mi.value;render();}};
  input.oninput=()=>drafts.set(month,input.value);
  btn.onclick=async()=>{
    if(!can||busy||!W.directoryCanChange?.(month)||!W.isSkosCloudOwner?.())return;
    const value=input.value===''?null:input.valueAsNumber;
    if(value===null||!validAmount(value)||!input.checkValidity()){status.textContent='Введите сумму в рублях. Для отсутствия расходов укажите 0.';return;}
    busy=true;btn.disabled=true;status.textContent='Сохраняем общую сумму в облако…';
    try {
      const erp=W.ensureStore();erp.groupExpenseTotalsV1={...erp.groupExpenseTotalsV1,[month]:value};W.save(true);
      const res=await W.publishSkosCostRegister({month});drafts.delete(month);
      busy=false;render();D.getElementById('group-exp-status').textContent=res.message;
    }catch(e){status.textContent=e.message+' Значение остаётся в черновике.';busy=false;btn.disabled=false;}
  };
 }
 const original=W.renderExpTab;
 if(typeof original==='function')W.renderExpTab=function(...args){const r=original.apply(this,args);render();return r;};
 render();
})();
