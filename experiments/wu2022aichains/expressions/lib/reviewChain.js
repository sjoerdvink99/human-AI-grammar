// review_chain: the graph of model steps used by processes 1–3, editable by the human in process 4.

export const REVIEW_NODE_IDS = ['extract', 'generate', 'compose'];

export function defaultReviewChain() {
  return {
    nodes: [
      {
        id: 'extract',
        op: 'model extract',
        label: 'Identify problems',
        prompt:
          'Read the peer feedback and list each distinct problem it raises about the work. ' +
          'Write every problem as one short, neutral sentence. Do not include praise or suggestions.',
      },
      {
        id: 'generate',
        op: 'model generate',
        label: 'Ideate suggestions',
        prompt:
          'For each problem, write one concrete, actionable suggestion the author could follow to address it.',
      },
      {
        id: 'compose',
        op: 'model compose',
        label: 'Compose friendly review',
        prompt:
          'Write a friendly, constructive paragraph of peer feedback addressed to the author. ' +
          'Open with something encouraging, mention each problem gently, and fold in the suggestions. ' +
          'Keep it under 200 words.',
      },
    ],
    edges: [
      { from: 'extract', to: 'generate' },
      { from: 'generate', to: 'compose' },
    ],
  };
}

/** Validate a review chain coming from the client. Throws on invalid input. */
export function validateReviewChain(chain) {
  if (!chain || !Array.isArray(chain.nodes) || !Array.isArray(chain.edges)) {
    throw new Error('review_chain must have nodes and edges');
  }
  const ids = new Set(chain.nodes.map((n) => n.id));
  for (const id of REVIEW_NODE_IDS) {
    if (!ids.has(id)) throw new Error(`review_chain is missing step "${id}"`);
  }
  for (const n of chain.nodes) {
    if (typeof n.prompt !== 'string' || !n.prompt.trim()) {
      throw new Error(`step "${n.id}" needs a prompt`);
    }
  }
  for (const e of chain.edges) {
    if (!ids.has(e.from) || !ids.has(e.to)) throw new Error('edge refers to unknown step');
  }
  return chain;
}

export function nodePrompt(chain, id) {
  const chainOk = validateReviewChain(chain);
  return chainOk.nodes.find((n) => n.id === id).prompt;
}
