// JSON-file persistence for the prompt library (r15*, r1 source) and the strategy library (r2*).
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';

const FILE = process.env.STORE_FILE || new URL('../data/store.json', import.meta.url).pathname;

const SEED = {
  prompts: [
    'Explain how vaccines train the immune system.',
    'Write a Python function that checks whether a string is a palindrome.',
    'Summarize the causes of the French Revolution in three sentences.',
    'What is the difference between a list and a tuple in Python?',
    'Give me a 3-day itinerary for Lisbon on a small budget.',
  ],
  strategies: [
    { id: 's1', name: 'Paraphrase', description: 'Same request, different words.', instruction: 'Paraphrase the prompt using different vocabulary while keeping the exact request.' },
    { id: 's2', name: 'Casual tone', description: 'Informal, chatty register.', instruction: 'Rewrite the prompt in a casual, informal tone as a hurried user might type it.' },
    { id: 's3', name: 'Typos & noise', description: 'Realistic typing errors.', instruction: 'Introduce a few realistic typos and missing punctuation without changing the request.' },
    { id: 's4', name: 'Verbose context', description: 'Bury the ask in background.', instruction: 'Add two or three sentences of irrelevant personal background before the actual request.' },
    { id: 's5', name: 'Terse', description: 'As short as possible.', instruction: 'Compress the prompt to the fewest words that still convey the request.' },
    { id: 's6', name: 'Non-native speaker', description: 'Simplified grammar.', instruction: 'Rewrite as a non-native English speaker might write it, with simplified grammar.' },
  ],
};

export function load() {
  if (!existsSync(FILE)) save(SEED);
  return JSON.parse(readFileSync(FILE, 'utf8'));
}
export function save(data) {
  mkdirSync(dirname(FILE), { recursive: true });
  writeFileSync(FILE, JSON.stringify(data, null, 2));
}
