// Deterministic stand-in provider (MODEL_PROVIDER=mock), used by the tests and for offline UI work.
// It returns outputs in the same shape as the claude-cli provider.
import { COLLAB_CATEGORIES } from './attributes.js';
import { EMBEDDING_DIMENSIONS } from './p2_topics.js';

const has = (t, ...w) => w.some((x) => t.toLowerCase().includes(x));

function category(text) {
  if (has(text, 'game', 'weekend', 'hungry', 'lol', 'haha', 'concert', 'freezing')) return 'off-topic';
  if (has(text, 'thanks', 'got it', 'makes sense', 'nice', 'ah i see') || text.trim() === 'yes') return 'acknowledgement';
  if (has(text, 'lets', 'who takes', 'who wants', 'share', 'should we', 'i will do')) return 'task coordination';
  if (has(text, '?', 'stuck', 'confused')) return 'help request';
  if (has(text, 'error', 'fails', 'undefined', 'off by one', 'skipped')) return 'debugging discussion';
  return 'explanation';
}

export async function mockModel(task, input) {
  switch (task) {
    case 'assignMessageCategories':
      return { labels: input.messages.map((m) => ({ id: m.id, category: category(m.text) })) };
    case 'generateGroupDiscussionSummaries':
      return { summaries: input.groupIds.map((g) => ({ groupId: g, summary: `Group ${g} is discussing the current exercise.` })) };
    case 'embedConversations':
      return {
        vectors: input.convs.map((c) => {
          const text = c.messageIds.map((id) => input.state.chat_messages.find((m) => m.id === id)?.text || '').join(' ');
          return { id: c.id, vector: EMBEDDING_DIMENSIONS.map((d) => (d.split(/\W+/).some((w) => w.length > 3 && has(text, w.slice(0, 5))) ? 1 : 0.05)) };
        }),
      };
    case 'summarizeClusters':
      return { clusters: Object.keys(input.byCluster).map((k) => ({ cluster: Number(k), title: k === '0' ? 'Debugging failing tests' : `Topic ${k} recursion`, summary: 'Students discuss errors and failing tests.' })) };
    case 'identifyIssues':
      return {
        entities: input.histories.map((h) => ({
          entityId: h.entityId,
          issues: (h.current.progress ?? h.current.avg_progress) < 0.5 ? [{ type: 'learning', description: 'Low progress with repeated failing tests', evidence: 'progress below 50%' }] : [],
        })),
      };
    case 'rankIssues':
      return { ranking: input.withIssues.map((e, i) => ({ entityId: e.entityId, seriousness: 9 - i, rationale: 'low progress' })) };
    case 'summarizeCommonIssues':
      return { summary: 'The top cases have low progress and repeatedly fail the same tests.' };
    case 'assignIssueAttributes':
      return { attributes: input.scope === 'group' ? ['avg_progress', 'help_requests'] : ['progress', 'attempts_on_exercise'] };
    default:
      throw new Error(`mock: unknown task ${task}`);
  }
}

export { COLLAB_CATEGORIES };
