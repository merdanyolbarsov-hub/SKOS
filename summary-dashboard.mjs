import {buildSummaryChartData} from './summary-chart-data.mjs?v=20261217-exact-finance';
import {buildExecutiveSummary} from './summary-executive-data.mjs?v=20261217-exact-finance';
import {renderMonthlyGrid} from './summary-monthly-grid.mjs?v=20261217-monthly-grid';
import {renderExecutiveWaterfall} from './summary-executive-waterfall.mjs?v=20261217-monthly-grid';
import {renderExecutiveBreakdowns} from './summary-executive-breakdowns.mjs?v=20261217-exact-finance';
import {renderSummarySparkline} from './summary-sparks.mjs?v=20261217-exact-finance';
import {buildSummaryReconciliation} from './summary-reconciliation-data.mjs?v=20261217-exact-finance';
import {renderSummaryReconciliation} from './summary-reconciliation.mjs?v=20261217-exact-finance';

window.skosSummaryCharts = {buildSummaryChartData,buildExecutiveSummary,renderMonthlyGrid,renderExecutiveWaterfall,
  renderExecutiveBreakdowns,renderSummarySparkline};
window.skosSummaryReconciliation = {buildSummaryReconciliation,renderSummaryReconciliation};
if (['dash','opiu','rep'].includes(window.db?.tab)) window.render();
