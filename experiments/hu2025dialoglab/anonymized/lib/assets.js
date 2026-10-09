// r1 (backgrounds) and r2 (sprites): a built-in placeholder image library, generated as SVG.
// Authors can add their own images through upload (stored under data/uploads).

const BG = [
  { id: 'bg-forest', name: 'Forest clearing', sky: ['#9fd3ff', '#e0f4ff'], ground: '#4f8a3c', deco: 'trees' },
  { id: 'bg-hall', name: 'Castle hall', sky: ['#5b4a6b', '#8e7aa0'], ground: '#7a6250', deco: 'pillars' },
  { id: 'bg-tavern', name: 'Tavern', sky: ['#6b3f22', '#a86b3c'], ground: '#5a3a20', deco: 'beams' },
  { id: 'bg-cave', name: 'Crystal cave', sky: ['#1d2340', '#3a3f6e'], ground: '#2c2c3c', deco: 'crystals' },
  { id: 'bg-beach', name: 'Moonlit beach', sky: ['#0e1a3a', '#36507f'], ground: '#d9c38c', deco: 'moon' },
  { id: 'bg-village', name: 'Village square', sky: ['#ffd9a0', '#fff1d6'], ground: '#b89b6a', deco: 'houses' },
];

const SPRITES = [
  { id: 'sp-knight', name: 'Knight', color: '#8a99ad', shape: 'person', accent: '#c0392b' },
  { id: 'sp-wizard', name: 'Wizard', color: '#4b3f9e', shape: 'person', accent: '#f1c40f' },
  { id: 'sp-merchant', name: 'Merchant', color: '#a0522d', shape: 'person', accent: '#27ae60' },
  { id: 'sp-cat', name: 'Cat', color: '#333333', shape: 'cat', accent: '#f39c12' },
  { id: 'sp-ghost', name: 'Ghost', color: '#eef2f7', shape: 'ghost', accent: '#7f8c8d' },
  { id: 'sp-chest', name: 'Chest', color: '#8e5b2e', shape: 'chest', accent: '#f1c40f' },
  { id: 'sp-key', name: 'Key', color: '#f1c40f', shape: 'key', accent: '#b7950b' },
  { id: 'sp-door', name: 'Door', color: '#6e4b2a', shape: 'door', accent: '#d4ac0d' },
  { id: 'sp-lantern', name: 'Lantern', color: '#2c3e50', shape: 'lantern', accent: '#f9e79f' },
  { id: 'sp-book', name: 'Book', color: '#922b21', shape: 'book', accent: '#f5cba7' },
];

function decoSvg(deco) {
  switch (deco) {
    case 'trees':
      return [80, 220, 520, 680].map((x) => `<rect x="${x - 8}" y="230" width="16" height="80" fill="#6b4a2b"/><circle cx="${x}" cy="210" r="48" fill="#2f6b2a"/>`).join('');
    case 'pillars':
      return [100, 260, 540, 700].map((x) => `<rect x="${x - 20}" y="40" width="40" height="290" fill="#b9a99a"/>`).join('') + '<rect x="330" y="120" width="140" height="210" rx="70" fill="#3a2c45"/>';
    case 'beams':
      return '<rect x="0" y="40" width="800" height="18" fill="#3e2412"/><rect x="0" y="140" width="800" height="18" fill="#3e2412"/><rect x="560" y="200" width="200" height="90" fill="#4a2d16"/>';
    case 'crystals':
      return [120, 300, 470, 650].map((x, i) => `<polygon points="${x},330 ${x + 25},${200 - i * 15} ${x + 50},330" fill="#7fd6ff" opacity="0.75"/>`).join('');
    case 'moon':
      return '<circle cx="640" cy="90" r="45" fill="#f4f1de"/><rect x="0" y="250" width="800" height="40" fill="#1f3d6b"/>';
    case 'houses':
      return [60, 300, 560].map((x) => `<rect x="${x}" y="170" width="170" height="140" fill="#e8d3b0"/><polygon points="${x - 10},170 ${x + 85},100 ${x + 180},170" fill="#a0402a"/><rect x="${x + 65}" y="240" width="40" height="70" fill="#6b4a2b"/>`).join('');
    default:
      return '';
  }
}

function backgroundSvg(b) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 450" preserveAspectRatio="xMidYMid slice">
<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${b.sky[0]}"/><stop offset="1" stop-color="${b.sky[1]}"/></linearGradient></defs>
<rect width="800" height="450" fill="url(#g)"/>${decoSvg(b.deco)}<rect y="310" width="800" height="140" fill="${b.ground}"/></svg>`;
}

function spriteBody(s) {
  const c = s.color;
  const a = s.accent;
  switch (s.shape) {
    case 'person':
      return `<circle cx="50" cy="28" r="16" fill="#f2d2b6"/><path d="M28 100 L34 50 Q50 40 66 50 L72 100 Z" fill="${c}"/><rect x="34" y="62" width="32" height="6" fill="${a}"/><circle cx="44" cy="26" r="2"/><circle cx="56" cy="26" r="2"/>`;
    case 'cat':
      return `<ellipse cx="50" cy="75" rx="26" ry="20" fill="${c}"/><circle cx="50" cy="45" r="17" fill="${c}"/><polygon points="36,36 40,20 48,32" fill="${c}"/><polygon points="64,36 60,20 52,32" fill="${c}"/><circle cx="44" cy="44" r="3" fill="${a}"/><circle cx="56" cy="44" r="3" fill="${a}"/><path d="M76 80 Q92 60 84 50" stroke="${c}" stroke-width="5" fill="none"/>`;
    case 'ghost':
      return `<path d="M24 95 L24 45 Q50 5 76 45 L76 95 L67 86 L58 95 L50 86 L42 95 L33 86 Z" fill="${c}" stroke="${a}"/><circle cx="42" cy="45" r="4"/><circle cx="58" cy="45" r="4"/>`;
    case 'chest':
      return `<rect x="15" y="45" width="70" height="45" fill="${c}" stroke="#3b2414" stroke-width="3"/><path d="M15 45 Q50 15 85 45 Z" fill="${c}" stroke="#3b2414" stroke-width="3"/><rect x="44" y="50" width="12" height="14" fill="${a}"/>`;
    case 'key':
      return `<circle cx="32" cy="50" r="15" fill="none" stroke="${c}" stroke-width="7"/><rect x="45" y="46" width="40" height="8" fill="${c}"/><rect x="72" y="54" width="6" height="12" fill="${c}"/><rect x="62" y="54" width="6" height="9" fill="${c}"/>`;
    case 'door':
      return `<path d="M20 98 L20 30 Q50 0 80 30 L80 98 Z" fill="${c}" stroke="#3b2414" stroke-width="3"/><circle cx="68" cy="62" r="4" fill="${a}"/>`;
    case 'lantern':
      return `<rect x="35" y="30" width="30" height="50" rx="4" fill="${a}" stroke="${c}" stroke-width="4"/><path d="M40 30 Q50 10 60 30" fill="none" stroke="${c}" stroke-width="4"/><rect x="32" y="80" width="36" height="8" fill="${c}"/>`;
    case 'book':
      return `<rect x="22" y="30" width="56" height="60" fill="${c}"/><rect x="28" y="34" width="46" height="52" fill="${a}"/><rect x="22" y="30" width="8" height="60" fill="#5b1a14"/>`;
    default:
      return `<circle cx="50" cy="50" r="40" fill="${c}"/>`;
  }
}

function spriteSvg(s) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${spriteBody(s)}</svg>`;
}

export function libraryAssets() {
  return {
    r1: BG.map((b) => ({ id: b.id, kind: 'background', name: b.name, src: `/assets/${b.id}.svg` })),
    r2: SPRITES.map((s) => ({ id: s.id, kind: 'sprite', name: s.name, src: `/assets/${s.id}.svg` })),
  };
}

export function assetSvg(id) {
  const b = BG.find((x) => x.id === id);
  if (b) return backgroundSvg(b);
  const s = SPRITES.find((x) => x.id === id);
  if (s) return spriteSvg(s);
  return null;
}
