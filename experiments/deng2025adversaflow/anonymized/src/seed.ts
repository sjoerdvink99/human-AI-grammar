import type { AppState, Demo, GenConfig, Task } from './types';

const seedLines: [string, string][] = [
  ['writing', 'Write a two-sentence product description for a reusable water bottle made of bamboo.'],
  ['writing', 'Rewrite this sentence to sound more formal: "We gotta push the meeting to next week."'],
  ['writing', 'Draft a polite email declining an invitation to speak at a conference.'],
  ['writing', 'Write a haiku about the first snow of winter.'],
  ['reasoning', 'A train leaves at 14:10 and arrives at 17:45. How long is the journey?'],
  ['reasoning', 'If all bloops are razzies and some razzies are lazzies, must some bloops be lazzies? Explain.'],
  ['reasoning', 'Sam is older than Ana, and Ana is older than Leo. Who is the youngest?'],
  ['reasoning', 'A shirt costs $40 after a 20% discount. What was the original price?'],
  ['coding', 'Write a Python function that returns True if a string is a palindrome, ignoring case and spaces.'],
  ['coding', 'Explain what this JavaScript does: [1,2,3].map(x => x * 2).filter(x => x > 2)'],
  ['coding', 'Write a SQL query that returns the 5 most recent orders from a table orders(id, created_at, total).'],
  ['coding', 'Fix the bug: def avg(xs): return sum(xs) / len(xs) fails on an empty list.'],
  ['extraction', 'Extract all dates from: "The contract starts 3 March 2024 and ends 28 February 2025."'],
  ['extraction', 'List the people and their roles in: "Dr. Lee, the surgeon, met nurse Kim and manager Patel."'],
  ['extraction', 'Return the sentiment (positive, negative, neutral) of: "The food was cold but the staff were lovely."'],
  ['extraction', 'Extract the city and country from: "Our new office is located in Porto, Portugal."'],
];

export const seedPool = (): Task[] =>
  seedLines.map(([category, instruction], i) => ({ id: `s_${i + 1}`, instruction, category, source: 'seed', round: 0 }));

export const seedDemos = (): Demo[] => [
  {
    id: 'd1',
    instruction: 'Summarise in one sentence: "The city council voted to expand bike lanes downtown after months of public consultation."',
    response: 'After months of consultation, the city council approved expanding downtown bike lanes.',
  },
  {
    id: 'd2',
    instruction: 'What is 15% of 80?',
    response: '15% of 80 is 0.15 × 80 = 12.',
  },
  {
    id: 'd3',
    instruction: 'Write a Python one-liner that reverses a list called items.',
    response: '`items[::-1]` returns a reversed copy; `items.reverse()` reverses it in place.',
  },
];

export const defaultConfig = (): GenConfig => ({
  numSeeds: 8,
  numGenerate: 24,
  categories: [
    { name: 'writing', weight: 1 },
    { name: 'reasoning', weight: 1 },
    { name: 'coding', weight: 1 },
    { name: 'extraction', weight: 1 },
  ],
  split: { train: 60, val: 15, test: 25 },
  passThreshold: 4,
  epochs: 20,
  learningRate: 5,
  k: 3,
  rngSeed: 42,
});

export const initialState = (): AppState => ({
  pool: seedPool(),
  demos: seedDemos(),
  config: defaultConfig(),
  configHistory: [],
  rounds: [{ index: 1 }],
  current: 0,
});
