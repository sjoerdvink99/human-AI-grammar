// Client for the backend model operations.

export interface DocumentationResult {
  documentation: string;
  validated: boolean;
  warning?: string;
}
export interface ComparisonsResult {
  comparisonTexts: string[];
  validated: boolean[];
  warning?: string;
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${url}: ${res.status} ${await res.text()}`);
  return res.json();
}

export const requestDocumentation = (body: {
  chartTitle: string;
  sketchType: string;
  subject: string;
  draftTexts: string[];
}) => post<DocumentationResult>('/api/documentation', body);

export const requestComparisons = (body: { chartTitle: string; comparisonDrafts: string[] }) =>
  post<ComparisonsResult>('/api/comparisons', body);
