// A small hand-built document used by tests and by `npm run seed` (marked as a demo; no model calls).
import type { DocumentRecord } from '../shared/types.js';
import { newDoc } from './store.js';
import { extractHistory } from './tool1_history.js';

const t = (text: string) => ({ type: 'text', text, detail: 0, format: 0, mode: 'normal', style: '', version: 1 });
const ai = (text: string, interactionId: string, outputId: string) => ({ ...t(text), type: 'provenance-text', interactionId, outputId });
const para = (...children: object[]) => ({ type: 'paragraph', children, direction: 'ltr', format: '', indent: 0, version: 1, textFormat: 0, textStyle: '' });
const state = (...paragraphs: object[]) => ({ root: { type: 'root', children: paragraphs, direction: 'ltr', format: '', indent: 0, version: 1 } });

export function buildDemoDoc(): DocumentRecord {
  const doc = newDoc('Demo: Why cities need community gardens');
  const at = new Date().toISOString();
  doc.interactions = [
    {
      id: 'i1', prompt: 'Write an opening sentence about how community gardens change neighbourhoods', contextText: '', anchorBefore: '', createdAt: at,
      outputs: [
        { id: 'o1a', text: 'Community gardens are green spaces where people grow food together.', createdAt: at, status: 'superseded' },
        { id: 'o1b', text: 'Community gardens quietly transform neighbourhoods, turning vacant lots into places where strangers become neighbours.', createdAt: at, status: 'inserted' },
      ],
    },
    {
      id: 'i2', prompt: 'Give me a statistic about food deserts', contextText: '', anchorBefore: 'access to fresh produce.', createdAt: at,
      outputs: [{ id: 'o2', text: 'Roughly 19 million Americans live in food deserts, far from a supermarket.', createdAt: at, status: 'discarded' }],
    },
    {
      id: 'i3', prompt: 'Make the selection more concise', contextText: 'They also give people a reason to spend time outdoors and get some exercise, which is good for health.', anchorBefore: '', createdAt: at,
      outputs: [{ id: 'o3', text: 'They also draw people outdoors, offering gentle exercise that benefits health.', createdAt: at, status: 'inserted' }],
      rationale: { text: 'I kept the AI version but made it about older residents, who I interviewed.', updatedAt: at },
    },
  ];
  doc.editorState = state(
    para(ai('Community gardens quietly transform neighbourhoods, turning vacant lots into places where strangers become neighbours.', 'i1', 'o1b'), t(' In my own street, the garden started with three raised beds.')),
    para(t('Many residents lack access to fresh produce. The garden helps a little.')),
    para(ai('They also draw older residents outdoors, offering gentle daily exercise.', 'i3', 'o3')),
  );
  doc.plainText = 'demo';
  doc.history = extractHistory(doc);
  return doc;
}
