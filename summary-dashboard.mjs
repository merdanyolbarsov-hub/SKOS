import {buildSummaryChartData} from './summary-chart-data.mjs?v=20261218-ledger-audit';
import {buildExecutiveSummary} from './summary-executive-data.mjs?v=20261218-ledger-audit';
import {buildSummaryStockData} from './summary-stock-data.mjs?v=20261217-summary-layout';
import {renderAnnualCard,renderMonthlyGrid} from './summary-monthly-grid.mjs?v=20261218-funnel-labels';
import {renderExecutiveWaterfall} from './summary-executive-waterfall.mjs?v=20261218-ledger-audit';
import {renderExecutiveMarketplaces,renderExecutiveExpenses} from './summary-executive-breakdowns.mjs?v=20261218-ledger-audit';
import {buildExecutiveOrderFunnel,buildSummaryReconciliation} from './summary-reconciliation-data.mjs?v=20261218-funnel-labels';
import {renderExecutiveOrderFunnel,renderSummaryReconciliation} from './summary-reconciliation.mjs?v=20261218-order-filters';
import {createSummaryPeriodView} from './summary-period.mjs?v=20261218-summary-period';
import {fullSummaryMonths,summaryFinancials,combineSummaryFinancials,summaryPayout} from './summary-period-data.mjs?v=20261218-summary-period';

window.skosSummaryCharts = {buildSummaryChartData,buildExecutiveSummary,buildSummaryStockData,renderMonthlyGrid,renderAnnualCard,
  renderExecutiveWaterfall,renderExecutiveMarketplaces,renderExecutiveExpenses};
window.skosSummaryReconciliation = {buildExecutiveOrderFunnel,buildSummaryReconciliation,
  renderExecutiveOrderFunnel,renderSummaryReconciliation};
window.skosSummaryPeriod = {view:createSummaryPeriodView(),fullSummaryMonths,summaryFinancials,combineSummaryFinancials,summaryPayout};
if (['dash','opiu','rep','balance'].includes(window.db?.tab)) window.render();
