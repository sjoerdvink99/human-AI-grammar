import type * as T from './apiTypes.ts';

async function post<Req, Res>(path: string, body: Req, signal?: AbortSignal): Promise<Res> {
  const r = await fetch(`/api/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  const data = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
  return data as Res;
}

export const api = {
  generate: (b: T.GenerateReq, s?: AbortSignal) => post<T.GenerateReq, T.GenerateRes>('generate', b, s),
  modify: (b: T.ModifyReq, s?: AbortSignal) => post<T.ModifyReq, T.ModifyRes>('modify', b, s),
  listSteps: (b: T.ListStepsReq, s?: AbortSignal) => post<T.ListStepsReq, T.ListStepsRes>('list-steps', b, s),
  complete: (b: T.CompleteReq, s?: AbortSignal) => post<T.CompleteReq, T.CompleteRes>('complete', b, s),
  recommend: (b: T.RecommendReq, s?: AbortSignal) => post<T.RecommendReq, T.RecommendRes>('recommend', b, s),
  match: (b: T.MatchReq, s?: AbortSignal) => post<T.MatchReq, T.MatchRes>('match', b, s),
};
