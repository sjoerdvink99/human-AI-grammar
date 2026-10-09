// tool_2 compose (and process 7): one prompt builder per model operation.
// Each prompt is built only from the representations present in the preceding state.
import { recentTranscript, sceneOf } from './engine.js';

export const SYSTEM_STORY =
  'You write short, vivid text for an illustrated interactive story game. Reply with the requested text only: no preamble, no markdown, no stage directions in brackets.';

/** r14: narration prompt, from r12 (package, scene prompt r11) + r13 (transcript). */
export function narrationPrompt(pkg, session) {
  const scene = sceneOf(pkg, session.sceneId);
  return `Story: "${pkg.title}"
${scene.prompt}

Recent transcript:
${recentTranscript(session) || '(none)'}

The player has just arrived in this scene${session.visited.filter((v) => v === scene.id).length > 1 ? ' again' : ''}.
Write 2-4 sentences of second-person narration that describe the scene, mention who and what is here, and hint at the goal${scene.isEnding ? '. This is an ending: bring the story to a satisfying close' : ''}.`;
}

/** r19: dialogue-options prompt, from r12 + r13 + r18 (chosen character). */
export function optionsPrompt(pkg, session, character) {
  const scene = sceneOf(pkg, session.sceneId);
  return `Story: "${pkg.title}"
${scene.prompt}

Recent transcript:
${recentTranscript(session) || '(none)'}

The player wants to talk to ${character.name}. ${character.name}'s persona: ${character.persona || 'unspecified'}.
Propose exactly 3 different short things (max 20 words each) the player could say next, in the player's voice: one friendly, one probing about the goal, one bold.
Return ONLY JSON: {"options": ["...", "...", "..."]}`;
}

export function validateOptions(obj) {
  const opts = Array.isArray(obj?.options) ? obj.options : null;
  if (!opts) throw new Error('missing options array');
  const clean = opts.map((o) => String(o).trim()).filter((o) => o && o.length <= 200);
  if (clean.length < 2) throw new Error('need at least 2 options');
  return clean.slice(0, 3);
}

/** r23: character-reply prompt, from r12 + r13 + r22 (dialogue turn record). */
export function replyPrompt(pkg, session, character, r22) {
  const scene = sceneOf(pkg, session.sceneId);
  return `Story: "${pkg.title}"
${scene.prompt}

You are ${character.name}. Persona: ${character.persona || 'unspecified'}.${character.voice ? ` Speaking style: ${character.voice}.` : ''}
Recent transcript:
${recentTranscript(session) || '(none)'}

Conversation so far with the player:
${r22.history.map((h) => `${h.speaker}: ${h.text}`).join('\n')}

Reply in character to the player's last line in 1-3 sentences. Stay consistent with the persona and the scene. Do not narrate the player's actions.`;
}

/** r27: interaction-narration prompt, from r12 + r13 + r25 (request) + r26 (outcome). */
export function interactionPrompt(pkg, session, r25, sel) {
  const scene = sceneOf(pkg, session.sceneId);
  const what = r25.exitTo ? `head onward: ${sel.reason}` : `${r25.verb} the ${sel.object?.name || 'object'}`;
  const objLine = sel.object ? `Object: ${sel.object.name}. ${sel.object.description}` : '';
  return `Story: "${pkg.title}"
${scene.prompt}
${objLine}

Recent transcript:
${recentTranscript(session) || '(none)'}

The player tries to ${what}.
The game rules have already decided the outcome: ${sel.outcome.toUpperCase()}${sel.reason ? ` (author note: ${sel.reason})` : ''}.
Outcome meanings: success = it works; fail = it does not work; reveal = something hidden is revealed; take = the player picks it up; goto = the player leaves for another place; nothing = nothing notable happens.
Write 1-3 sentences of second-person narration describing exactly this outcome. Do not invent a different outcome.`;
}

/** r34 -> r35: analysis prompt, from r30 (selected passages) + r32 (stats) + r34 (question). */
export function analysisPrompt(passages, stats, question) {
  return `You are helping a game author review play transcripts of their interactive story.

Selected passages:
${passages.map((p, i) => `[${i + 1}] (${p.sessionTitle || p.sessionId} · ${p.speaker} · ${p.kind}) ${p.text}`).join('\n')}

Computed statistics for these passages:
${JSON.stringify(stats, null, 2)}

Author's question: ${question}

Answer in a few short paragraphs or bullet points. Refer to passages by their [number]. Be concrete and suggest changes the author could make.`;
}
