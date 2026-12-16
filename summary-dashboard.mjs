import {buildSummaryChartData} from './summary-chart-data.mjs?v=20261218-summary-data';
import {buildExecutiveSummary} from './summary-executive-data.mjs?v=20261218-summary-data';
import {buildSummaryStockData} from './summary-stock-data.mjs?v=20261217-summary-layout';
import {renderMonthlyGrid} from './summary-monthly-grid.mjs?v=20261218-summary-data';
import {renderExecutiveWaterfall} from './summary-executive-waterfall.mjs?v=20261218-summary-data';
import {renderExecutiveMarketplaces,renderExecutiveExpenses} from './summary-executive-breakdowns.mjs?v=20261218-summary-data';
import {buildExecutiveOrderFunnel,buildSummaryReconciliation} from './summary-reconciliation-data.mjs?v=20261218-order-filters';
import {renderExecutiveOrderFunnel,renderSummaryReconciliation} from './summary-reconciliation.mjs?v=20261218-order-filters';

window.skosSummaryCharts = {buildSummaryChartData,buildExecutiveSummary,buildSummaryStockData,renderMonthlyGrid,
  renderExecutiveWaterfall,renderExecutiveMarketplaces,renderExecutiveExpenses};
window.skosSummaryReconciliation = {buildExecutiveOrderFunnel,buildSummaryReconciliation,
  renderExecutiveOrderFunnel,renderSummaryReconciliation};
if (['dash','opiu','rep'].includes(window.db?.tab)) window.render();
