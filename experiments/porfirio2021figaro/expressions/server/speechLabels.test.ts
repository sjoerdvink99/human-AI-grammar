import { describe, expect, it } from 'vitest';
import { validateSpeechLabels, buildSpeechLabelPrompt } from './speechLabels';
import { extractJson } from './model';

const items = [
  { utteranceId: 'a', speaker: 'human' as const, text: 'Hello' },
  { utteranceId: 'b', speaker: 'robot' as const, text: 'zzz' },
];

describe('model assign validation', () => {
  it('keeps only labels from the fixed set', () => {
    const raw = extractJson('Sure:\n```json\n[{"id":"a","label":"greeting"},{"id":"b","label":"dance"}]\n```');
    expect(validateSpeechLabels(items, raw)).toEqual([
      { utteranceId: 'a', label: 'greeting' },
      { utteranceId: 'b', label: 'undefined' },
    ]);
  });
  it('prompt lists categories and utterances', () => {
    const p = buildSpeechLabelPrompt(items);
    expect(p).toContain('acknowledgement');
    expect(p).toContain('"id":"b"');
  });
});
