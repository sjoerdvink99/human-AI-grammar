// Seed car_images: parametric side-view renderings of 14 fictional car models.
// (No network access and no real brands — these stand in for a photo dataset.)

export interface CarSpec {
  id: string;
  name: string;
  bodyStyle: "sedan" | "coupe" | "suv" | "hatchback" | "roadster" | "van" | "pickup" | "wagon";
  color: string;
  accent: string;
  roof: number; // 0 low .. 1 tall
  hood: number; // 0 short .. 1 long
  wheel: number; // 0 small .. 1 large
  angular: number; // 0 rounded .. 1 sharp
  chrome: boolean;
  matte: boolean;
}

export const CAR_SPECS: CarSpec[] = [
  { id: "vela-gt", name: "Vela GT", bodyStyle: "coupe", color: "#c1121f", accent: "#1b1b1b", roof: 0.15, hood: 0.85, wheel: 0.8, angular: 0.8, chrome: false, matte: false },
  { id: "noor-saloon", name: "Noor Saloon", bodyStyle: "sedan", color: "#1d2a44", accent: "#c9c9c9", roof: 0.45, hood: 0.7, wheel: 0.55, angular: 0.3, chrome: true, matte: false },
  { id: "pebble", name: "Pebble", bodyStyle: "hatchback", color: "#9fd8cb", accent: "#ffffff", roof: 0.6, hood: 0.2, wheel: 0.3, angular: 0.05, chrome: false, matte: false },
  { id: "ridgeback", name: "Ridgeback", bodyStyle: "suv", color: "#4a5a3a", accent: "#222222", roof: 0.9, hood: 0.55, wheel: 0.85, angular: 0.9, chrome: false, matte: true },
  { id: "aurel", name: "Aurel", bodyStyle: "sedan", color: "#e8e4dc", accent: "#b08d57", roof: 0.4, hood: 0.75, wheel: 0.6, angular: 0.2, chrome: true, matte: false },
  { id: "flux-e", name: "Flux E", bodyStyle: "hatchback", color: "#d9dde3", accent: "#00b4d8", roof: 0.5, hood: 0.15, wheel: 0.6, angular: 0.6, chrome: false, matte: false },
  { id: "spire", name: "Spire", bodyStyle: "roadster", color: "#f6aa1c", accent: "#111111", roof: 0.0, hood: 0.8, wheel: 0.7, angular: 0.5, chrome: false, matte: false },
  { id: "haven", name: "Haven", bodyStyle: "van", color: "#f2efe6", accent: "#7a8b99", roof: 1.0, hood: 0.1, wheel: 0.35, angular: 0.15, chrome: false, matte: false },
  { id: "basalt", name: "Basalt", bodyStyle: "pickup", color: "#2b2b2b", accent: "#8a8a8a", roof: 0.75, hood: 0.65, wheel: 0.9, angular: 0.85, chrome: true, matte: true },
  { id: "lumen", name: "Lumen", bodyStyle: "coupe", color: "#f5f7fa", accent: "#3a86ff", roof: 0.25, hood: 0.5, wheel: 0.75, angular: 0.95, chrome: false, matte: false },
  { id: "marlow", name: "Marlow", bodyStyle: "wagon", color: "#6b3e26", accent: "#d4c4a8", roof: 0.5, hood: 0.6, wheel: 0.5, angular: 0.25, chrome: true, matte: false },
  { id: "kito", name: "Kito", bodyStyle: "hatchback", color: "#ff8fab", accent: "#ffffff", roof: 0.7, hood: 0.1, wheel: 0.2, angular: 0.0, chrome: false, matte: false },
  { id: "tempest", name: "Tempest", bodyStyle: "suv", color: "#0b3c5d", accent: "#9aa5b1", roof: 0.7, hood: 0.6, wheel: 0.75, angular: 0.55, chrome: true, matte: false },
  { id: "obsidian-r", name: "Obsidian R", bodyStyle: "coupe", color: "#121212", accent: "#e63946", roof: 0.1, hood: 0.7, wheel: 0.9, angular: 1.0, chrome: false, matte: true },
];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function renderCarSvg(c: CarSpec): string {
  const W = 480,
    H = 260;
  const ground = 210;
  const wr = lerp(26, 40, c.wheel); // wheel radius
  const front = 440,
    rear = 40;
  const tall = c.bodyStyle === "suv" || c.bodyStyle === "van" || c.bodyStyle === "pickup";
  const beltY = ground - wr - lerp(28, 52, tall ? 1 : c.roof * 0.5);
  const roofY = beltY - lerp(34, 78, c.roof);
  const hoodLen = lerp(60, 150, c.hood);
  const cabinFront = front - hoodLen;
  const isVan = c.bodyStyle === "van";
  const isPickup = c.bodyStyle === "pickup";
  const isRoadster = c.bodyStyle === "roadster";
  const fastback = c.bodyStyle === "coupe" || c.bodyStyle === "hatchback";
  const cabinRear = isPickup ? cabinFront - 130 : fastback ? rear + 40 : c.bodyStyle === "wagon" ? rear + 12 : rear + 70;
  const r = lerp(30, 4, c.angular); // corner radius
  const wfx = front - 85,
    wrx = rear + 85;

  // lower body
  const body = `M ${rear} ${ground - wr * 0.6}
    L ${rear} ${beltY + r * 0.3} Q ${rear} ${beltY} ${rear + r} ${beltY}
    L ${front - r - 10} ${beltY + lerp(10, 2, c.angular)} Q ${front} ${beltY + 8} ${front} ${beltY + r * 0.6 + 8}
    L ${front} ${ground - wr * 0.6} Z`;

  // greenhouse
  let cabin = "";
  if (!isRoadster) {
    const wsTopX = cabinFront - lerp(25, 60, isVan ? 0.2 : 1 - c.roof);
    const rearTopX = fastback ? cabinRear + 90 : cabinRear + 20;
    cabin = `M ${cabinFront} ${beltY} L ${wsTopX} ${roofY} L ${rearTopX} ${roofY} ${
      fastback ? `Q ${cabinRear + 30} ${roofY + 10} ${cabinRear} ${beltY}` : `L ${cabinRear} ${beltY}`
    } Z`;
    if (isVan) cabin = `M ${front - 20} ${beltY} L ${front - 70} ${roofY} L ${rear + 10} ${roofY} L ${rear + 4} ${beltY} Z`;
  }
  const glass = isRoadster
    ? `<path d="M ${cabinFront} ${beltY} L ${cabinFront - 22} ${beltY - 26}" stroke="#334" stroke-width="5"/>`
    : `<path d="${cabin}" fill="${c.color}" stroke="${c.accent}" stroke-width="2"/>
       <path d="${cabin}" fill="#2d3a4a" opacity="0.75" transform="translate(${(cabinFront + cabinRear) / 2} ${(beltY + roofY) / 2}) scale(0.86 0.78) translate(${-(cabinFront + cabinRear) / 2} ${-(beltY + roofY) / 2})"/>`;

  const lightW = lerp(26, 44, c.angular);
  const lightH = lerp(14, 5, c.angular);
  const headlight = `<rect x="${front - lightW - 2}" y="${beltY + 12}" width="${lightW}" height="${lightH}" rx="${lerp(7, 1, c.angular)}" fill="#fff6cc" stroke="${c.accent}"/>`;
  const taillight = `<rect x="${rear + 2}" y="${beltY + 12}" width="${lightW * 0.7}" height="${lightH}" rx="${lerp(6, 1, c.angular)}" fill="#e63946"/>`;
  const crease = c.angular > 0.5 ? `<path d="M ${rear + 20} ${beltY + 30} L ${front - 30} ${beltY + 22}" stroke="${c.accent}" stroke-width="2" opacity="0.6"/>` : "";
  const chrome = c.chrome ? `<path d="M ${rear + 30} ${beltY + 4} L ${front - 40} ${beltY + 6}" stroke="#e5e5e5" stroke-width="4"/><rect x="${front - 14}" y="${beltY + 30}" width="12" height="20" fill="#d0d0d0"/>` : "";
  const bed = isPickup ? `<rect x="${rear}" y="${beltY - 8}" width="${cabinRear - rear}" height="10" fill="${c.accent}"/>` : "";
  const wheel = (x: number) => `
    <path d="M ${x - wr - 8} ${ground - wr * 0.6} A ${wr + 8} ${wr + 8} 0 0 1 ${x + wr + 8} ${ground - wr * 0.6}" fill="#1a1a1a"/>
    <circle cx="${x}" cy="${ground - wr}" r="${wr}" fill="#1c1c1c"/>
    <circle cx="${x}" cy="${ground - wr}" r="${wr * 0.62}" fill="${c.chrome ? "#cfcfcf" : "#5a5a5a"}"/>
    ${[0, 72, 144, 216, 288].map((a) => `<line x1="${x}" y1="${ground - wr}" x2="${x + Math.cos((a * Math.PI) / 180) * wr * 0.58}" y2="${ground - wr + Math.sin((a * Math.PI) / 180) * wr * 0.58}" stroke="#2a2a2a" stroke-width="${lerp(5, 2, c.angular)}"/>`).join("")}
    <circle cx="${x}" cy="${ground - wr}" r="${wr * 0.12}" fill="${c.accent}"/>`;

  const sheen = c.matte
    ? ""
    : `<path d="M ${rear + 30} ${beltY + 10} L ${front - 60} ${beltY + 12}" stroke="#ffffff" stroke-width="3" opacity="0.35"/>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
  <rect width="${W}" height="${H}" fill="#f4f4f2"/>
  <ellipse cx="${W / 2}" cy="${ground + 4}" rx="210" ry="10" fill="#000" opacity="0.15"/>
  ${glass}
  ${bed}
  <path d="${body}" fill="${c.color}" stroke="${c.accent}" stroke-width="2"/>
  ${sheen}${crease}${chrome}${headlight}${taillight}
  ${wheel(wrx)}${wheel(wfx)}
</svg>`;
}
