import {accountKey} from './marketplace-operations.mjs';

export const collectionStart = '2026-12-01';
export const collectionSize = 9;
const markets = new Set(['WB','OZON','YM']);

export const collectionIdentity = account => JSON.stringify([
  accountKey(account),String(account.client || ''),String(account.business || '')
]);

export function collectionCandidates(connections,isActive) {
  const groups = new Map();
  for (const account of connections || []) {
    if (!account?.org || account.archived || !markets.has(account.market)) continue;
    const entity = isActive(account.org);
    if (!entity) continue;
    const collectionOrg = typeof entity==='string' ? entity : account.org;
    const key = accountKey({...account,org:collectionOrg});
    const group = groups.get(key) || [];
    group.push({...account,collectionOrg});
    groups.set(key,group);
  }
  // An ambiguous duplicate is never silently selected.
  return new Map([...groups.values()].filter(group=>group.length===1).map(([account])=>[collectionIdentity(account),account]));
}

export function approvedCollection(candidates) {
  if (candidates.size!==collectionSize) return null;
  const rows = [...candidates.values()];
  if (new Set(rows.map(row=>row.collectionOrg)).size!==3 ||
      new Set(rows.map(row=>JSON.stringify([row.collectionOrg,row.market]))).size!==collectionSize ||
      new Set(rows.map(accountKey)).size!==collectionSize) return null;
  const remoteIds = rows.flatMap(row=>{
    const id = row.market==='OZON' ? row.client : row.market==='YM' ? row.store : '';
    return id ? [JSON.stringify([row.market,String(id).trim().replace(/^0+(?=\d)/,'')])] : [];
  });
  return new Set(remoteIds).size===remoteIds.length ? new Set(candidates.keys()) : null;
}

export function startsInCollectionPeriod(month) {
  return typeof month==='string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) && month>=collectionStart.slice(0,7);
}
