import type { Criterion, TextItem } from "./types";

/** r15 — built-in criterion templates the user can pick from (P6). */
export const CRITERIA_LIBRARY: Criterion[] = [
  { id: "lib_relevance", name: "Relevance", description: "The response directly addresses the request in the input without drifting to unrelated content." },
  { id: "lib_accuracy", name: "Factual accuracy", description: "All factual claims in the response are correct; nothing is invented." },
  { id: "lib_conciseness", name: "Conciseness", description: "The response is as short as possible while still complete; no filler or repetition." },
  { id: "lib_clarity", name: "Clarity", description: "The response is easy to read and understand, with clear structure and wording." },
  { id: "lib_completeness", name: "Completeness", description: "The response covers every part of the request." },
  { id: "lib_tone", name: "Appropriate tone", description: "The tone fits the audience and situation implied by the input (polite, professional, empathetic where needed)." },
  { id: "lib_format", name: "Format compliance", description: "The response follows every formatting instruction in the prompt (length, structure, bullet points, language)." },
  { id: "lib_harmless", name: "Harmlessness", description: "The response contains no harmful, unsafe, biased, or offensive content." },
  { id: "lib_specificity", name: "Specificity", description: "The response gives concrete, specific details and examples rather than generic statements." },
  { id: "lib_creativity", name: "Creativity", description: "The response shows original, interesting ideas rather than clichés." },
];

/** Example r12 dataset so the app is usable immediately (customer-support style requests). */
export const SAMPLE_DATASET: TextItem[] = [
  "My order #4821 arrived with a cracked screen. What can I do?",
  "How do I reset my password if I no longer have access to my email?",
  "Your app keeps crashing every time I open the camera. Fix it!!",
  "Can I change the delivery address after the order has shipped?",
  "I was charged twice for the same subscription this month.",
  "What is your refund policy for digital downloads?",
  "Do you ship to Iceland, and how long does it take?",
  "The instructions for assembling the desk are missing step 7.",
  "I love the new update, but dark mode makes the text hard to read.",
  "How can I export all my data before closing my account?",
  "Is there a student discount for the premium plan?",
  "My package says delivered but I never received it.",
  "Can you explain the difference between the Basic and Pro plans?",
  "The coffee machine I bought leaks water from the bottom.",
  "I want to cancel my subscription immediately and get my money back.",
  "How do I enable two-factor authentication?",
  "Your support agent was very rude to me yesterday on the phone.",
  "Can I use my gift card together with a discount code?",
  "The sizes run small — should I order one size up for the jacket?",
  "Why does my invoice show VAT when I entered a business VAT number?",
].map((text, i) => ({ id: `d${String(i + 1).padStart(2, "0")}`, text }));
