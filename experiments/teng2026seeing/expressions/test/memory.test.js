import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import path from 'node:path';
process.env.CARDS_FILE = path.join(tmpdir(), `cards-${Date.now()}.json`);
const { applyCardChange, loadCards, clearCards } = await import('../server/memory.js');

test('create then update an object card', async () => {
  await clearCards();
  const card = { label: 'mug', name: 'Blue mug', description: 'blue ceramic mug', attributes: ['blue'], notes: ['on desk'], user_preferences: [] };
  const a = await applyCardChange({ action: 'create', card, interaction: { summary: 's', outcome: 'followed', helpfulness: 1 } }, [1, 0, 0]);
  assert.equal(a.action, 'create');
  const b = await applyCardChange({ action: 'update', card_id: a.card.id, card: { ...card, notes: ['on desk', 'refilled'] }, interaction: { summary: 't' } }, [0, 1, 0]);
  assert.equal(b.card.id, a.card.id);
  assert.deepEqual(b.card.notes, ['on desk', 'refilled']);
  assert.equal(b.card.interactions.length, 2);
  assert.equal((await loadCards()).length, 1);
  const c = await applyCardChange({ action: 'update', card_id: 'missing', card, interaction: {} }, [0, 0, 1]);
  assert.equal(c.action, 'create');
});
