// object_cards* — revisable object-based memory, persisted as JSON. Earlier versions are kept in `revisions`.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const FILE = process.env.MEMORY_FILE || path.resolve('data/object_cards.json');

function load() {
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return []; }
}
let cards = load();

function save() {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(cards, null, 2));
}

export const getCards = () => cards;
export const getCard = (id) => cards.find((c) => c.id === id) || null;

/** Card view used in prompts: no embedding, thumbnail or revisions. */
export const cardForPrompt = (c) => c && ({
  id: c.id, label: c.label, description: c.description, facts: c.facts,
  user_preferences: c.user_preferences, corrections: c.corrections, history: c.history.slice(-5),
});

/** Create or revise a card; the previous version is pushed onto revisions. */
export function upsertCard(id, update, { embedding, thumbnail }) {
  const now = new Date().toISOString();
  const existing = id && getCard(id);
  if (existing) {
    const { revisions, ...snapshot } = existing;
    const revised = {
      ...existing, label: update.label, description: update.description, facts: update.facts,
      user_preferences: update.user_preferences, corrections: update.corrections,
      history: [...existing.history, { t: now, note: update.history_note }].slice(-20),
      // running mean keeps the embedding stable across views of the same object
      embedding: existing.embedding.map((v, i) => (v * Math.min(existing.version, 4) + embedding[i]) / (Math.min(existing.version, 4) + 1)),
      thumbnail: thumbnail || existing.thumbnail,
      version: existing.version + 1, updated_at: now,
      revisions: [...revisions, { ...snapshot, embedding: undefined, thumbnail: undefined }].slice(-10),
    };
    cards = cards.map((c) => (c.id === id ? revised : c));
    save();
    return revised;
  }
  const card = {
    id: 'obj_' + crypto.randomBytes(4).toString('hex'),
    label: update.label, description: update.description, facts: update.facts,
    user_preferences: update.user_preferences, corrections: update.corrections,
    history: [{ t: now, note: update.history_note }],
    embedding, thumbnail, version: 1, created_at: now, updated_at: now, revisions: [],
  };
  cards = [...cards, card];
  save();
  return card;
}

export function resetCards() { cards = []; save(); }
