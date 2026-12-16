import {buildSummaryChartData} from './summary-chart-data.mjs?v=20261217-summary';
import {renderSummaryCharts} from './summary-charts.mjs?v=20261217-summary';
import {renderMarketChart} from './summary-market-charts.mjs?v=20261217-summary-market-shares';

window.skosSummaryCharts = {buildSummaryChartData,renderSummaryCharts,options:{renderMarketChart}};
if (window.db?.tab==='dash') window.render();
