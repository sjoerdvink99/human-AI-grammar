// File-based persistence for recipes (video_recipe, keyframes, recipe_knowledge)
// and cooking sessions (session_memory).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data'));
export const RECIPES_DIR = path.join(DATA_DIR, 'recipes');
export const SESSIONS_DIR = path.join(DATA_DIR, 'sessions');
fs.mkdirSync(RECIPES_DIR, { recursive: true });
fs.mkdirSync(SESSIONS_DIR, { recursive: true });

export const newId = () => crypto.randomBytes(6).toString('hex');
const safeId = (id) => { if (!/^[a-f0-9]{6,32}$/.test(id)) throw Object.assign(new Error('bad id'), { status: 400 }); return id; };

export const recipeDir = (id) => path.join(RECIPES_DIR, safeId(id));
export const keyframeDir = (id) => path.join(recipeDir(id), 'keyframes');
export const spectrogramDir = (id) => path.join(recipeDir(id), 'spectrograms');

export function readJSON(file, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
export function writeJSON(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

/** Working state of process 1 for one recipe. */
export const loadRecipeState = (id) => readJSON(path.join(recipeDir(id), 'state.json'));
export const saveRecipeState = (id, s) => writeJSON(path.join(recipeDir(id), 'state.json'), s);
export const loadRecipeKnowledge = (id) => readJSON(path.join(recipeDir(id), 'recipe_knowledge.json'));
export const saveRecipeKnowledge = (id, k) => writeJSON(path.join(recipeDir(id), 'recipe_knowledge.json'), k);

export function listRecipes() {
  return fs.readdirSync(RECIPES_DIR).map((id) => {
    const st = loadRecipeState(id) || {};
    return { id, title: st.title || id, ready: fs.existsSync(path.join(RECIPES_DIR, id, 'recipe_knowledge.json')), created: st.created };
  }).sort((a, b) => (b.created || '').localeCompare(a.created || ''));
}

export const loadSession = (id) => readJSON(path.join(SESSIONS_DIR, `${safeId(id)}.json`));
export const saveSession = (s) => writeJSON(path.join(SESSIONS_DIR, `${safeId(s.id)}.json`), s);
