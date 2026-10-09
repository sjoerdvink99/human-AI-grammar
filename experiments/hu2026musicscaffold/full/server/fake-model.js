// @ts-check
// Deterministic stand-in for callModel, used only when SYSTEMX_FAKE_MODEL=1 (tests and offline demos).
const G = (attribute, explanation, question) => ({ attribute, explanation, question });

export function fakeModel(label, prompt) {
  if (label === 'model_1 expand') {
    const calm = /calm|sleep|chill|relax|rain/i.test(prompt);
    return {
      attributes: {
        title: calm ? 'Quiet Rain' : 'Victory Lap', genre: calm ? 'lo-fi' : 'pop', mood: calm ? 'calm' : 'excited',
        tempo: calm ? 76 : 120, key: calm ? 'F' : 'G', mode: 'major', timeSignature: '4/4', rhythm: calm ? 'swing' : 'straight',
        instruments: calm ? ['piano', 'pad', 'drums'] : ['synth', 'bass', 'drums'], energy: calm ? 2 : 4, bars: 8,
      },
      guidance: [G('genre', 'This style fits your description.', 'Would another style tell your story better?'),
        G('tempo', 'The tempo sets how fast the beat moves.', 'Does this speed match the feeling?')],
    };
  }
  if (label === 'model_1 generate guidance') {
    return { guidance: [G('overall', 'You changed the plan; listen for the difference.', 'What changed most for you?'), G('tempo', 'Tempo changes the energy.', 'Is it the right speed now?')] };
  }
  if (label === 'model_1 generate rules') {
    return { transposeTo: 'G', mode: 'major', tempo: 120, swing: 0, voicing: 'triads', melodyDensity: 'normal', melodyOctave: 5, drumIntensity: 'medium', bars: 8, trackInstruments: { melody: 'synth', chords: 'piano', bass: 'bass', drums: true }, rationale: ['Moved the pattern to your key.'] };
  }
  if (label === 'model_3 generate') {
    const mel = [[1, 0, 1], [3, 1, 1], [5, 2, 2], [6, 4, 1], [5, 5, 1], [3, 6, 2], [2, 8, 2], [1, 10, 2]];
    return {
      sections: [
        { name: 'intro', bars: 4, chords: ['I', 'V', 'vi', 'IV'], melody: [], melodyOn: false, energy: 2, bassStyle: 'root', voicing: 'open', drums: 'light' },
        { name: 'verse', bars: 8, chords: ['I', 'V', 'vi', 'IV'], melody: mel, melodyOn: true, energy: 3, bassStyle: 'root-fifth', voicing: 'triads', drums: 'medium' },
        { name: 'chorus', bars: 8, chords: ['IV', 'V', 'I', 'vi'], melody: mel.map(([d, s, l]) => [d + 2, s, l]), melodyOn: true, energy: 4, bassStyle: 'octave', voicing: 'triads', drums: 'heavy' },
        { name: 'outro', bars: 4, chords: ['IV', 'V', 'I', 'I'], melody: [[3, 0, 2], [2, 2, 2], [1, 4, 4]], melodyOn: true, energy: 2, bassStyle: 'root', voicing: 'open', drums: 'light' },
      ],
    };
  }
  throw new Error(`fake model has no answer for ${label}`);
}
