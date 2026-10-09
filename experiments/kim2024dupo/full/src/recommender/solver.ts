// Client for [tool_3 execute]: the ASP solver runs server-side (clingo-wasm).
export interface SolveResult {
  satisfiable: boolean;
  answerSets: string[][];
  time: number;
  error?: string;
}

export type Solver = (program: string, maxModels?: number) => Promise<SolveResult>;

export const httpSolver: Solver = async (program, maxModels = 0) => {
  const res = await fetch('/api/solve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ program, maxModels }),
  });
  const json = await res.json();
  if (!res.ok || json.error) throw new Error(json.error ?? `solver HTTP ${res.status}`);
  return json as SolveResult;
};
