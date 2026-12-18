(() => {
  'use strict';

  const slots = new Set([0,3,6,9,12,15,18,21]);
  const roleAllowsRead = role => role==='owner' || role==='viewer';
  const error = (message,status,code) => Object.assign(new Error(message),{status,code});
  const noAccess = () => error('Нет доступа к отчётам DOT.',403,'dot-report-access');
  const validDate = date => typeof date==='string' && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    date.slice(0,4)!=='0000' && new Date(date+'T00:00:00Z').toJSON()?.slice(0,10)===date;
  const accessState = (role,viewerCanSubmit=false) => ({
    canSubmit:role==='owner' || role==='viewer' && viewerCanSubmit,
    viewerCanSubmit,canManage:role==='owner'
  });

  window.makeSkosDotReportStore = function (sdk,db,{currentRole}) {
    const reports = sdk.collection(db,'skosDotReports');
    const settings = sdk.doc(db,'skosDotSettings','access');
    const viewerEnabled = snapshot => snapshot.exists() && snapshot.data().viewerCanSubmit===true;

    return {
      async list(date) {
        if (!roleAllowsRead(currentRole())) throw noAccess();
        if (date!=null && !validDate(date)) throw error('Укажите правильную дату отчёта.',400,'dot-report-date');
        const latest = date==null;
        const target = latest ? sdk.query(reports,sdk.orderBy('date','desc'),sdk.limit(slots.size)) :
          sdk.query(reports,sdk.where('date','==',date));
        const snapshot = await sdk.getDocsFromServer(target);
        const rows = snapshot.docs.map(entry=>{
          const {date,slot,body,receivedAt} = entry.data();
          return {id:entry.id,date,slot,body,receivedAt:receivedAt?.toDate().toISOString() ?? null};
        }).sort((a,b)=>b.date.localeCompare(a.date) || b.slot-a.slot);
        return latest ? rows.slice(0,1) : rows;
      },

      async submit({date,slot,body} = {}) {
        const role = currentRole();
        if (!roleAllowsRead(role)) throw noAccess();
        if (!validDate(date) || !slots.has(slot)) throw error('Проверьте дату и время отчёта.',400,'dot-report-slot');
        if (typeof body!=='string' || !body.trim() || [...body].length>24000) {
          throw error('Введите текст отчёта длиной до 24 000 символов.',400,'dot-report-body');
        }
        const id = date+'_'+String(slot).padStart(2,'0');
        const ref = sdk.doc(reports,id);
        const report = {date,slot,body};
        const duplicate = await sdk.runTransaction(db,async transaction=>{
          if (currentRole()!==role || (role==='viewer' && !viewerEnabled(await transaction.get(settings)))) {
            throw noAccess();
          }
          const previous = await transaction.get(ref);
          if (previous.exists()) {
            const saved = previous.data();
            if (saved.date===date && saved.slot===slot && saved.body===body) return true;
            throw error('За этот интервал уже сохранён другой отчёт DOT.',409,'dot-report-conflict');
          }
          transaction.set(ref,{...report,receivedAt:sdk.serverTimestamp()});
          return false;
        });
        return {id,...report,duplicate};
      },

      async access() {
        const role = currentRole();
        if (!roleAllowsRead(role)) return accessState(role);
        const snapshot = await sdk.getDocFromServer(settings);
        return currentRole()===role ? accessState(role,viewerEnabled(snapshot)) : accessState(null);
      },

      async allowViewer(viewerCanSubmit) {
        if (currentRole()!=='owner') throw noAccess();
        if (typeof viewerCanSubmit!=='boolean') throw error('Укажите разрешение читателя.',400,'dot-report-permission');
        await sdk.setDoc(settings,{viewerCanSubmit});
        return accessState('owner',viewerCanSubmit);
      }
    };
  };
})();
