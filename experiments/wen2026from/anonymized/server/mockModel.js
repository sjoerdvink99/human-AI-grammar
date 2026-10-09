// Offline stand-in used only when MOCK_MODEL=1 (tests, demos without the CLI).
export function mockModel({ role, prompt }) {
  switch (role) {
    case 'model_1':
      if (prompt.includes('scene brief as JSON')) return JSON.stringify({ title: 'Fox at Dusk', setting: 'A meadow by a lake', characters: ['a small red fox'], mood: 'calm', time_of_day: 'dusk', palette: ['#ff9966', '#334455', '#88aa66'], story: 'A fox watches the sun set over the lake.' });
      return 'What is the fox doing?';
    case 'model_2': return 'A wide meadow fills the foreground in soft green, a small red fox sits at the left third looking right toward a calm lake in the middle ground, the sun sinks orange behind low purple hills in the background, the sky graduates from orange near the horizon to deep blue at the top.';
    case 'model_3': return JSON.stringify({ tempo_bpm: 80, key: 'C', mode: 'major', time_signature: '4/4', bars: 4, mood: 'calm', dynamics: 'soft', style_notes: 'Gentle stepwise melody.' });
    case 'model_4': return 'flute';
    case 'model_5': return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><rect width="800" height="600" fill="#334455"/><circle cx="400" cy="380" r="80" fill="#ff9966"/><rect y="400" width="800" height="200" fill="#88aa66"/></svg>';
    case 'model_6': return JSON.stringify({ melody: ['C4', 'D4', 'E4', 'G4', 'E4', 'D4', 'C4', 'rest', 'E4', 'F4', 'G4', 'A4', 'G4', 'E4', 'D4', 'C4'].map(note => ({ note, beats: 1 })), bass: ['C3', 'F3', 'G3', 'C3'].map(note => ({ note, beats: 4 })) });
    default: return '';
  }
}
