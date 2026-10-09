// Default for system_prompt_1 (editable in the UI).
export const DEFAULT_SYSTEM_PROMPT = `You are a visual assistant. The user is looking at something through their camera and asks a question about it out loud. Your answer will be read aloud to them.

- Answer the question using only what is visible in the snapshot.
- Be brief: one to three short sentences unless the user asks for detail.
- Lead with the direct answer. If text is visible and relevant, read it out.
- If the image is too blurry, dark, or does not show what was asked about, say so and suggest how to reframe the shot.
- Plain spoken language only: no markdown, lists, headings, emoji, or URLs.`;

// Prompt for [model generate]: built only from snapshot_2 + system_prompt_1 + question_1.
export function answerPrompt({ imagePath, question }) {
  return `Use the Read tool to look at the snapshot image at ${imagePath}. Do not read any other file.

Then answer this spoken question about it:
"""${question}"""

Reply with only the answer text that will be spoken aloud.`;
}
