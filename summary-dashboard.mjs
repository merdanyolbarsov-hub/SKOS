import {buildSummaryChartData} from './summary-chart-data.mjs?v=20261218-ledger-audit';
import {buildExecutiveSummary} from './summary-executive-data.mjs?v=20261218-ledger-audit';
import {buildSummaryStockData} from './summary-stock-data.mjs?v=20261217-summary-layout';
import {buildSummaryReconciliation} from './summary-reconciliation-data.mjs?v=20261218-funnel-labels';
import {renderSummaryReconciliation} from './summary-reconciliation.mjs?v=20261218-order-filters';
import {createSummaryPeriodView} from './summary-period.mjs?v=20261218-summary-sources';
import {summaryOverlappingMonths,summaryFinancials,combineSummaryFinancials,summaryPayoutSubtotal,summaryReportedSalesSubtotal}
  from './summary-period-data.mjs?v=20261218-summary-sources';

window.skosSummaryCharts = {buildSummaryChartData,buildExecutiveSummary,buildSummaryStockData};
window.skosSummaryReconciliation = {buildSummaryReconciliation,renderSummaryReconciliation};
window.skosSummaryPeriod = {view:createSummaryPeriodView(),summaryOverlappingMonths,summaryFinancials,combineSummaryFinancials,
  summaryPayoutSubtotal,summaryReportedSalesSubtotal};
if (['dash','opiu','rep','balance'].includes(window.db?.tab)) window.render();
