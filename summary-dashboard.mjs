import {buildSummaryChartData} from './summary-chart-data.mjs?v=20261217-executive';
import {buildExecutiveSummary} from './summary-executive-data.mjs?v=20261217-executive';
import {renderExecutiveTrends} from './summary-executive-trend.mjs?v=20261217-executive';
import {renderExecutiveBreakdowns} from './summary-executive-breakdowns.mjs?v=20261217-executive';
import {renderSummarySparkline} from './summary-sparks.mjs?v=20261217-executive';
import {buildSummaryReconciliation,reconciliationCents} from './summary-reconciliation-data.mjs?v=20261217-executive';
import {renderSummaryReconciliation} from './summary-reconciliation.mjs?v=20261217-executive';

window.skosSummaryCharts = {buildSummaryChartData,buildExecutiveSummary,renderExecutiveTrends,renderExecutiveBreakdowns,renderSummarySparkline};
window.skosSummaryReconciliation = {buildSummaryReconciliation,reconciliationCents,renderSummaryReconciliation};
if (window.db?.tab==='dash') window.render();
