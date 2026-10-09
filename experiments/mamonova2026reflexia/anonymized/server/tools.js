// Deterministic tool steps (tool_1 and tool_2 in the design).

const STOPWORDS = new Set(('a an and or the of to in on for with about my i me like likes love loves really ' +
  'very also that this is are be into at from by it its as so but').split(' '));

const READING_LEVELS = ['beginner', 'intermediate', 'advanced'];

/** Validate and normalise r1 (learner profile record). */
export function validateProfile(r1) {
  if (!r1 || typeof r1 !== 'object') throw new Error('r1 must be a profile record');
  const name = String(r1.name || '').trim().slice(0, 40);
  const age = Number.parseInt(r1.age, 10);
  const readingLevel = READING_LEVELS.includes(r1.readingLevel) ? r1.readingLevel : 'intermediate';
  const interests = String(r1.interests || '').trim().slice(0, 400);
  const goal = String(r1.goal || '').trim().slice(0, 200);
  if (!name) throw new Error('Profile needs a name');
  if (!Number.isFinite(age) || age < 4 || age > 99) throw new Error('Profile needs an age between 4 and 99');
  if (!interests) throw new Error('Profile needs at least one interest');
  return { name, age, readingLevel, interests, goal };
}

/** tool_1 extract: r1 (profile record) -> r2 (interest phrases)* */
export function extractInterests(r1) {
  const p = validateProfile(r1);
  const parts = p.interests
    .split(/[,;\n]|\band\b|\//i)
    .map((s) => s.replace(/[^\p{L}\p{N}\s'-]/gu, ' ').replace(/\s+/g, ' ').trim())
    .filter((s) => s.length > 1);
  const seen = new Set();
  const r2 = [];
  for (const s of parts) {
    const key = s.toLowerCase();
    if (!seen.has(key)) { seen.add(key); r2.push(s); }
  }
  return r2.slice(0, 4);
}

/** tool_1 extract: r2 (interest phrases)* -> r3 (search queries)* */
export function extractQueries(r2) {
  if (!Array.isArray(r2)) throw new Error('r2 must be a list');
  return r2
    .map((phrase) => phrase.split(/\s+/).filter((w) => !STOPWORDS.has(w.toLowerCase())).join(' '))
    .filter(Boolean)
    .slice(0, 4);
}

/** tool_2 execute: r3 (queries)* -> r4 (fact records)* — runs Wikipedia search, falls back offline. */
export async function executeSearch(r3, { fetchImpl = globalThis.fetch } = {}) {
  if (!Array.isArray(r3)) throw new Error('r3 must be a list');
  const headers = { 'User-Agent': 'storybook-demo/0.1 (local app)' };
  const results = await Promise.all(r3.map(async (query) => {
    try {
      const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srlimit=1&format=json&origin=*&srsearch=${encodeURIComponent(query)}`;
      const s = await (await fetchImpl(searchUrl, { headers, signal: AbortSignal.timeout(8000) })).json();
      const title = s?.query?.search?.[0]?.title;
      if (!title) return { query, title: query, extract: '', url: '', source: 'none' };
      const sumUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`;
      const d = await (await fetchImpl(sumUrl, { headers, signal: AbortSignal.timeout(8000) })).json();
      return {
        query,
        title: d.title || title,
        extract: String(d.extract || '').slice(0, 900),
        url: d?.content_urls?.desktop?.page || '',
        source: 'wikipedia',
      };
    } catch {
      return { query, title: query, extract: '', url: '', source: 'offline' };
    }
  }));
  return results;
}

/** tool_1 compose: r4 (fact records)* (+ reader context from r1) -> r5 (story specification record) */
export function composeStorySpec(r4, r1) {
  const p = validateProfile(r1);
  const facts = r4
    .filter((r) => r.extract)
    .map((r) => ({ topic: r.title, fact: firstSentences(r.extract, 3), url: r.url }));
  const words = { beginner: 250, intermediate: 400, advanced: 600 }[p.readingLevel];
  return {
    reader: { name: p.name, age: p.age, readingLevel: p.readingLevel, goal: p.goal },
    topics: r4.map((r) => r.title),
    facts,
    targetWords: words,
    paragraphs: { beginner: 4, intermediate: 5, advanced: 6 }[p.readingLevel],
  };
}

function firstSentences(text, n) {
  const parts = text.match(/[^.!?]+[.!?]+/g) || [text];
  return parts.slice(0, n).map((s) => s.trim()).join(' ');
}

// Fixed bank used by tool_1 select (r10 instruction record). The tool fills in slots; it never calls a model.
export const QUESTION_BANK = [
  { kind: 'character', text: 'Who is the main character in "{title}", and what do they want?', starter: 'The main character is ' },
  { kind: 'sequence', text: 'What happens at the beginning, the middle and the end of the story?', starter: 'At the beginning, ' },
  { kind: 'fact', text: 'What is one real fact about {topic} that you learned from the story?', starter: 'I learned that ' },
  { kind: 'picture', text: 'Look at the picture. Which part of the story does it show, and how can you tell?', starter: 'The picture shows ' },
  { kind: 'inference', text: 'Why do you think the main character made the choice they made?', starter: 'I think they chose to ' },
  { kind: 'connection', text: 'What does this story make you think about in your own life?', starter: 'This story reminds me of ' },
];

/**
 * tool_1 select: (r6 story + r8 picture + asked so far) -> r10 (question record) + r11_1 (answer starter)
 * Returns null when every question has been asked (the loop ends and the report is generated).
 */
export function selectQuestion({ r6, askedIds = [], topics = [], maxQuestions = 4 }) {
  if (typeof r6 !== 'string' || !r6.trim()) throw new Error('r6 story is required');
  if (askedIds.length >= Math.min(maxQuestions, QUESTION_BANK.length)) return null;
  // Deterministic order, picture question kept in the set so r8 is used.
  const order = ['character', 'fact', 'picture', 'sequence', 'inference', 'connection'];
  const kind = order.find((k) => !askedIds.includes(k));
  if (!kind) return null;
  const q = QUESTION_BANK.find((b) => b.kind === kind);
  const title = r6.split('\n')[0].replace(/^#+\s*/, '').trim() || 'the story';
  const topic = topics[askedIds.length % Math.max(topics.length, 1)] || 'the topic';
  const r10 = { id: kind, kind, number: askedIds.length + 1, of: Math.min(maxQuestions, QUESTION_BANK.length), text: q.text.replace('{title}', title).replace('{topic}', topic) };
  return { r10, r11: q.starter };
}
