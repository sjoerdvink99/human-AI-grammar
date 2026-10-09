// Shared by processes 3 and 4:
//   [model_1 compose]~ -> (sticky_notes)* + (topic_summary)   — composeBoard()
//   [tool_2 translate] -> (insights_whiteboard)                — layoutBoard()
import type { BoardGroup, Chunk, PlacedNote, StickyNote, Whiteboard } from '../../shared/types.ts';
import { newId, readJson, writeJson } from '../lib/db.ts';
import { callModel } from '../model/provider.ts';

const FILE = 'whiteboards.json';
export const listBoards = () => readJson<Whiteboard[]>(FILE, []);
export const getBoard = (id: string) => listBoards().find((b) => b.id === id);
export function saveBoard(board: Whiteboard) {
  const boards = listBoards();
  writeJson(FILE, boards.some((b) => b.id === board.id) ? boards.map((b) => (b.id === board.id ? board : b)) : [board, ...boards]);
}
export function deleteBoard(id: string) {
  writeJson(FILE, listBoards().filter((b) => b.id !== id));
}

export const COMPOSE_PROMPT = `You turn passages from a team knowledge space into an insights whiteboard of sticky notes.
For each topic you are given supporting passages. Write 2-4 sticky notes per topic. Each sticky note is ONE concise insight (max 25 words): a fact, decision, risk, open question, or pattern — not a heading. Ground each note in the passages and list the passage numbers it is based on in "sources".
Also write "topic_summary": 3-5 sentences that synthesize the whole board across topics.
Use the topic names exactly as given.`;

const SCHEMA = {
  type: 'object',
  properties: {
    topic_summary: { type: 'string' },
    notes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          topic: { type: 'string' },
          text: { type: 'string' },
          sources: { type: 'array', items: { type: 'integer' } },
        },
        required: ['topic', 'text', 'sources'],
      },
    },
  },
  required: ['topic_summary', 'notes'],
};

export async function composeBoard(
  groups: { topic: string; chunks: Chunk[] }[],
  framing: string,
): Promise<{ stickyNotes: StickyNote[]; topicSummary: string }> {
  const numbered: Chunk[] = [];
  const body = groups
    .map((g) => {
      const lines = g.chunks.map((c) => {
        numbered.push(c);
        return `[${numbered.length}] (page: ${c.pageTitle}) ${c.text.slice(0, 1200)}`;
      });
      return `## Topic: ${g.topic}\n${lines.join('\n') || '(no passages matched)'}`;
    })
    .join('\n\n');
  const topics = groups.map((g) => g.topic);
  return callModel(
    { role: 'model_1', system: COMPOSE_PROMPT, prompt: `${framing}\n\n${body}`, schema: SCHEMA },
    (v) => {
      const o = v as { topic_summary?: unknown; notes?: { topic?: unknown; text?: unknown; sources?: unknown }[] };
      if (typeof o.topic_summary !== 'string' || !Array.isArray(o.notes) || !o.notes.length) throw new Error('Invalid board');
      const stickyNotes: StickyNote[] = [];
      for (const n of o.notes) {
        if (typeof n.text !== 'string' || !n.text.trim()) continue;
        // Validation: snap the note's topic onto one of the given topics.
        const t = String(n.topic ?? '');
        const topic = topics.find((x) => x.toLowerCase() === t.toLowerCase()) ?? topics.find((x) => t.toLowerCase().includes(x.toLowerCase()));
        if (!topic) continue;
        const srcs = Array.isArray(n.sources) ? n.sources.map(Number).filter((s) => s >= 1 && s <= numbered.length) : [];
        stickyNotes.push({ id: newId(), topic, text: n.text.trim(), pageIds: [...new Set(srcs.map((s) => numbered[s - 1].pageId))] });
      }
      if (!stickyNotes.length) throw new Error('No valid sticky notes');
      return { stickyNotes, topicSummary: o.topic_summary.trim() };
    },
  );
}

const PALETTE = ['#fff3b0', '#cdeffd', '#ffd6e0', '#d6f5d6', '#e5dcff', '#ffe2c2', '#d9f2ef', '#f0f0c8'];
const NOTE_W = 180;
const NOTE_H = 130;
const GAP = 14;
const PAD = 16;
const HEADER = 40;

/** tool_2 translate: deterministic layout of sticky notes into topic frames on a canvas. */
export function layoutBoard(
  stickyNotes: StickyNote[],
  topicSummary: string,
  topics: string[],
): Pick<Whiteboard, 'groups' | 'notes' | 'width' | 'height' | 'summaryBox' | 'topicSummary'> {
  const COLS_PER_GROUP = 2;
  const GROUPS_PER_ROW = Math.min(3, Math.max(1, topics.length));
  const groupW = PAD * 2 + COLS_PER_GROUP * NOTE_W + (COLS_PER_GROUP - 1) * GAP;
  const summaryBox = { x: 24, y: 24, w: GROUPS_PER_ROW * groupW + (GROUPS_PER_ROW - 1) * 32 };
  const top = 24 + 180;
  const groups: BoardGroup[] = [];
  const notes: PlacedNote[] = [];
  let rowY = top;
  let rowH = 0;
  topics.forEach((topic, gi) => {
    const col = gi % GROUPS_PER_ROW;
    if (col === 0 && gi > 0) {
      rowY += rowH + 32;
      rowH = 0;
    }
    const mine = stickyNotes.filter((n) => n.topic === topic);
    const rows = Math.max(1, Math.ceil(mine.length / COLS_PER_GROUP));
    const h = HEADER + PAD + rows * NOTE_H + (rows - 1) * GAP + PAD;
    const x = 24 + col * (groupW + 32);
    const color = PALETTE[gi % PALETTE.length];
    groups.push({ topic, x, y: rowY, w: groupW, h, color });
    mine.forEach((n, i) => {
      notes.push({
        ...n,
        color,
        x: x + PAD + (i % COLS_PER_GROUP) * (NOTE_W + GAP),
        y: rowY + HEADER + PAD + Math.floor(i / COLS_PER_GROUP) * (NOTE_H + GAP),
      });
    });
    rowH = Math.max(rowH, h);
  });
  return {
    topicSummary,
    summaryBox,
    groups,
    notes,
    width: summaryBox.x + summaryBox.w + 24,
    height: rowY + rowH + 40,
  };
}

export const NOTE_SIZE = { w: NOTE_W, h: NOTE_H };
