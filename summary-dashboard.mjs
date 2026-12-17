import {buildSummaryChartData} from './summary-chart-data.mjs?v=20261218-ledger-audit';
import {buildExecutiveSummary} from './summary-executive-data.mjs?v=20261218-ledger-audit';
import {buildSummaryStockData} from './summary-stock-data.mjs?v=20261217-summary-layout';
import {renderAnnualCard,renderMonthlyGrid} from './summary-monthly-grid.mjs?v=20261218-funnel-labels';
import {renderExecutiveWaterfall} from './summary-executive-waterfall.mjs?v=20261218-ledger-audit';
import {renderExecutiveMarketplaces,renderExecutiveExpenses} from './summary-executive-breakdowns.mjs?v=20261218-ledger-audit';
import {buildExecutiveOrderFunnel,buildSummaryReconciliation} from './summary-reconciliation-data.mjs?v=20261218-funnel-labels';
import {renderExecutiveOrderFunnel,renderSummaryReconciliation} from './summary-reconciliation.mjs?v=20261218-order-filters';

window.skosSummaryCharts = {buildSummaryChartData,buildExecutiveSummary,buildSummaryStockData,renderMonthlyGrid,renderAnnualCard,
  renderExecutiveWaterfall,renderExecutiveMarketplaces,renderExecutiveExpenses};
window.skosSummaryReconciliation = {buildExecutiveOrderFunnel,buildSummaryReconciliation,
  renderExecutiveOrderFunnel,renderSummaryReconciliation};
if (['dash','opiu','rep','balance'].includes(window.db?.tab)) window.render();
