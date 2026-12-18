import {buildSummaryChartData} from './summary-chart-data.mjs?v=20261220-operating-profit';
import {buildExecutiveSummary} from './summary-executive-data.mjs?v=20261220-operating-profit';
import {buildSummaryStockData} from './summary-stock-data.mjs?v=20261217-summary-layout';
import {buildSummaryReconciliation} from './summary-reconciliation-data.mjs?v=20261218-funnel-labels';
import {renderSummaryReconciliation} from './summary-reconciliation.mjs?v=20261218-order-filters';
import {createSummaryPeriodView} from './summary-period.mjs?v=20261222-return-reasons';
import {summaryOverlappingMonths,summaryLast90Days,summaryFinancials,summaryOperatingFinance,combineSummaryFinancials,
  summaryPayoutSubtotal,summaryReportedSalesSubtotal} from './summary-period-data.mjs?v=20261222-return-reasons';
import {summaryDatedFinancials} from './summary-dated-finance.mjs?v=20261222-return-reasons';
import {recordedSummaryOrders,recordedSummaryGrossOrders,combineRecordedSummaryOrders,summaryActualOrders,combineSummaryActualOrders}
  from './summary-recorded-orders.mjs?v=20261222-return-reasons';
import {allocateSummaryDays,auditSummaryAccounting,parseSummaryMoney,summaryRubles,sumSummaryCents}
  from './summary-accounting.mjs?v=20261220-operating-profit';

window.skosSummaryCharts = {buildSummaryChartData,buildExecutiveSummary,buildSummaryStockData};
window.skosSummaryReconciliation = {buildSummaryReconciliation,renderSummaryReconciliation};
window.skosSummaryPeriod = {view:createSummaryPeriodView(),summaryOverlappingMonths,summaryLast90Days,summaryFinancials,summaryOperatingFinance,combineSummaryFinancials,
  summaryPayoutSubtotal,summaryReportedSalesSubtotal,summaryDatedFinancials,
  recordedSummaryOrders,recordedSummaryGrossOrders,combineRecordedSummaryOrders,summaryActualOrders,combineSummaryActualOrders,
  allocateSummaryDays,auditSummaryAccounting,parseSummaryMoney,summaryRubles,sumSummaryCents};
if (['dash','opiu','rep','balance'].includes(window.db?.tab)) window.render();
