// [tool translate] responses -> exported_responses (spreadsheet)
import * as XLSX from 'xlsx';
import type { ResponseRecord } from '../types';

export function responsesToRows(responses: ResponseRecord[]): Record<string, string | number | boolean | null>[] {
  return responses.flatMap((r) =>
    r.texts.map((t, i) => {
      const row: Record<string, string | number | boolean | null> = { LLM: r.llm, Model: r.model, Prompt: r.prompt, Response: t, Sample: i + 1 };
      for (const [k, v] of Object.entries(r.vars)) row[`var: ${k}`] = v;
      for (const [k, v] of Object.entries(r.meta)) row[`meta: ${k}`] = v;
      for (const [k, v] of Object.entries(r.evals)) row[`eval: ${k}`] = v[i] ?? null;
      if (r.history.length) row['Conversation'] = r.history.map((m) => `${m.role}: ${m.content}`).join('\n');
      return row;
    }),
  );
}

export function exportResponses(responses: ResponseRecord[], name = 'responses') {
  const ws = XLSX.utils.json_to_sheet(responsesToRows(responses));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'responses');
  XLSX.writeFile(wb, `${name.replace(/[^\w-]+/g, '_')}.xlsx`);
}
