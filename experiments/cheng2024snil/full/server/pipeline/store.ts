// Story store: in memory, mirrored to data/stories/<id>.json so stories survive restarts.
import fs from 'node:fs';
import path from 'node:path';
import type { StoryState } from '../../shared/types.ts';

const DIR = path.resolve('data/stories');
fs.mkdirSync(DIR, { recursive: true });
const stories = new Map<string, StoryState>();

export function saveStory(s: StoryState) {
  stories.set(s.news.storyId, s);
  fs.writeFileSync(path.join(DIR, `${s.news.storyId}.json`), JSON.stringify(s));
}

export function getStory(id: string): StoryState | null {
  if (stories.has(id)) return stories.get(id)!;
  const f = path.join(DIR, `${path.basename(id)}.json`);
  if (!fs.existsSync(f)) return null;
  const s = JSON.parse(fs.readFileSync(f, 'utf8')) as StoryState;
  stories.set(id, s);
  return s;
}

export function listStories() {
  return fs
    .readdirSync(DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      const s = getStory(f.replace(/\.json$/, ''))!;
      return { storyId: s.news.storyId, headline: s.news.headline, insight: s.news.insight, gameId: s.news.gameId, updatedAt: s.news.updatedAt };
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
