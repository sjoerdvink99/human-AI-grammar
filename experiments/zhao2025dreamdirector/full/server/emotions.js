const bad = (m) => Object.assign(new Error(m), { status: 400 });
// Fixed categorical set for initial_emotions and review_emotions.
export const EMOTIONS = [
  { id: 'afraid', label: 'Afraid', valence: 'negative' },
  { id: 'anxious', label: 'Anxious', valence: 'negative' },
  { id: 'helpless', label: 'Helpless', valence: 'negative' },
  { id: 'trapped', label: 'Trapped', valence: 'negative' },
  { id: 'sad', label: 'Sad', valence: 'negative' },
  { id: 'angry', label: 'Angry', valence: 'negative' },
  { id: 'ashamed', label: 'Ashamed', valence: 'negative' },
  { id: 'guilty', label: 'Guilty', valence: 'negative' },
  { id: 'disgusted', label: 'Disgusted', valence: 'negative' },
  { id: 'lonely', label: 'Lonely', valence: 'negative' },
  { id: 'confused', label: 'Confused', valence: 'negative' },
  { id: 'neutral', label: 'Neutral', valence: 'neutral' },
  { id: 'curious', label: 'Curious', valence: 'positive' },
  { id: 'calm', label: 'Calm', valence: 'positive' },
  { id: 'safe', label: 'Safe', valence: 'positive' },
  { id: 'relieved', label: 'Relieved', valence: 'positive' },
  { id: 'hopeful', label: 'Hopeful', valence: 'positive' },
  { id: 'peaceful', label: 'Peaceful', valence: 'positive' },
  { id: 'happy', label: 'Happy', valence: 'positive' },
  { id: 'proud', label: 'Proud', valence: 'positive' },
  { id: 'empowered', label: 'Empowered', valence: 'positive' },
];

const IDS = new Set(EMOTIONS.map((e) => e.id));

export function validateEmotions(list) {
  if (!Array.isArray(list)) throw bad('Emotions must be a list');
  const unknown = list.filter((e) => !IDS.has(e));
  if (unknown.length) throw bad(`Unknown emotion(s): ${unknown.join(', ')}`);
  return [...new Set(list)];
}

export const emotionLabels = (ids) => ids.map((id) => EMOTIONS.find((e) => e.id === id)?.label || id).join(', ');
