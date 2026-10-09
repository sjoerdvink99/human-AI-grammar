// Client for the model endpoints (server/index.ts). One function per [model op] in the design.
import type { ChartContext, ChartSpec, DataSummary, Row, Validation, WidgetCode } from "../../shared/types";

async function post<T>(name: string, body: unknown): Promise<T> {
  const res = await fetch(`/api/model/${name}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json as T;
}

type SpecOut = { spec: ChartSpec; explanation: string };

export const api = {
  expandSummary: (summary: DataSummary, sampleRows: Row[]) => post<DataSummary>("expand-summary", { summary, sampleRows }),
  generateChart: (summary: DataSummary, sampleRows: Row[], chartPrompt: string) =>
    post<SpecOut>("generate-chart", { summary, sampleRows, chartPrompt }),
  repairChart: (summary: DataSummary, chartPrompt: string, spec: ChartSpec, chartError: string) =>
    post<SpecOut>("repair-chart", { summary, chartPrompt, spec, chartError }),
  retryChart: (summary: DataSummary, chartPrompt: string, repairedSpec: ChartSpec, repairValidation: Validation) =>
    post<SpecOut>("retry-chart", { summary, chartPrompt, repairedSpec, repairValidation }),
  modifyChart: (summary: DataSummary, sampleRows: Row[], spec: ChartSpec, context: ChartContext, editPrompt: string) =>
    post<SpecOut>("modify-chart", { summary, sampleRows, spec, context, editPrompt }),
  generateWidget: (args: {
    mode: "edit" | "requested";
    summary: DataSummary;
    sampleRows: Row[];
    spec: ChartSpec;
    context: ChartContext;
    prompt: string;
    validation?: Validation;
  }) => post<WidgetCode>("generate-widget", args),
};
