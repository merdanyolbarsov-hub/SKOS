import {renderDirectorBoard} from './summary-director.mjs?v=20261223-director-1';
import {createDailyOrdersView} from './summary-daily-orders.mjs?v=dot-three-accounts-1';
import {createTaxEstimateView} from './summary-tax-estimate-view.mjs?v=20261222-tax-planning';
import {buildSummaryChartData} from './summary-chart-data.mjs?v=20261220-operating-profit';
import {buildExecutiveSummary} from './summary-executive-data.mjs?v=20261220-operating-profit';
import {buildSummaryStockData} from './summary-stock-data.mjs?v=20261217-summary-layout';
import {buildSummaryReconciliation} from './summary-reconciliation-data.mjs?v=20261218-funnel-labels';
import {renderSummaryReconciliation} from './summary-reconciliation.mjs?v=20261218-order-filters';
import {createSummaryPeriodView} from './summary-period.mjs?v=20261223-director-1';
import {buildDotSummary,buildDotFallback,dotBusinessDate} from './dot-summary-finance.mjs?v=20261223-director-1';
import {createDotSummarySource} from './dot-summary-source.mjs?v=dot-three-accounts-1';
import {summaryOverlappingMonths,summaryLast90Days,summaryFinancials,summaryOperatingFinance,combineSummaryFinancials,
  summaryPayoutSubtotal,summaryReportedSalesSubtotal} from './summary-period-data.mjs?v=dot-seller-orders-2';
import {summaryDatedFinancials} from './summary-dated-finance.mjs?v=20261222-return-reasons';
import {recordedSummaryOrders,recordedSummaryGrossOrders,combineRecordedSummaryOrders,summaryActualOrders,combineSummaryActualOrders}
  from './summary-recorded-orders.mjs?v=dot-seller-orders-2';
import {allocateSummaryDays,auditSummaryAccounting,parseSummaryMoney,summaryRubles,sumSummaryCents}
  from './summary-accounting.mjs?v=dot-three-accounts-1';

window.skosSummaryCharts = {buildSummaryChartData,buildExecutiveSummary,buildSummaryStockData};
window.skosSummaryReconciliation = {buildSummaryReconciliation,renderSummaryReconciliation};
const summaryView = createSummaryPeriodView();
const taxEstimateView = createTaxEstimateView();
const dailyOrdersView = createDailyOrdersView();
const paintSummaryPeriod = summaryView.paint;
summaryView.paint = data=>{
  paintSummaryPeriod(data);
  renderDirectorBoard(document.getElementById('summary-director'),data.executive,data.finance);
  taxEstimateView.paint(data.scope,dotBusinessDate());
  dailyOrdersView.paint({scope:data.scope,today:data.todayDate || window.today(),
    readDotDay:data.readDotDay,readOrders:window.marketplaceOrderReconciliation});
};
window.skosSummaryPeriod = {view:summaryView,summaryOverlappingMonths,summaryLast90Days,summaryFinancials,summaryOperatingFinance,combineSummaryFinancials,
  summaryPayoutSubtotal,summaryReportedSalesSubtotal,summaryDatedFinancials,
  recordedSummaryOrders,recordedSummaryGrossOrders,combineRecordedSummaryOrders,summaryActualOrders,combineSummaryActualOrders,
  allocateSummaryDays,auditSummaryAccounting,parseSummaryMoney,summaryRubles,sumSummaryCents};
const dotSource = createDotSummarySource({onChange:()=>{
  if (window.db?.tab==='dash') window.render();
}});
window.skosDotSummary = {source:dotSource,build:buildDotSummary,buildFallback:buildDotFallback,today:dotBusinessDate};
document.addEventListener('skos-dot-reports-updated',event=>dotSource.refresh(event.detail?.date));
if (['dash','opiu','rep','balance'].includes(window.db?.tab)) window.render();
