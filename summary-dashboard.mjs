import {buildSummaryChartData} from './summary-chart-data.mjs?v=20261217-profit-recalc';
import {buildExecutiveSummary} from './summary-executive-data.mjs?v=20261217-profit-recalc';
import {buildSummaryStockData} from './summary-stock-data.mjs?v=20261217-summary-layout';
import {renderMonthlyGrid} from './summary-monthly-grid.mjs?v=20261217-summary-layout';
import {renderExecutiveWaterfall} from './summary-executive-waterfall.mjs?v=20261217-summary-layout';
import {renderExecutiveMarketplaces,renderExecutiveExpenses} from './summary-executive-breakdowns.mjs?v=20261217-summary-layout';
import {buildExecutiveOrderFunnel,buildSummaryReconciliation} from './summary-reconciliation-data.mjs?v=20261217-summary-layout';
import {renderExecutiveOrderFunnel,renderSummaryReconciliation} from './summary-reconciliation.mjs?v=20261217-summary-layout';

window.skosSummaryCharts = {buildSummaryChartData,buildExecutiveSummary,buildSummaryStockData,renderMonthlyGrid,
  renderExecutiveWaterfall,renderExecutiveMarketplaces,renderExecutiveExpenses};
window.skosSummaryReconciliation = {buildExecutiveOrderFunnel,buildSummaryReconciliation,
  renderExecutiveOrderFunnel,renderSummaryReconciliation};
if (['dash','opiu','rep'].includes(window.db?.tab)) window.render();
