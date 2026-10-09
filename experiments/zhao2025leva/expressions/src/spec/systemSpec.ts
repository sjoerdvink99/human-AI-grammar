// system_spec: artifact record — a machine-readable description of this application.
// Component ids are DOM ids, so tour steps can target them.
import type { Dataset, SystemSpec, ViewSpec } from '../types';
import { INSIGHT_TYPES } from '../types';
import { ANALYSIS_FUNCTIONS } from '../tools/analysis';

export const COMPONENTS: SystemSpec['components'] = [
  { id: 'cmp-data', name: 'Dataset picker', description: 'Shows the loaded dataset; load the sample or upload a CSV file.', interactions: ['upload CSV', 'reload sample'] },
  { id: 'cmp-task', name: 'Analysis task', description: 'Free-text statement of what you want to find out. All AI steps use it to judge relevance.', interactions: ['type a task'] },
  { id: 'cmp-mode', name: 'Selection mode', description: 'Decides what happens when you select data in a chart: "Insights" computes and ranks statistical insights automatically; "Questions" proposes questions to explore.', interactions: ['toggle mode'] },
  { id: 'cmp-views', name: 'Coordinated views', description: 'Linked charts of the dataset. Brush a scatterplot or histogram, or click bars (shift-click for several), to select data; selected rows are highlighted in every chart.', interactions: ['brush', 'click bar', 'shift-click bars', 'double-click to clear'] },
  { id: 'cmp-insights', name: 'Insight panel', description: 'Shows the pipeline for the current selection: selection context, chosen analysis functions, computed results and their AI assessment, or the proposed questions and answers.', interactions: ['expand pipeline details', 'pick a proposed question'] },
  { id: 'cmp-ask', name: 'Ask panel', description: 'Ask a free-form question about the data; the answer highlights its sources in the charts.', interactions: ['type question', 'clear highlights'] },
  { id: 'cmp-history', name: 'History', description: 'Provenance log of everything you did and every insight produced.', interactions: ['scroll', 'export JSON'] },
  { id: 'cmp-report', name: 'Report button', description: 'Opens report mode: pick a path through your interaction history and generate a LaTeX report with screenshots.', interactions: ['open report mode'] },
  { id: 'cmp-tour', name: 'Tour button', description: 'Starts a generated guided tour of the interface.', interactions: ['start tour'] },
];

export function buildSystemSpec(data: Dataset, views: ViewSpec[]): SystemSpec {
  return {
    name: 'System X',
    purpose: 'Visual analytics workspace: explore a tabular dataset through coordinated views, get AI-assessed insights about selections, ask questions with answers grounded in the charts, and turn your exploration history into a report.',
    components: COMPONENTS,
    analysisFunctions: ANALYSIS_FUNCTIONS,
    insightTypes: INSIGHT_TYPES,
    views: views.map(({ id, type, x, y }) => ({ id, type, x, y })),
    dataset: { name: data.name, columns: data.columns, rowCount: data.rows.length },
  };
}
