// Process 1, tool_1: compose conversation_prompts from scenes + snippet_flow + snippet_settings,
// then compose the conversation_design record.
import type { AgentSettings, CompiledSnippet, ConversationDesign, DesignDraft } from '../shared/types.ts';

export class CompileError extends Error {
  constructor(public problems: string[]) {
    super(problems.join('; '));
  }
}

/** Avatar ids placed in a scene that have agent settings. */
export function agentsInScene(draft: DesignDraft, sceneId: string): AgentSettings[] {
  const scene = draft.scenes.find((s) => s.id === sceneId);
  if (!scene) return [];
  const ids = scene.placements.filter((p) => p.kind === 'avatar').map((p) => p.itemId);
  return draft.agentSettings.filter((a) => ids.includes(a.avatarId));
}

export function validateDraft(draft: DesignDraft): string[] {
  const problems: string[] = [];
  if (!draft.name.trim()) problems.push('The design needs a name.');
  if (draft.flow.nodes.length === 0) problems.push('The snippet flow has no snippets.');
  if (draft.flow.nodes.length && !draft.flow.nodes.some((n) => n.id === draft.flow.startNodeId))
    problems.push('Choose a start snippet in the flow.');
  for (const node of draft.flow.nodes) {
    const scene = draft.scenes.find((s) => s.id === node.sceneId);
    const settings = draft.snippetSettings.find((s) => s.nodeId === node.id);
    const label = settings?.title || scene?.name || node.id;
    if (!scene) {
      problems.push(`Snippet "${label}" refers to a missing scene.`);
      continue;
    }
    if (agentsInScene(draft, scene.id).length === 0)
      problems.push(`Scene "${scene.name}" (snippet "${label}") has no avatar with agent settings.`);
    if (!draft.partySettings.find((p) => p.sceneId === scene.id)?.topic.trim())
      problems.push(`Scene "${scene.name}" needs a party topic.`);
    if (!settings || settings.maxTurns < 1) problems.push(`Snippet "${label}" needs a turn budget of at least 1.`);
  }
  return problems;
}

/** tool_1 compose -> conversation_prompts_1 (one per snippet). */
export function composeConversationPrompts(draft: DesignDraft): { nodeId: string; prompt: string }[] {
  return draft.flow.nodes.map((node) => {
    const scene = draft.scenes.find((s) => s.id === node.sceneId)!;
    const party = draft.partySettings.find((p) => p.sceneId === scene.id);
    const snip = draft.snippetSettings.find((s) => s.nodeId === node.id);
    const agents = agentsInScene(draft, scene.id);
    const props = scene.placements.filter((p) => p.kind === 'prop').map((p) => p.itemId.replace(/^prop_/, '').replace(/_/g, ' '));
    const bg = scene.backgroundId ? scene.backgroundId.replace(/^bg_/, '').replace(/_/g, ' ') : 'a neutral space';
    const lines = [
      `SETTING: "${scene.name}" — ${bg}${props.length ? `, with ${props.join(', ')}` : ''}.`,
      `TOPIC: ${party?.topic || '(open)'}`,
      party?.groupGoal ? `GROUP GOAL: ${party.groupGoal}` : '',
      snip?.goal ? `SNIPPET GOAL: ${snip.goal}` : '',
      snip?.endCondition ? `THIS PART ENDS WHEN: ${snip.endCondition}` : '',
      `PARTICIPANTS:`,
      ...agents.map((a) => `- ${a.name} (${a.role || 'participant'}): ${a.persona}${a.speakingStyle ? ` Speaks ${a.speakingStyle}.` : ''}`),
      `- ${draft.humanName || 'Guest'} (human, ${party?.humanRole || 'participant'})`,
      snip?.opening ? `OPENING: ${snip.opening}` : '',
    ];
    return { nodeId: node.id, prompt: lines.filter(Boolean).join('\n') };
  });
}

/** tool_1 compose -> conversation_design_1 */
export function composeConversationDesign(draft: DesignDraft, id: string, prevVersion = 0): ConversationDesign {
  const problems = validateDraft(draft);
  if (problems.length) throw new CompileError(problems);
  const prompts = composeConversationPrompts(draft);
  const snippets: CompiledSnippet[] = draft.flow.nodes.map((node) => {
    const snip = draft.snippetSettings.find((s) => s.nodeId === node.id)!;
    const scene = draft.scenes.find((s) => s.id === node.sceneId)!;
    const party = draft.partySettings.find((p) => p.sceneId === scene.id);
    return {
      nodeId: node.id,
      sceneId: scene.id,
      title: snip.title || scene.name,
      agentIds: agentsInScene(draft, scene.id).map((a) => a.avatarId),
      prompt: prompts.find((p) => p.nodeId === node.id)!.prompt,
      maxTurns: snip.maxTurns,
      turnTaking: party?.turnTaking ?? 'round_robin',
      next: draft.flow.edges.filter((e) => e.from === node.id).map((e) => ({ to: e.to, condition: e.condition.trim() })),
    };
  });
  const usedAgentIds = new Set(snippets.flatMap((s) => s.agentIds));
  return {
    id,
    name: draft.name,
    version: prevVersion + 1,
    updatedAt: new Date().toISOString(),
    humanName: draft.humanName || 'Guest',
    startNodeId: draft.flow.startNodeId!,
    agents: draft.agentSettings.filter((a) => usedAgentIds.has(a.avatarId)),
    snippets,
    draft: { ...draft, id },
  };
}
