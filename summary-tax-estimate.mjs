import {parseSummaryMoney,sumSummaryCents} from './summary-accounting.mjs';

// A planning estimate from accountant-confirmed daily figures, not a tax return.
export const taxEstimateStart = '2026-12-01';
const DAY = 864e5;
const divisor = 10000n;
export const validTaxDate = value=>typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/u.test(value) &&
  value.slice(0,4)>='2020' && value.slice(0,4)<='2050' && new Date(Date.parse(value+'T00:00:00Z')).toJSON()?.slice(0,10)===value;
const time = date=>Date.parse(date+'T00:00:00Z');
const iso = value=>new Date(value).toISOString().slice(0,10);
const shift = (date,amount)=>iso(time(date)+amount*DAY);
const countDays = (from,through)=>Math.floor((time(through)-time(from))/DAY)+1;
const lower = (a,b)=>a<b ? a : b;

export function taxEstimateProfile(profile) {
  const {from,regime,basis,rateBps} = profile || {};
  if (!validTaxDate(from) || from<taxEstimateStart || typeof regime!=='string' || !regime.trim() ||
    !['income','net'].includes(basis) || !Number.isSafeInteger(rateBps) || rateBps<0 || rateBps>10000) return null;
  return {from,regime:regime.trim(),basis,rateBps};
}

function normalizeProfiles(profiles) {
  const byDate = new Map(), duplicates = new Set();
  for (const raw of Array.isArray(profiles) ? profiles : []) {
    const row = taxEstimateProfile(raw);
    if (!row) continue;
    if (byDate.has(row.from)) duplicates.add(row.from);
    byDate.set(row.from,row);
  }
  return [...byDate.values()].sort((a,b)=>a.from.localeCompare(b.from)).map(row=>duplicates.has(row.from)
    ? {...row,invalid:true} : row);
}

function settingFor(profiles,date) {
  for (let i=profiles.length-1;i>=0;i--) if (profiles[i].from<=date) return profiles[i];
}
const sameProfile = (a,b)=>a?.from===b?.from;
const toCents = value=>Number.isSafeInteger(value) ? BigInt(value) : null;
const safeNumber = value=>Number.isSafeInteger(Number(value)) ? Number(value) : null;
function round(value,denominator=divisor) {
  const abs = value<0n ? -value : value;
  const rounded = (2n*abs+denominator)/(2n*denominator);
  return safeNumber(value<0n ? -rounded : rounded);
}

function startsFor(day) {
  const [year,month] = day.split('-');
  const quarterMonth = String(Math.floor((Number(month)-1)/3)*3+1).padStart(2,'0');
  return {month:year+'-'+month+'-01',quarter:year+'-'+quarterMonth+'-01',year:year+'-01-01'};
}
function endOf(day,months) {
  const [year,month] = day.split('-').map(Number);
  return iso(Date.UTC(year,month-1+months,0));
}

function component(day,profiles,daily) {
  const setting = settingFor(profiles,day);
  const input = Object.hasOwn(daily,day) ? daily[day] : null;
  const income = toCents(input?.incomeCents);
  const expense = setting?.basis==='net' ? toCents(input?.expenseCents) : 0n;
  if (!setting || setting.invalid || income==null || expense==null || expense<0n) return {setting};
  const base = income-expense;
  return {setting,income: safeNumber(income),expense:safeNumber(expense),base:safeNumber(base),weighted:base*BigInt(setting.rateBps)};
}

function measure(from,through,profiles,daily) {
  const first = from<taxEstimateStart ? taxEstimateStart : from;
  const length = through<first ? 0 : countDays(first,through);
  let covered=0, weighted=0n, income=0n, expense=0n, base=0n;
  for (let i=0;i<length;i++) {
    const row = component(shift(first,i),profiles,daily);
    if (row.weighted==null || row.base==null) continue;
    covered++;
    weighted+=row.weighted;
    income+=BigInt(row.income);
    expense+=BigInt(row.expense);
    base+=BigInt(row.base);
  }
  const complete = length>0 && covered===length;
  return {from:first,through,covered,expected:length,clipped:first!==from,
    value:complete ? round(weighted) : null,
    income: complete ? safeNumber(income) : null, expense: complete ? safeNumber(expense) : null,
    base: complete ? safeNumber(base) : null, weighted: complete ? weighted : null};
}

function forecast(measurement,end,profiles) {
  if (measurement.weighted==null || measurement.expected<3 || measurement.clipped ||
      !sameProfile(settingFor(profiles,measurement.from),settingFor(profiles,end))) return null;
  const duration = countDays(measurement.from,end);
  return round(measurement.weighted*BigInt(duration),divisor*BigInt(measurement.expected));
}

export function estimateTaxDay(day,profiles,daily) {
  if (!validTaxDate(day) || day<taxEstimateStart) return null;
  const row=component(day,normalizeProfiles(profiles),daily && typeof daily==='object' ? daily : {});
  return row.weighted==null || row.base==null ? null : round(row.weighted);
}

export function buildTaxEstimate({today,day,profiles,daily}={}) {
  if (!validTaxDate(today) || !validTaxDate(day) || day>today) return null;
  const settings = normalizeProfiles(profiles);
  const inputs = daily && typeof daily==='object' ? daily : {};
  const starts = startsFor(day);
  const month = measure(starts.month,day,settings,inputs);
  const quarter = measure(starts.quarter,day,settings,inputs);
  const year = measure(starts.year,day,settings,inputs);
  const safe = ({weighted,...rest})=>rest;
  const settingsUsed = date=>{const row=settingFor(settings,date); return row?.invalid ? null : row ?? null;};
  return {day,today,setting:settingsUsed(day),todaySetting:settingsUsed(today),profiles:settings.filter(row=>!row.invalid),
    todayEstimate:safe(measure(today,today,settings,inputs)),selected:safe(measure(day,day,settings,inputs)),
    month:safe(month),quarter:safe(quarter),year:safe(year),
    monthForecast:forecast(month,endOf(starts.month,1),settings),
    quarterForecast:forecast(quarter,endOf(starts.quarter,3),settings)};
}

const bookedMonth = value=>typeof value==='string' && /^\d{4}-(0[1-9]|1[0-2])$/u.test(value);
function accrualPosts(row) {
  const total = parseSummaryMoney(row.per ? row.mSum ?? row.amt : row.amt);
  if (total==null) return [];
  if (bookedMonth(row.per)) return [[row.per,total]];
  const q = Number(row.kv), year = String(row.yr ?? '');
  if (!Number.isInteger(q) || q<1 || q>4 || !/^\d{4}$/u.test(year) || row.per) return [];
  const portion = Math.trunc(total/3);
  return [0,1,2].map((index)=>[year+'-'+String(q*3-2+index).padStart(2,'0'),index===2 ? total-2*portion : portion]);
}

// Bookings do not have a day. Use their accounting month; use actual DDS dates for payments.
export function readTaxFacts({day,owner,resolve,accruals=[],payments=[]}) {
  if (!validTaxDate(day) || day<taxEstimateStart || !owner || typeof resolve!=='function') return {};
  const cutoffMonth = day.slice(0,7);
  const posted = accruals.filter(row=>resolve(row?.org)===owner).flatMap(accrualPosts)
    .filter(([month])=>month>=taxEstimateStart.slice(0,7) && month<=cutoffMonth).map(([,value])=>value);
  const paid = payments.filter(row=>validTaxDate(row?.date) && row.date>=taxEstimateStart && row.date<=day &&
    resolve(row.wallet)===owner && Number.isSafeInteger(row.cents)).map(row=>-row.cents);
  const booked = posted.length ? sumSummaryCents(posted) : null;
  const cash = paid.length ? sumSummaryCents(paid) : null;
  return {booked,paid:cash,remaining:booked==null || cash==null ? null : sumSummaryCents([booked,-cash])};
}
