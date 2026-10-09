// Process 5, tool_2 select: deterministic rule engine that picks an intervention_type
// from autonomy_rules + transcript.
import type { AutonomyRules, InterventionType, Turn } from '../shared/types.ts';

export const DEFAULT_RULES: AutonomyRules = {
  enabled: false,
  silenceSec: 45,
  dominanceShare: 0.6,
  window: 6,
  topicKeywords: [],
  wrapUpAfter: 0,
  cooldownTurns: 4,
};

export interface RuleDecision {
  type: InterventionType;
  reason: string;
  /** For 'balance': the agent that should speak. */
  targetAgentId?: string;
}

export function selectInterventionType(
  rules: AutonomyRules,
  transcript: Turn[],
  ctx: { now: number; lastHumanTs: number; lastAutonomousTurnIndex: number; agentIds: string[]; wrappedUp?: boolean },
): RuleDecision {
  if (!rules.enabled) return { type: 'none', reason: 'rules disabled' };
  const spoken = transcript.filter((t) => t.kind !== 'system');
  if (spoken.length - ctx.lastAutonomousTurnIndex < rules.cooldownTurns && ctx.lastAutonomousTurnIndex >= 0)
    return { type: 'none', reason: 'cooldown' };
  if (spoken.length === 0) return { type: 'none', reason: 'nothing said yet' };

  if (rules.wrapUpAfter > 0 && spoken.length >= rules.wrapUpAfter && !ctx.wrappedUp)
    return { type: 'wrap_up', reason: `${spoken.length} turns reached the wrap-up limit of ${rules.wrapUpAfter}` };

  const silentFor = (ctx.now - ctx.lastHumanTs) / 1000;
  if (rules.silenceSec > 0 && silentFor >= rules.silenceSec && spoken[spoken.length - 1].speakerId !== 'human')
    return { type: 'invite_human', reason: `the human has been silent for ${Math.round(silentFor)} s` };

  const recentAgent = spoken.filter((t) => t.speakerId !== 'human').slice(-rules.window);
  if (recentAgent.length >= rules.window && ctx.agentIds.length > 1) {
    const counts = new Map<string, number>(ctx.agentIds.map((id) => [id, 0]));
    for (const t of recentAgent) if (counts.has(t.speakerId)) counts.set(t.speakerId, counts.get(t.speakerId)! + 1);
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const share = sorted[0][1] / recentAgent.length;
    if (share > rules.dominanceShare)
      return {
        type: 'balance',
        reason: `one agent holds ${Math.round(share * 100)}% of the last ${recentAgent.length} agent turns`,
        targetAgentId: sorted[sorted.length - 1][0],
      };
  }

  const kws = rules.topicKeywords.map((k) => k.trim().toLowerCase()).filter(Boolean);
  const recent = spoken.slice(-rules.window);
  if (kws.length && recent.length >= rules.window && !recent.some((t) => kws.some((k) => t.text.toLowerCase().includes(k))))
    return { type: 'redirect', reason: `no topic keyword in the last ${recent.length} turns` };

  return { type: 'none', reason: 'no rule fired' };
}
