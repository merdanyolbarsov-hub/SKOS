import {buildSummaryChartData} from './summary-chart-data.mjs?v=20261217-exact-finance';
import {buildExecutiveSummary} from './summary-executive-data.mjs?v=20261217-exact-finance';
import {renderExecutiveTrends} from './summary-executive-trend.mjs?v=20261217-exact-finance';
import {renderExecutiveBreakdowns} from './summary-executive-breakdowns.mjs?v=20261217-exact-finance';
import {renderSummarySparkline} from './summary-sparks.mjs?v=20261217-exact-finance';
import {buildSummaryReconciliation} from './summary-reconciliation-data.mjs?v=20261217-exact-finance';
import {renderSummaryReconciliation} from './summary-reconciliation.mjs?v=20261217-exact-finance';

window.skosSummaryCharts = {buildSummaryChartData,buildExecutiveSummary,renderExecutiveTrends,renderExecutiveBreakdowns,renderSummarySparkline};
window.skosSummaryReconciliation = {buildSummaryReconciliation,renderSummaryReconciliation};
if (['dash','opiu','rep'].includes(window.db?.tab)) window.render();
