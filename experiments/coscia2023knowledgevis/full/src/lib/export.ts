import type { ClusterAssignment, ExportRequest, ExportRow, PredictionRow, Prompt } from '../../shared/types';

/** [tool_1 compose]: predictions_1 + cluster_assignments_1 -> export_table_1 */
export function composeExportTable(prompts: Prompt[], predictions: PredictionRow[], clusters: ClusterAssignment[]): ExportRow[] {
  const byId = new Map(prompts.map((p) => [p.id, p]));
  const cl = new Map(clusters.map((c) => [c.word, c.clusterLabel]));
  return predictions.map((r) => {
    const p = byId.get(r.promptId)!;
    return {
      prompt: p.text,
      template: p.template,
      subject: p.subject,
      rank: r.rank,
      word: r.word,
      probability: r.probability,
      cluster: cl.get(r.word) ?? '',
    };
  });
}

const csvCell = (v: string | number) => {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function serializeExport(rows: ExportRow[], format: ExportRequest): string {
  if (format === 'json') return JSON.stringify(rows, null, 2);
  const cols: (keyof ExportRow)[] = ['prompt', 'template', 'subject', 'rank', 'word', 'probability', 'cluster'];
  return [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\n');
}

export function download(text: string, filename: string, mime: string) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
