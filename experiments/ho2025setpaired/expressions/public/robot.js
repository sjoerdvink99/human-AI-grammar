// tool_3 execute: renders robot_presentation_1 — the on-screen robot's face, speech audio and subtitle.

const EYES = {
  neutral: '<circle cx="70" cy="80" r="11"/><circle cx="130" cy="80" r="11"/>',
  happy: '<path d="M58 84 q12 -16 24 0" class="line"/><path d="M118 84 q12 -16 24 0" class="line"/>',
  excited: '<circle cx="70" cy="80" r="14"/><circle cx="130" cy="80" r="14"/><circle cx="74" cy="75" r="4" fill="#fff"/><circle cx="134" cy="75" r="4" fill="#fff"/>',
  curious: '<circle cx="70" cy="82" r="10"/><circle cx="130" cy="78" r="14"/><path d="M116 58 l28 -6" class="line"/>',
  thinking: '<path d="M58 82 h24" class="line"/><circle cx="134" cy="74" r="10"/><path d="M118 58 l26 4" class="line"/>',
  surprised: '<circle cx="70" cy="78" r="15" fill="none" class="line"/><circle cx="130" cy="78" r="15" fill="none" class="line"/><circle cx="70" cy="78" r="6"/><circle cx="130" cy="78" r="6"/>',
  encouraging: '<path d="M58 82 q12 -12 24 0" class="line"/><circle cx="130" cy="80" r="11"/>',
  sad: '<circle cx="70" cy="84" r="9"/><circle cx="130" cy="84" r="9"/><path d="M56 66 l24 6" class="line"/><path d="M144 66 l-24 6" class="line"/>',
};
const MOUTH = {
  neutral: '<path d="M80 128 h40" class="line"/>',
  happy: '<path d="M72 120 q28 26 56 0" class="line"/>',
  excited: '<path d="M70 116 q30 40 60 0 z" class="fill"/>',
  curious: '<ellipse cx="104" cy="126" rx="8" ry="7" class="fill"/>',
  thinking: '<path d="M82 128 q12 -6 36 4" class="line"/>',
  surprised: '<ellipse cx="100" cy="128" rx="12" ry="15" class="fill"/>',
  encouraging: '<path d="M76 122 q24 20 48 0" class="line"/>',
  sad: '<path d="M76 134 q24 -18 48 0" class="line"/>',
};
const CHEEKS = { happy: 1, excited: 1, encouraging: 1 };

export function robotFace(expression = 'neutral', talking = false) {
  const e = EYES[expression] ? expression : 'neutral';
  return `<svg viewBox="0 0 200 200" class="robot ${talking ? 'talking' : ''} expr-${e}" aria-label="robot looks ${e}">
    <line x1="100" y1="12" x2="100" y2="30" stroke="#6b7a99" stroke-width="5"/><circle cx="100" cy="10" r="8" class="antenna"/>
    <rect x="20" y="30" width="160" height="150" rx="44" fill="#eef3ff" stroke="#6b7a99" stroke-width="5"/>
    <rect x="36" y="46" width="128" height="118" rx="34" fill="#1f2a44"/>
    <g class="eyes" fill="#7ef0ff" stroke="#7ef0ff">${EYES[e]}</g>
    ${CHEEKS[e] ? '<circle cx="54" cy="110" r="9" fill="#ff7aa8" opacity=".55"/><circle cx="146" cy="110" r="9" fill="#ff7aa8" opacity=".55"/>' : ''}
    <g class="mouth" fill="#7ef0ff" stroke="#7ef0ff">${MOUTH[e]}</g>
  </svg>`;
}

/** Play robot_speech_1. Resolves when speech ends. Falls back to browser speech synthesis. */
export function speak({ url, text, expression, onStart, onEnd }) {
  return new Promise((resolve) => {
    const done = () => { onEnd?.(); resolve(); };
    if (url) {
      const audio = new Audio(url);
      speak.current?.pause?.();
      speak.current = audio;
      audio.onplay = () => onStart?.();
      audio.onended = done;
      audio.onerror = done;
      audio.play().catch(done);
    } else if ('speechSynthesis' in window) {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.rate = expression === 'excited' ? 1.1 : expression === 'sad' ? 0.85 : 0.95;
      u.pitch = 1.3;
      u.onstart = () => onStart?.();
      u.onend = done; u.onerror = done;
      speak.current = { pause: () => speechSynthesis.cancel() };
      speechSynthesis.speak(u);
    } else done();
  });
}
export function stopSpeaking() { speak.current?.pause?.(); }
