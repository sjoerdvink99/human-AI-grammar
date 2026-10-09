// object_cards* — persistent object memory (JSON file).
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

const FILE = path.resolve(process.env.CARDS_FILE || 'data/object_cards.json');
let cache = null;

export async function loadCards() {
  if (cache) return cache;
  try { cache = JSON.parse(await readFile(FILE, 'utf8')); } catch { cache = []; }
  return cache;
}

async function save() {
  await mkdir(path.dirname(FILE), { recursive: true });
  await writeFile(FILE, JSON.stringify(cache, null, 2));
}

export async function clearCards() { cache = []; await save(); }
export async function deleteCard(id) { cache = (await loadCards()).filter((c) => c.id !== id); await save(); }

/**
 * Apply a validated model_2 modify result to the memory.
 * @param {{action:'create'|'update'|'none', card_id?:string|null, card:object, interaction:object}} change
 * @param {number[]} embedding object_embedding from this cycle, attached to new cards
 */
export async function applyCardChange(change, embedding) {
  const cards = await loadCards();
  const now = new Date().toISOString();
  let card = null;
  if (change.action === 'update' && change.card_id) card = cards.find((c) => c.id === change.card_id) || null;
  if (change.action === 'update' && !card) change = { ...change, action: 'create' };

  if (change.action === 'create') {
    card = {
      id: `card_${randomUUID().slice(0, 8)}`,
      label: change.card.label,
      name: change.card.name,
      description: change.card.description,
      attributes: change.card.attributes || [],
      notes: change.card.notes || [],
      user_preferences: change.card.user_preferences || [],
      embedding,
      interactions: [],
      first_seen: now,
      last_seen: now,
    };
    cards.push(card);
  } else if (change.action === 'update') {
    Object.assign(card, {
      name: change.card.name || card.name,
      description: change.card.description || card.description,
      attributes: change.card.attributes?.length ? change.card.attributes : card.attributes,
      notes: dedupe([...(card.notes || []), ...(change.card.notes || [])]).slice(-20),
      user_preferences: dedupe([...(card.user_preferences || []), ...(change.card.user_preferences || [])]).slice(-10),
      last_seen: now,
    });
    // Keep a running mean so the card's embedding tracks repeated sightings.
    if (embedding?.length && card.embedding?.length === embedding.length) {
      const n = (card.interactions?.length || 0) + 1;
      card.embedding = card.embedding.map((v, i) => +((v * n + embedding[i]) / (n + 1)).toFixed(3));
    }
  }
  if (card && change.interaction) {
    card.interactions = [...(card.interactions || []), { at: now, ...change.interaction }].slice(-20);
  }
  await save();
  return { action: change.action, card };
}

const dedupe = (a) => [...new Set(a.filter(Boolean))];
