import { describe, expect, it } from 'vitest';
import { extractJson, validateGenerate, validateModify } from '../server/validate';
import { decodeWav } from '../server/transcribe';

const long = 'A quiet harbor at dusk with small boats resting on still water under a pale sky.';

describe('extractJson', () => {
  it('reads fenced JSON with surrounding prose', () => {
    expect(extractJson('Here:\n```json\n{"a":1}\n```\nDone')).toEqual({ a: 1 });
  });
  it('throws without an object', () => {
    expect(() => extractJson('nothing')).toThrow();
  });
});

describe('validateGenerate', () => {
  it('accepts a valid output and normalizes questions', () => {
    const out = validateGenerate({
      title: '"Harbor at Dusk"',
      descriptive_description: long,
      creative_description: long,
      questions: ['Who painted it', 'Why boats?', 'Why boats?', 'When?'],
    });
    expect(out.title).toBe('Harbor at Dusk');
    expect(out.questions).toEqual(['Who painted it?', 'Why boats?', 'When?']);
  });
  it('rejects too few questions and missing fields', () => {
    expect(() => validateGenerate({ title: 't', descriptive_description: long, creative_description: long, questions: ['a?'] })).toThrow();
    expect(() => validateGenerate({ title: 't', creative_description: long, questions: ['a?', 'b?', 'c?'] })).toThrow();
  });
});

describe('validateModify', () => {
  it('caps questions at 6', () => {
    const out = validateModify({
      descriptive_description: long,
      creative_description: long,
      questions: Array.from({ length: 9 }, (_, i) => `Q${i}?`),
    });
    expect(out.questions).toHaveLength(6);
  });
});

describe('decodeWav', () => {
  it('decodes a 16-bit mono WAV and reports its duration', () => {
    const n = 16000;
    const buf = Buffer.alloc(44 + n * 2);
    buf.write('RIFF', 0);
    buf.writeUInt32LE(36 + n * 2, 4);
    buf.write('WAVE', 8);
    buf.write('fmt ', 12);
    buf.writeUInt32LE(16, 16);
    buf.writeUInt16LE(1, 20);
    buf.writeUInt16LE(1, 22);
    buf.writeUInt32LE(16000, 24);
    buf.writeUInt32LE(32000, 28);
    buf.writeUInt16LE(2, 32);
    buf.writeUInt16LE(16, 34);
    buf.write('data', 36);
    buf.writeUInt32LE(n * 2, 40);
    const { durationSec } = decodeWav(buf);
    expect(durationSec).toBeCloseTo(1, 2);
  });
});
