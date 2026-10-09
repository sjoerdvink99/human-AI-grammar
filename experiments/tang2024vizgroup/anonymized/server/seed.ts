import type { Example, PromptConfig } from "../shared/types";

// Seed r1: two prompt configurations to compare.
export const SEED_CONFIGS: PromptConfig[] = [
  {
    id: "cfg_terse",
    name: "terse",
    template: "Answer using at most five words. No explanations.\n\n{{input}}",
    model: "haiku",
  },
  {
    id: "cfg_stepwise",
    name: "step-by-step",
    template: "Think step by step, then give a clear final answer in at most 120 words.\n\n{{input}}",
    model: "haiku",
  },
];

// Seed r2: a small mixed test set.
export const SEED_EXAMPLES: Example[] = [
  { id: "ex01", input: "What is 17 * 23?", reference: "391" },
  { id: "ex02", input: "A train leaves at 14:40 and arrives at 17:15. How long is the trip?", reference: "2 hours 35 minutes" },
  { id: "ex03", input: "If all bloops are razzies and all razzies are lazzies, are all bloops lazzies?", reference: "Yes" },
  { id: "ex04", input: "What is the capital of Australia?", reference: "Canberra" },
  { id: "ex05", input: "Who wrote the novel 'Middlemarch'?", reference: "George Eliot" },
  { id: "ex06", input: "In what year did the Berlin Wall fall?", reference: "1989" },
  { id: "ex07", input: "Write a Python one-liner that reverses a string s.", reference: "s[::-1]" },
  { id: "ex08", input: "What does the SQL keyword HAVING do?", reference: "Filters groups after GROUP BY aggregation" },
  { id: "ex09", input: "Explain what a race condition is.", reference: "Outcome depends on timing/interleaving of concurrent operations on shared state" },
  { id: "ex10", input: "Write a haiku about autumn rain.", reference: "Three lines, 5-7-5 syllables, about autumn rain" },
  { id: "ex11", input: "Suggest a catchy name for a bakery that specialises in sourdough.", reference: "Any creative, relevant name" },
  { id: "ex12", input: "Summarise the plot of Romeo and Juliet in two sentences.", reference: "Two young lovers from feuding families secretly marry; misunderstandings lead to both their deaths, reconciling the families." },
];
