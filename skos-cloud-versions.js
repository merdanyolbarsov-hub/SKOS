(() => {
  'use strict';
  const dateParts = new Intl.DateTimeFormat('en-CA',{
    timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'
  });
  const pointKinds = Object.freeze({daily:'Дневная',weekly:'Недельная',monthly:'Месячная',
    manual:'Ручная',pre_update:'Перед обновлением',pre_restore:'Перед восстановлением'});
  const utcDay = date => date.toISOString().slice(0,10);
  function periods(now = new Date()) {
    const {year,month,day} = Object.fromEntries(dateParts.formatToParts(now).map(part=>[part.type,part.value]));
    const today = year+'-'+month+'-'+day;
    const monday = new Date(today+'T00:00:00Z');
    monday.setUTCDate(monday.getUTCDate()-((monday.getUTCDay()+6)%7));
    return {daily:today,weekly:utcDay(monday),monthly:today.slice(0,7)};
  }
  function checkpointPlan(last, now) {
    return Object.entries(periods(now)).filter(([kind,period])=>last?.[kind]!==period);
  }
  const normalizedKey = key => key.toLowerCase().replace(/[^a-z0-9]/g,'');
  const secretKeys = new Set([
    'authorization','apikey','password','passwd','accesstoken','idtoken','refreshtoken','sessiontoken',
    'token','credentials','privatekey','clientsecret','relaykey','secretkey','serviceaccount','cookies',
    'xapikey','workerkey','marketplacesettings','marketplacecredentials','firebasecredentials',
    'apisecret','authorizationtoken','bearertoken','oauthsecret','encryptedtoken'
  ]);
  function portable(snapshot) {
    return JSON.parse(JSON.stringify(snapshot,(key,value) =>
      ['__proto__','prototype','constructor'].includes(key) || secretKeys.has(normalizedKey(key)) ? undefined : value));
  }
  function validatePortable(payload) {
    const record = value=>value && Object.getPrototypeOf(value)===Object.prototype;
    const required = ['orgs','skus','reports','itemSales','dds'];
    const arrays = ['cashWallets','ddsCats','taxes','expenses'];
    const maps = ['erp','locked','rates','rateText','initBalances','ddsHashes'];
    if (payload?.schema!==1 || !record(payload.data) ||
        !required.every(key=>Array.isArray(payload.data[key])) ||
        payload.folderNames!=null && !record(payload.folderNames)) throw new Error('Выберите резервную копию SKOS.');
    for (const key of [...required,...arrays.filter(key=>Object.hasOwn(payload.data,key))]) {
      if (!Array.isArray(payload.data[key]) || !payload.data[key].every(record)) throw new Error('Неверный раздел: '+key+'.');
    }
    for (const key of maps) if (Object.hasOwn(payload.data,key) && !record(payload.data[key])) {
      throw new Error('Неверный раздел: '+key+'.');
    }
    return portable({schema:1,data:payload.data,folderNames:payload.folderNames || {}});
  }
  function backupInfo(snapshot) {
    const data = snapshot?.data || {};
    const arrays = Object.entries(data).filter(([,values])=>Array.isArray(values));
    const nested = Object.entries(data.erp || {}).filter(([,values])=>Array.isArray(values));
    const groups = arrays.length+nested.length;
    return {bytes:new Blob([JSON.stringify(snapshot)]).size,
      groups, rows:[...arrays,...nested].reduce((sum,[,values])=>sum+values.length,0)};
  }
  const api = Object.freeze({periods,checkpointPlan,pointKinds,portable,validatePortable,backupInfo});
  if (typeof module !== 'undefined') module.exports = api;
  if (typeof window !== 'undefined') window.skosCloudVersions = api;
})();
