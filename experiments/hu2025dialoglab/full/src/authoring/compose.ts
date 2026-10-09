// tool_1: visual conversation editor's prompt composer.
import { AVAILABLE_CONTENT } from '../library';
import type {
  ContentItem,
  ConversationDesign,
  ConversationPrompt,
  DesignDraft,
  Participant,
  Party,
  Scene,
  SnippetFlow,
} from '../types';

export function allContent(d: Pick<DesignDraft, 'customContent'>): ContentItem[] {
  return [...AVAILABLE_CONTENT, ...d.customContent];
}

export function sceneParticipants(d: Pick<DesignDraft, 'participants'>, scene: Scene): Participant[] {
  const ids = scene.placements.filter((p) => p.type === 'participant').map((p) => p.refId);
  return ids.map((id) => d.participants.find((p) => p.id === id)).filter((p): p is Participant => !!p);
}

export function sceneContent(d: Pick<DesignDraft, 'customContent'>, scene: Scene): ContentItem[] {
  const all = allContent(d);
  return scene.placements
    .filter((p) => p.type === 'content')
    .map((p) => all.find((c) => c.id === p.refId))
    .filter((c): c is ContentItem => !!c);
}

export function sceneParties(d: Pick<DesignDraft, 'parties'>, scene: Scene): Party[] {
  return scene.partyIds.map((id) => d.parties.find((p) => p.id === id)).filter((p): p is Party => !!p);
}

/** Execution order of snippets: walk from the start node following edges (DFS, each node once). */
export function flowOrder(flow: SnippetFlow): string[] {
  if (flow.nodes.length === 0) return [];
  const incoming = new Set(flow.edges.map((e) => e.to));
  const start =
    (flow.startId && flow.nodes.find((n) => n.id === flow.startId)?.id) ||
    flow.nodes.find((n) => !incoming.has(n.id))?.id ||
    flow.nodes[0].id;
  const order: string[] = [];
  const visit = (id: string) => {
    if (order.includes(id)) return;
    order.push(id);
    flow.edges.filter((e) => e.from === id).forEach((e) => visit(e.to));
  };
  visit(start);
  return order;
}

const VERBOSITY: Record<Participant['verbosity'], string> = {
  brief: 'one short sentence',
  normal: 'one to two sentences',
  elaborate: 'two to four sentences',
};

const RULE_TEXT: Record<Party['rule'], string> = {
  round_robin: 'members speak in a fixed rotating order',
  random: 'the next speaker is chosen at random, weighted by assertiveness',
  moderator: 'the moderator speaks between every other member and hands the floor on',
  addressed: 'whoever was addressed by name speaks next; otherwise rotation',
};

export function describeParticipant(p: Participant): string {
  return `${p.name} (${p.kind === 'human' ? 'human participant' : 'AI agent'}): ${p.persona || 'no persona given'}. Speaks in ${VERBOSITY[p.verbosity]}; assertiveness ${Math.round(p.assertiveness * 100)}%.`;
}

/** [tool_1 compose] scenes + snippet_flow + snippet_settings → conversation_prompts */
export function composeConversationPrompts(d: DesignDraft): ConversationPrompt[] {
  return flowOrder(d.flow).map((snippetId, idx, order) => {
    const node = d.flow.nodes.find((n) => n.id === snippetId)!;
    const scene = d.scenes.find((s) => s.id === node.sceneId);
    const s = node.settings;
    const lines: string[] = [];
    lines.push(`Conversation segment ${idx + 1} of ${order.length}.`);
    if (scene) {
      const people = sceneParticipants(d, scene);
      const content = sceneContent(d, scene);
      const parties = sceneParties(d, scene);
      lines.push(`Scene: "${scene.name}".`);
      lines.push(`Participants present:\n${people.map((p) => `- ${describeParticipant(p)}`).join('\n') || '- (none placed)'}`);
      if (content.length) lines.push(`Shared content visible to everyone:\n${content.map((c) => `- ${c.label}: ${c.description}`).join('\n')}`);
      if (parties.length)
        lines.push(
          `Parties:\n${parties
            .map((pt) => `- ${pt.name}: ${pt.memberIds.map((id) => d.participants.find((p) => p.id === id)?.name ?? '?').join(', ')} — ${RULE_TEXT[pt.rule]}`)
            .join('\n')}`,
        );
    } else {
      lines.push('Scene: (missing)');
    }
    lines.push(`Topic: ${s.topic || 'open conversation'}.`);
    if (s.goal) lines.push(`Goal of this segment: ${s.goal}.`);
    lines.push(`Style: ${s.style || 'natural, conversational'}.`);
    lines.push(`Length: about ${s.turns} turns.`);
    return { snippetId, prompt: lines.join('\n') };
  });
}

export interface DesignIssue {
  level: 'error' | 'warning';
  message: string;
}

export function validateDraft(d: DesignDraft): DesignIssue[] {
  const issues: DesignIssue[] = [];
  if (d.scenes.length === 0) issues.push({ level: 'error', message: 'Add at least one scene.' });
  if (d.flow.nodes.length === 0) issues.push({ level: 'error', message: 'Add at least one snippet to the flow.' });
  const order = flowOrder(d.flow);
  const unreachable = d.flow.nodes.filter((n) => !order.includes(n.id));
  if (unreachable.length) issues.push({ level: 'warning', message: `${unreachable.length} snippet(s) are not reachable from the start and will be skipped.` });
  for (const s of d.scenes) {
    const ai = sceneParticipants(d, s).filter((p) => p.kind === 'ai');
    if (ai.length === 0) issues.push({ level: 'warning', message: `Scene "${s.name}" has no AI participants placed.` });
  }
  if (d.participants.filter((p) => p.kind === 'human').length > 1)
    issues.push({ level: 'warning', message: 'More than one human participant: only the first is controlled in preview.' });
  return issues;
}

/** [tool_1 compose] everything → conversation_design */
export function composeConversationDesign(d: DesignDraft, previousVersion = 0): ConversationDesign {
  return {
    ...structuredClone(d),
    version: previousVersion + 1,
    compiledAt: new Date().toISOString(),
    order: flowOrder(d.flow),
    prompts: composeConversationPrompts(d),
  };
}
