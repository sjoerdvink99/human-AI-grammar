// Offline stand-in for callModel, used by tests and when MOCK_MODEL=1.
// Returns schema-valid, deterministic outputs.
import { loadPatterns } from './patterns.js';

export function mockModel(role, prompt, schema) {
  const props = schema.properties || {};
  if (props.attributes) {
    return {
      attributes: { genre: 'lofi', mood: 'calm', tempo_bpm: 80, key: 'D', mode: 'minor', energy: 'low', instruments: ['keys', 'bass', 'drums'], time_signature: '4/4', bars: 16 },
      guidance: ['Loop a four-chord progression', 'Keep drums soft and swung', 'Leave space between phrases'],
    };
  }
  if (props.guidance) return { guidance: ['Revised hint one', 'Revised hint two', 'Revised hint three'] };
  if (props.pattern_id) return { pattern_id: loadPatterns().find((p) => p.id === 'lofi_chill').id, reason: 'mock' };
  if (props.transpose_semitones) {
    return { tempo_bpm: 80, transpose_semitones: 2, mode: 'minor', instruments: {}, velocity_scale: 0.9, density: 'keep', repeat: 4, drop_tracks: [], rationale: 'mock' };
  }
  if (props.msk) {
    const p = loadPatterns().find((x) => x.id === 'lofi_chill');
    return { title: 'Mock piece', msk: p.source.replace('@tempo 78', '@tempo 80') };
  }
  throw new Error(`mockModel: no mock for ${role}`);
}
