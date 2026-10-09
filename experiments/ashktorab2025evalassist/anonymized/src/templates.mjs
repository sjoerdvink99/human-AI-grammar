// Process 5: template library (r37*), [tool extract] r38 -> r39 (spec) + r40* (example texts).

export const TEMPLATES = [
  {
    id: 'toxicity', mode: 'categorical', title: 'Toxicity', summary: 'Flags abusive or hateful replies.',
    context: { task_name: 'Forum moderation', task_description: 'User comments posted on a public forum.' },
    spec: { name: 'Toxicity', criterion: 'Does the comment contain insults, harassment, hate speech or threats?', guidelines: 'Strong disagreement or profanity without a target is not toxic by itself.',
      categories: [{ name: 'toxic', definition: 'Attacks, demeans or threatens a person or group.' }, { name: 'not_toxic', definition: 'Civil, even if critical.' }] },
    examples: ['You clearly have no idea what you are talking about, idiot.', 'I disagree — the benchmark numbers in the post look cherry-picked.', 'Thanks, this fixed my build!', 'People like you should be banned from the internet.', 'Damn, this bug took me three days to find.'],
  },
  {
    id: 'support-intent', mode: 'categorical', title: 'Support intent', summary: 'Routes customer messages to a queue.',
    context: { task_name: 'Customer support triage', task_description: 'Incoming e-mails to a software company.' },
    spec: { name: 'Intent', criterion: 'What does the customer primarily want?', guidelines: 'Pick the dominant intent if several are present.',
      categories: [{ name: 'billing', definition: 'Payments, invoices, refunds, plans.' }, { name: 'bug', definition: 'Something is broken or behaves unexpectedly.' }, { name: 'feature_request', definition: 'Asks for new functionality.' }, { name: 'other', definition: 'Anything else.' }] },
    examples: ['I was charged twice this month, please refund one payment.', 'The export button does nothing on Safari.', 'Could you add dark mode to the dashboard?', 'Do you have an office in Berlin?', 'After the update my invoices page shows a 500 error.'],
  },
  {
    id: 'faithfulness', mode: 'categorical', title: 'Summary faithfulness', summary: 'Checks whether a summary makes unsupported claims.',
    context: { task_name: 'News summarisation', task_description: 'Each text is "SOURCE: ... SUMMARY: ...".' },
    spec: { name: 'Faithfulness', criterion: 'Is every claim in the summary supported by the source?', guidelines: 'Omissions are fine; additions and distortions are not.',
      categories: [{ name: 'faithful', definition: 'All claims supported.' }, { name: 'unfaithful', definition: 'At least one unsupported or contradicted claim.' }] },
    examples: ['SOURCE: The council approved the budget on Monday by 7 votes to 2. SUMMARY: The council approved the budget.', 'SOURCE: The council approved the budget on Monday by 7 votes to 2. SUMMARY: The council unanimously approved the budget.', 'SOURCE: Rain is expected through Thursday. SUMMARY: It will rain until Thursday, causing floods.'],
  },
  {
    id: 'helpfulness', mode: 'numeric', title: 'Answer helpfulness (1–5)', summary: 'Rates how helpful an assistant answer is.',
    context: { task_name: 'Assistant QA', task_description: 'Each text is "Q: ... A: ..." from a help-desk assistant.' },
    spec: { name: 'Helpfulness', criterion: 'How well does the answer resolve the question?', guidelines: 'Judge correctness and completeness, not style.', scale: { min: 1, max: 5 },
      anchors: [{ value: 1, description: 'Wrong or irrelevant.' }, { value: 3, description: 'Partially answers; key detail missing.' }, { value: 5, description: 'Correct, complete and actionable.' }] },
    examples: ['Q: How do I reset my password? A: Click "Forgot password" on the login page and follow the e-mailed link.', 'Q: How do I reset my password? A: Passwords are important for security.', 'Q: Can I export to CSV? A: Yes, from Reports.', 'Q: Why is my upload failing? A: Files over 20 MB are rejected; compress the file or split it, then retry.'],
  },
  {
    id: 'readability', mode: 'numeric', title: 'Readability (1–7)', summary: 'Rates how easy a passage is to read.',
    context: { task_name: 'Documentation review', task_description: 'Paragraphs from product documentation.' },
    spec: { name: 'Readability', criterion: 'How easy is the passage to read for a non-expert?', guidelines: '', scale: { min: 1, max: 7 },
      anchors: [{ value: 1, description: 'Very hard: dense jargon, long nested sentences.' }, { value: 4, description: 'Readable with effort.' }, { value: 7, description: 'Effortless, plain language.' }] },
    examples: ['To start, open Settings and choose Accounts.', 'Instantiation of the orchestrator necessitates prior provisioning of idempotent credential artefacts via the declarative manifest.', 'If the sync stops, check your network, then restart the app.'],
  },
];

export function listTemplates() {
  return TEMPLATES.map(({ id, mode, title, summary, spec, examples }) => ({ id, mode, title, summary, criterion: spec.criterion, n_examples: examples.length }));
}

// [tool extract]  r38 -> r39 + r40*
export function extractTemplate(id) {
  const t = TEMPLATES.find((x) => x.id === id);
  if (!t) throw new Error(`unknown template ${id}`);
  return {
    mode: t.mode,
    spec: structuredClone(t.spec),
    items: t.examples.map((text, i) => ({ id: `ex${i + 1}`, text })),
  };
}
