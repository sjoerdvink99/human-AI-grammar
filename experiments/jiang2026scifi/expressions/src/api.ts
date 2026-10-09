// Client for the step endpoints in server/index.ts
import type {
  CombinationInspiration,
  CombinationSettings,
  ConsistencyAssessment,
  ConsistencyFrame,
  MatchedTrope,
  StorylineCandidate,
  StorylineSettings,
  TransformationInspiration,
  TransformationSettings,
  Trope,
  TropeAttributesPair,
} from '../shared/types.ts';

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  tropes: async (): Promise<Trope[]> => {
    const res = await fetch('/api/tropes');
    if (!res.ok) throw new Error('Could not load trope database');
    return res.json();
  },
  // Process 2
  combinationMatchSeed: (settings: CombinationSettings) => post<MatchedTrope>('/api/combination/match-seed', { settings }),
  combinationMatchAdditive: (settings: CombinationSettings, seedTrope: MatchedTrope) =>
    post<MatchedTrope>('/api/combination/match-additive', { settings, seedTrope, randomSeed: Math.floor(Math.random() * 1e9) }),
  combinationExtract: (settings: CombinationSettings, seedTrope: MatchedTrope, additiveTrope: MatchedTrope) =>
    post<TropeAttributesPair>('/api/combination/extract', { settings, seedTrope, additiveTrope }),
  combinationGenerate: (settings: CombinationSettings, tropeAttributes: TropeAttributesPair) =>
    post<CombinationInspiration[]>('/api/combination/generate', { settings, tropeAttributes }),
  // Process 3
  transformationMatchSeed: (settings: TransformationSettings) => post<MatchedTrope>('/api/transformation/match-seed', { settings }),
  transformationExtract: (settings: TransformationSettings, seedTrope: MatchedTrope) =>
    post<string[]>('/api/transformation/extract', { settings, seedTrope }),
  transformationExpand: (settings: TransformationSettings, implicitConstraints: string[]) =>
    post<string[]>('/api/transformation/expand', { settings, implicitConstraints }),
  transformationGenerate: (settings: TransformationSettings, constraintChanges: string[]) =>
    post<TransformationInspiration[]>('/api/transformation/generate', { settings, constraintChanges }),
  // Process 4
  storylineGenerate: (settings: StorylineSettings, consistencyFrame: ConsistencyFrame) =>
    post<StorylineCandidate[]>('/api/storyline/generate', { settings, consistencyFrame }),
  storylineEvaluate: (settings: StorylineSettings, consistencyFrame: ConsistencyFrame, storylineCandidates: StorylineCandidate[]) =>
    post<ConsistencyAssessment>('/api/storyline/evaluate', { settings, consistencyFrame, storylineCandidates }),
};
