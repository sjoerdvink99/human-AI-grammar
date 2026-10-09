// Deterministic [tool …] steps.

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { CONCEPT_SET, MODES } from './data/concepts.js';
import { buildSequence } from '../public/shared/session.js';

const pageText = (book) => book.pages.map((p) => ({ page: p.page, text: p.text }));

/** Process 1, tool_1 compose: book + visual contexts + framework + instructions + settings → generation_request_1. */
export function composeGenerationRequest({ book, visualContexts, frameworks, promptInstructions, settings }) {
  const framework = frameworks.find((f) => f.id === settings.frameworkId);
  if (!framework) throw new Error(`unknown framework ${settings.frameworkId}`);
  const contexts = visualContexts.filter((v) => v.bookId === book.id);
  return {
    book: { id: book.id, title: book.title },
    pages: pageText(book).map((p) => {
      const v = contexts.find((c) => c.page === p.page);
      return { ...p, illustration: v ? { setting: v.setting, characters: v.characters, objects: v.objects, action: v.action } : null };
    }),
    framework: { id: framework.id, name: framework.name, description: framework.description, componentTypes: framework.componentTypes.map(({ type, label, guidance }) => ({ type, label, guidance })) },
    instructions: promptInstructions,
    settings,
    conceptSet: CONCEPT_SET,
  };
}

/** Process 3, tool_1 compose: book + concepts + learning contents + selected parts → regeneration_request_1. */
export function composeRegenerationRequest({ book, concepts, learningContents, contentParts }) {
  const ids = new Set(contentParts);
  const targets = [];
  for (const lc of learningContents) for (const c of lc.components) if (ids.has(c.id)) targets.push({ id: c.id, page: lc.page, concept: lc.concept, type: c.type, text: c.text });
  if (!targets.length) throw new Error('no content parts selected');
  return { book: { title: book.title, pages: pageText(book) }, concepts: conceptRecords(concepts), learningContents, targets };
}

/** Process 4, tool_1 compose: book + new concepts + learning contents → concept_request_1. */
export function composeConceptRequest({ book, concepts, learningContents }) {
  if (!concepts.length) throw new Error('select at least one concept');
  return { book: { title: book.title, pages: pageText(book) }, concepts: conceptRecords(concepts), learningContents };
}

const conceptRecords = (ids) => ids.map((id) => CONCEPT_SET.find((c) => c.id === id)).filter(Boolean);

/**
 * Process 5, tool_1 assign: mode_1 → delegation_1. Every item of the reading sequence (page readings
 * and learning-content parts) is assigned to 'robot' or 'parent'.
 *   robot    → robot does everything
 *   parent   → parent does everything (robot stays silent)
 *   together → pages alternate robot/parent; parts follow the framework's sharedActor
 */
export function assignDelegation({ mode, book, learningContents, frameworks, overrides = {} }) {
  if (!MODES.includes(mode)) throw new Error(`unknown mode ${mode}`);
  const typeActor = {};
  for (const f of frameworks) for (const t of f.componentTypes) typeActor[t.type] = t.sharedActor;
  const assignments = {};
  for (const item of buildSequence(book, learningContents)) {
    let actor = mode;
    if (mode === 'together') actor = item.kind === 'page' ? (item.page % 2 ? 'robot' : 'parent') : typeActor[item.type] || 'robot';
    assignments[item.id] = actor;
  }
  // apply the parent's manual changes (process 6) to items that exist; keep all of them so an
  // undo that brings an item back also brings its override back
  for (const [id, actor] of Object.entries(overrides)) if (id in assignments) assignments[id] = actor;
  return { mode, assignments, overrides: { ...overrides } };
}

/** Process 6 helper: apply one human modification to delegation_1 → delegation_2. */
export function modifyDelegation(delegation, itemId, actor) {
  if (!(itemId in delegation.assignments)) throw new Error(`unknown item ${itemId}`);
  if (actor !== 'robot' && actor !== 'parent') throw new Error('actor must be robot or parent');
  return { ...delegation, assignments: { ...delegation.assignments, [itemId]: actor }, overrides: { ...delegation.overrides, [itemId]: actor } };
}

/** Process 7, tool_2 translate: text (+ expression) → robot_speech_1 (WAV), via macOS `say`. */
const SPEECH_DIR = join(process.cwd(), 'data', 'speech');
const RATE = { excited: 200, happy: 185, surprised: 190, sad: 150, thinking: 155, curious: 170, encouraging: 170, neutral: 170 };

export async function translateSpeech(text, expression = 'neutral') {
  if (process.platform !== 'darwin') return { url: null, fallback: true };
  mkdirSync(SPEECH_DIR, { recursive: true });
  const rate = RATE[expression] || 170;
  const name = createHash('sha1').update(`${rate}|${process.env.ROBOT_VOICE || ''}|${text}`).digest('hex').slice(0, 16) + '.wav';
  const file = join(SPEECH_DIR, name);
  if (!existsSync(file)) {
    const args = ['-o', file, '--data-format=LEI16@22050', '-r', String(rate)];
    if (process.env.ROBOT_VOICE) args.push('-v', process.env.ROBOT_VOICE);
    args.push(text);
    await new Promise((res, rej) => {
      const p = spawn('say', args);
      p.on('error', rej);
      p.on('close', (code) => (code === 0 ? res() : rej(new Error(`say exited ${code}`))));
    }).catch(() => null);
    if (!existsSync(file)) return { url: null, fallback: true };
  }
  return { url: `/speech/${name}`, fallback: false };
}
