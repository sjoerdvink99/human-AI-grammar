// Example project so the app can be tried without preparing data.
const msgs = [
  'My order #4521 arrived with a cracked screen. I need a replacement before Friday because it is a birthday gift.',
  'Why was I charged twice this month? I only have one subscription.',
  'Your app keeps logging me out every time I switch to another app. Very annoying.',
  'Hi, can I change the delivery address for an order I placed an hour ago?',
  'I love the new update, the dark mode looks great! Any plans for a widget?',
  'I have been waiting three weeks for a refund. This is the fourth time I am writing. Unacceptable.',
  'How do I export my data to CSV? I could not find it in the settings.',
  'The package says delivered but there is nothing at my door.',
  'Is there a student discount for the premium plan?',
  'My elderly father accidentally bought the annual plan. Can we cancel and get the money back?',
  'The API returns a 429 error after only 20 requests per minute, but the docs say 100.',
  'Can you recommend which plan is best for a team of five designers?',
  'I want to delete my account and all my personal data immediately.',
  'The checkout page crashes on Safari when I enter my coupon code.',
  'Thank you so much for the quick help yesterday, Maria was wonderful.',
  'Your product broke after two days. I want a refund and an explanation, not another template reply.',
];
export const SAMPLE = {
  task: 'Write a reply from the customer support team to the customer message. The reply should resolve or move the issue forward and be ready to send.',
  criteria: [
    { id: 'c_empathy', name: 'Empathy', description: 'The reply acknowledges the customer\'s situation and feelings in a sincere, specific way.' },
    { id: 'c_action', name: 'Actionability', description: 'The reply gives concrete next steps or a resolution the customer can act on.' },
    { id: 'c_concise', name: 'Conciseness and clarity', description: 'The reply is short, clear, and free of filler while still being polite.' },
  ],
  templates: [
    { id: 't_basic', name: 'Basic', text: 'Reply to this customer message:\n\n{{input}}' },
    { id: 't_guided', name: 'Guided', text: 'You are a senior support agent. {{task}}\n\nFirst acknowledge the customer\'s feelings in one sentence, then give clear numbered next steps, and keep the reply under 120 words. Do not promise things you cannot verify.\n\nCustomer message:\n{{input}}' },
  ],
  dataset: msgs.map((text, i) => ({ id: `in_${i + 1}`, text })),
};
