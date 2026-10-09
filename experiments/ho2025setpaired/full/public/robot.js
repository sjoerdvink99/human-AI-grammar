// tool_2 (text-to-speech: browser speechSynthesis) and tool_3 (simulated social robot).
const FACES = {
  // eyes: [left path, right path] as SVG, mouth path, cheek/brow extras
  happy: { eyes: 'M60 78 q15 -16 30 0 M130 78 q15 -16 30 0', mouth: 'M75 120 q35 30 70 0', brow: '' },
  curious: { eyes: 'circle', mouth: 'M90 125 q20 -6 40 4', brow: 'M55 55 l35 -8 M130 50 l35 5' },
  thinking: { eyes: 'M60 75 h30 M130 75 h30', mouth: 'M85 125 h45', brow: 'M55 58 l35 6 M130 50 l35 -4' },
  excited: { eyes: 'big', mouth: 'M70 112 q40 50 80 0 z', brow: 'M55 48 q18 -10 35 0 M130 48 q18 -10 35 0' },
  encouraging: { eyes: 'M60 80 q15 -14 30 0 M130 80 q15 -14 30 0', mouth: 'M78 118 q32 24 64 0', brow: 'M58 55 q15 -6 30 0 M132 55 q15 -6 30 0' },
  surprised: { eyes: 'big', mouth: 'O', brow: 'M55 45 q18 -12 35 0 M130 45 q18 -12 35 0' },
  calm: { eyes: 'M60 78 q15 8 30 0 M130 78 q15 8 30 0', mouth: 'M85 120 q25 12 50 0', brow: '' },
};

export function robotFaceSvg(expression = 'calm', speaking = false) {
  const f = FACES[expression] || FACES.calm;
  let eyes;
  if (f.eyes === 'circle') eyes = '<circle cx="75" cy="78" r="11" class="eye"/><circle cx="145" cy="78" r="11" class="eye"/>';
  else if (f.eyes === 'big') eyes = '<circle cx="75" cy="76" r="15" class="eye"/><circle cx="145" cy="76" r="15" class="eye"/><circle cx="79" cy="72" r="5" fill="#fff"/><circle cx="149" cy="72" r="5" fill="#fff"/>';
  else eyes = `<path d="${f.eyes}" class="eye-line"/>`;
  const mouth = f.mouth === 'O' ? '<ellipse cx="110" cy="128" rx="14" ry="18" class="mouth-fill"/>' :
    f.mouth.endsWith('z') ? `<path d="${f.mouth}" class="mouth-fill"/>` : `<path d="${f.mouth}" class="mouth-line"/>`;
  return `<svg viewBox="0 0 220 180" class="robot-face ${speaking ? 'speaking' : ''}" aria-label="robot looking ${expression}">
    <rect x="10" y="10" width="200" height="160" rx="40" class="screen"/>
    ${f.brow ? `<path d="${f.brow}" class="brow"/>` : ''}
    ${eyes}
    <g class="mouth">${mouth}</g>
    <circle cx="45" cy="115" r="10" class="cheek"/><circle cx="175" cy="115" r="10" class="cheek"/>
  </svg>`;
}

let voice = null;
function pickVoice() {
  if (!('speechSynthesis' in window)) return null;
  const vs = speechSynthesis.getVoices();
  return vs.find((v) => /en[-_]US/i.test(v.lang) && /samantha|google|aria|jenny/i.test(v.name)) || vs.find((v) => /^en/i.test(v.lang)) || null;
}
if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = () => { voice = pickVoice(); };

/** tool_2 translate: text → robot_speech_1. Resolves when speech ends (or after an estimate if TTS is unavailable). */
export function speak(text, { rate = 0.95, pitch = 1.25 } = {}) {
  stopSpeaking();
  return new Promise((resolve) => {
    if (!('speechSynthesis' in window)) return setTimeout(resolve, 350 * text.split(/\s+/).length);
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice || pickVoice();
    u.rate = rate; u.pitch = pitch;
    u.onend = () => resolve();
    u.onerror = () => resolve();
    speechSynthesis.speak(u);
  });
}

export function stopSpeaking() {
  if ('speechSynthesis' in window) speechSynthesis.cancel();
}
