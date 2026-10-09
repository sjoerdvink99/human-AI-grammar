import type { ChatMessage, FlowItem, GenerationSettings, ModelName, PromptRequest, ResponseRecord } from '../types';
import { combine, fillTemplate, templateVars } from './templates';

/** tool compose: prompt_flow → prompt_requests* */
export function buildPromptRequests(
  template: string,
  inputs: Record<string, FlowItem[]>,
  settings: GenerationSettings,
  opts: { models?: (item: Record<string, FlowItem>) => ModelName[]; history?: (items: Record<string, FlowItem>) => ChatMessage[] | undefined } = {},
): PromptRequest[] {
  const names = templateVars(template);
  const missing = names.filter((n) => !inputs[n] || inputs[n].length === 0);
  if (missing.length) throw new Error(`No input values for {${missing.join('}, {')}}`);
  if (settings.models.length === 0 && !opts.models) throw new Error('Choose at least one model');
  const requests: PromptRequest[] = [];
  for (const c of combine(names, inputs)) {
    const prompt = fillTemplate(template, c.vars, c.metavars);
    const models = opts.models ? opts.models(c.items) : settings.models;
    const history = opts.history?.(c.items);
    for (const model of models)
      for (let s = 0; s < Math.max(1, settings.n); s++)
        requests.push({
          prompt,
          template,
          model,
          sampleIndex: s,
          vars: c.vars,
          metavars: c.metavars,
          history,
          system: settings.systemPrompt || undefined,
        });
  }
  return requests;
}

let counter = 0;
export const newId = (prefix = 'r') => `${prefix}${Date.now().toString(36)}${(counter++).toString(36)}`;

/** tool compose: prompt_requests* + response_texts* → responses* */
export function toResponseRecord(sourceNode: string, req: PromptRequest, text: string, error?: string): ResponseRecord {
  return {
    id: newId(),
    sourceNode,
    prompt: req.prompt,
    template: req.template,
    model: req.model,
    sampleIndex: req.sampleIndex,
    vars: req.vars,
    metavars: req.metavars,
    history: req.history,
    text,
    error,
    evals: {},
  };
}

/** Responses travelling along an edge into another template (process 11). */
export function responsesAsItems(responses: ResponseRecord[]): FlowItem[] {
  return responses
    .filter((r) => !r.error)
    .map((r) => ({ text: r.text, vars: r.vars, metavars: { ...r.metavars, __model: r.model }, response: r }));
}
