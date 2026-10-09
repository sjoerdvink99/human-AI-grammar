import type { SlideSettings } from '../../shared/types';
import { analyzeCode } from './features';

// [tool match]: selected code + slide_settings -> template_titles_1*
// Predefined title templates, each triggered by a pattern in the selected code.

interface TitleTemplate {
  test: (f: ReturnType<typeof analyzeCode>, code: string) => boolean;
  fill: (subject: string, f: ReturnType<typeof analyzeCode>, code: string) => string;
}

const hasCall = (f: ReturnType<typeof analyzeCode>, ...names: string[]) =>
  f.calls.some((c) => names.includes(c.replace(/^\./, '')));

const pretty = (s: string) =>
  s
    .replace(/_/g, ' ')
    .replace(/\b(df|data)\b/gi, 'data')
    .trim();

const TEMPLATES: TitleTemplate[] = [
  {
    test: (f) => hasCall(f, 'read_csv', 'read_excel', 'read_json', 'read_parquet', 'read_sql', 'load_dataset', 'load'),
    fill: (s, _f, code) => {
      const file = /["']([^"']+?)\.(csv|xlsx?|json|parquet)["']/.exec(code)?.[1]?.split('/').pop();
      return `Loading the ${pretty(file ?? s)} dataset`;
    },
  },
  {
    test: (f) => hasCall(f, 'train_test_split'),
    fill: () => 'Splitting the data into training and test sets',
  },
  {
    test: (f) => hasCall(f, 'fit', 'fit_transform', 'train', 'compile'),
    fill: (_s, f) => {
      const model = f.calls.find((c) => /^[A-Z]\w*(Regressor|Classifier|Regression|Model|Net|Means|SVC|Forest|Tree)/.test(c));
      return model ? `Training a ${model.replace(/([a-z])([A-Z])/g, '$1 $2')} model` : 'Training the model';
    },
  },
  {
    test: (f) => hasCall(f, 'predict', 'score', 'accuracy_score', 'classification_report', 'confusion_matrix', 'mean_squared_error', 'r2_score', 'evaluate'),
    fill: () => 'Evaluating model performance',
  },
  {
    test: (f) => hasCall(f, 'groupby', 'pivot_table', 'agg', 'aggregate', 'resample'),
    fill: (s) => `Aggregating ${pretty(s)}`,
  },
  {
    test: (f) => hasCall(f, 'dropna', 'fillna', 'drop', 'merge', 'rename', 'astype', 'drop_duplicates', 'replace', 'to_datetime'),
    fill: (s) => `Cleaning and preparing ${pretty(s)}`,
  },
  {
    test: (f) => hasCall(f, 'describe', 'info', 'head', 'value_counts', 'corr', 'nunique', 'shape'),
    fill: (s) => `Exploring ${pretty(s)}`,
  },
  {
    test: (f, code) => hasCall(f, 'plot', 'hist', 'scatter', 'bar', 'barh', 'boxplot', 'heatmap', 'lineplot', 'histplot', 'imshow') || /\b(plt|sns|px)\./.test(code),
    fill: (s) => `Visualizing ${pretty(s)}`,
  },
];

export function matchTemplateTitles(selectedCode: string[], settings: SlideSettings): string[] {
  const code = selectedCode.join('\n');
  const f = analyzeCode(code);
  // subject: the most frequently referenced data identifier (not a module, plot handle or class)
  const ignore = new Set(['pd', 'np', 'plt', 'sns', 'px', 'tf', 'torch', 'sklearn', 'fig', 'ax', 'axes', 'axs', 'i', 'j', 'k', 'x', 'y', '_']);
  const candidates = [...new Set([...f.used, ...f.defined])].filter((u) => !ignore.has(u) && !/^[A-Z]/.test(u) && !f.calls.includes(u));
  const count = (n: string) => (code.match(new RegExp(`\\b${n}\\b`, 'g')) ?? []).length;
  const subject = candidates.sort((a, b) => count(b) - count(a))[0] ?? 'the data';
  const out: string[] = [];
  for (const t of TEMPLATES) if (t.test(f, code)) out.push(t.fill(subject, f, code));
  const topic = settings.topic.trim();
  if (topic) {
    out.unshift(topic.charAt(0).toUpperCase() + topic.slice(1));
    if (out.length < 3) out.push(`Overview: ${topic}`);
  }
  if (!out.length) out.push('Analysis step');
  return [...new Set(out)].slice(0, 4);
}

// [tool extract]: selected_markdown_1* -> markdown_title_1
export function extractMarkdownTitle(selectedMarkdown: string[]): string {
  for (const md of selectedMarkdown) {
    const heading = /^\s*#{1,6}\s+(.+)$/m.exec(md);
    if (heading) return heading[1].replace(/[*_`]/g, '').trim();
  }
  for (const md of selectedMarkdown) {
    const sentence = md.replace(/[*_`#>]/g, '').trim().split(/(?<=[.!?])\s|\n/)[0]?.trim();
    if (sentence && sentence.split(/\s+/).length <= 12) return sentence.replace(/[.:]$/, '');
  }
  return '';
}
