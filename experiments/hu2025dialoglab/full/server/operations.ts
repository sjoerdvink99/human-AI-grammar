// One configuration per [model ...] operation in the design: system prompt + output validation.
import { callModel } from './model';

export type ModelOp = 'agent_message' | 'candidate_messages' | 'impromptu_reply' | 'autonomous_message' | 'analysis_answer';

const SPEAKER_SYSTEM =
  'You voice one participant in a simulated multi-party spoken conversation designed by a conversation designer. Stay in character, keep it natural and spoken, and output only the words the participant says.';

const SYSTEMS: Record<ModelOp, string> = {
  agent_message: SPEAKER_SYSTEM,
  impromptu_reply: SPEAKER_SYSTEM,
  autonomous_message: SPEAKER_SYSTEM,
  candidate_messages:
    'You help a conversation designer steer a simulated conversation by drafting interjections for the human participant. Output strict JSON and nothing else.',
  analysis_answer:
    'You are a conversation analyst. Answer the designer\'s question about recorded multi-party conversations using the transcripts and computed metrics provided. Cite speakers and concrete moments, mention numbers where relevant, and keep the answer under 200 words. Use plain text with short paragraphs or "-" bullets.',
};

/** Clean a spoken utterance: strip "Name:" prefixes, wrapping quotes, stage directions. */
export function cleanUtterance(raw: string, speakerName?: string): string {
  let t = raw.trim();
  t = t.replace(/^```[a-z]*\n?|```$/g, '').trim();
  const lines = t.split('\n').map((l) => l.trim()).filter(Boolean);
  // keep only the first speaker's lines if the model wrote several speakers
  if (lines.length > 1 && lines.slice(1).some((l) => /^[A-Z][\w .'-]{0,30}:\s/.test(l))) t = lines[0];
  else t = lines.join(' ');
  if (speakerName) t = t.replace(new RegExp(`^\\**${speakerName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\**\\s*:\\s*`, 'i'), '');
  t = t.replace(/\*[^*]{1,60}\*/g, '').replace(/\([^)]{0,40}(sighs|laughs|smiles|pauses|nods)[^)]*\)/gi, '');
  t = t.replace(/^["“”']+|["“”']+$/g, '').replace(/\s+/g, ' ').trim();
  if (t.length > 700) t = t.slice(0, 700).replace(/\s+\S*$/, '') + '…';
  return t;
}

export function parseCandidates(raw: string): string[] {
  const match = raw.match(/\{[\s\S]*\}/);
  let list: unknown = null;
  if (match) {
    try {
      list = JSON.parse(match[0]).candidates;
    } catch {
      /* fall through */
    }
  }
  if (!Array.isArray(list)) {
    // fallback: numbered or bulleted lines
    list = raw
      .split('\n')
      .map((l) => l.replace(/^\s*(\d+[.)]|[-*])\s*/, '').trim())
      .filter((l) => l.length > 3 && !/^[{}[\]]/.test(l));
  }
  const out = (list as unknown[])
    .filter((x): x is string => typeof x === 'string')
    .map((s) => cleanUtterance(s))
    .filter((s) => s.length > 0);
  const unique = [...new Set(out)].slice(0, 5);
  if (unique.length === 0) throw new Error('Model returned no usable candidates');
  return unique;
}

export async function runOperation(op: ModelOp, prompt: string, speakerName?: string): Promise<string | string[]> {
  if (!(op in SYSTEMS)) throw new Error(`Unknown operation ${op}`);
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await callModel({ system: SYSTEMS[op], prompt, model: op === 'analysis_answer' ? process.env.CLAUDE_ANALYSIS_MODEL : undefined });
      if (op === 'candidate_messages') return parseCandidates(raw);
      if (op === 'analysis_answer') {
        const a = raw.trim();
        if (!a) throw new Error('Empty answer');
        return a;
      }
      const text = cleanUtterance(raw, speakerName);
      if (!text) throw new Error('Empty utterance');
      return text;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}
