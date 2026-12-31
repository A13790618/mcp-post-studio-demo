// Draws the post image as SVG. In a real product this is where the content engine would be called.
export const TONES = ['friendly', 'bold', 'calm'] as const;
export const MOTIFS = ['cup', 'leaf', 'bag', 'star'] as const;
export const FORMATS = ['square', 'story'] as const;
export type Look = {
  business: string; headline: string; button?: string | undefined;
  tone: (typeof TONES)[number]; motif: (typeof MOTIFS)[number]; format: (typeof FORMATS)[number];
};

const COLOURS = {
  friendly: { bg: '#F7E8D3', ink: '#2B1D16', disc: '#C94F2E', art: '#FFF6E9', soft: '#EFD3B0' },
  bold: { bg: '#191D3A', ink: '#FFFFFF', disc: '#FFB627', art: '#191D3A', soft: '#2A3060' },
  calm: { bg: '#E4ECE5', ink: '#17302A', disc: '#2F5D50', art: '#F4F8F4', soft: '#CBDACE' },
};

// Every motif is drawn around 0,0 inside a 300 by 300 box.
const DRAW: Record<Look['motif'], (art: string, disc: string) => string> = {
  cup: (a, d) => `<path d="M-105-25H75V40A80 80 0 0 1-5 120H-25A80 80 0 0 1-105 40Z" fill="${a}"/><path d="M75-5H95A38 38 0 0 1 95 71H70" fill="none" stroke="${a}" stroke-width="20"/><rect x="-125" y="138" width="220" height="16" rx="8" fill="${a}"/><path d="M-60-60C-85-85-35-105-60-135M-10-60C-35-85 15-105-10-135M40-60C15-85 65-105 40-135" fill="none" stroke="${a}" stroke-width="13" stroke-linecap="round"/><circle cx="-15" cy="42" r="17" fill="${d}"/>`,
  leaf: (a, d) => `<path d="M-120 120C-150-40-30-140 135-135C140 30 40 150-120 120Z" fill="${a}"/><path d="M-145 150C-90 60-20-10 75-75M-52 46L-58-28M-52 46L30 48M5-14L2-74M5-14L74-14" fill="none" stroke="${d}" stroke-width="12" stroke-linecap="round"/>`,
  bag: (a, d) => `<path d="M-110-55H110L130 140H-130Z" fill="${a}" stroke="${a}" stroke-width="12" stroke-linejoin="round"/><path d="M-55-15V-75A55 55 0 0 1 55-75V-15" fill="none" stroke="${a}" stroke-width="18" stroke-linecap="round"/><path d="M-55-50V-10M55-50V-10" stroke="${d}" stroke-width="18" stroke-linecap="round"/><path d="M-45 55A48 48 0 0 0 45 55" fill="none" stroke="${d}" stroke-width="14" stroke-linecap="round"/>`,
  star: (a) => `<path d="M0-150C14-50 50-14 150 0C50 14 14 50 0 150C-14 50-50 14-150 0C-50-14-14-50 0-150Z" fill="${a}"/><circle cx="112" cy="-108" r="20" fill="${a}"/><circle cx="-108" cy="112" r="13" fill="${a}"/>`,
};

const safe = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const EM = 0.6; // generous average width of a bold serif letter, so that text never touches the edge

function wrap(text: string, perLine: number): string[] {
  const lines: string[] = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const last = lines.at(-1);
    if (last !== undefined && [...`${last} ${word}`].length <= perLine) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

/** Picks the largest size at which the headline fits, or returns null when no size works. */
export function fitHeadline(text: string, width: number, height: number) {
  for (const size of [148, 130, 114, 100, 88, 76]) {
    const perLine = Math.floor(width / (size * EM));
    const lines = wrap(text, perLine);
    if (lines.every((l) => [...l].length <= perLine) && lines.length * size * 1.1 <= height) return { size, lines };
  }
  return null;
}

export function drawPost(look: Look): string {
  const c = COLOURS[look.tone];
  const tall = look.format === 'story';
  const [w, h] = tall ? [1080, 1920] : [1080, 1080];
  const top = tall ? 300 : 118; // stories keep the top clear for the app's own buttons
  const fit = fitHeadline(look.headline, 900, tall ? 575 : 400);
  if (!fit) throw new Error('The headline does not fit on the image. Use fewer or shorter words.');
  const disc = tall ? { x: 700, y: 1375, r: 292, s: 1.2 } : { x: 812, y: 812, r: 218, s: 0.9 };
  const title = fit.lines.map((l, i) => `<tspan x="90" y="${Math.round(top + 62 + fit.size * (0.8 + i * 1.1))}">${safe(l)}</tspan>`).join('');
  const label = look.button ?? '';
  const pill = Math.round([...label].length * 21 + 72);
  const pillY = tall ? 1580 : 906;
  const button = label && `<rect x="90" y="${pillY}" width="${pill}" height="84" rx="42" fill="${c.ink}"/><text x="${90 + pill / 2}" y="${pillY + 54}" text-anchor="middle" font-size="35" font-weight="700" fill="${c.bg}">${safe(label)}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="Helvetica, Arial, sans-serif"><rect width="${w}" height="${h}" fill="${c.bg}"/><circle cx="${disc.x}" cy="${disc.y}" r="${disc.r * 1.42}" fill="${c.soft}"/><circle cx="${disc.x}" cy="${disc.y}" r="${disc.r}" fill="${c.disc}"/><g transform="translate(${disc.x} ${disc.y}) scale(${disc.s})">${DRAW[look.motif](c.art, c.disc)}</g><rect x="90" y="${top - 24}" width="44" height="6" fill="${c.disc}"/><text x="152" y="${top - 8}" font-size="36" font-weight="700" fill="${c.ink}">${safe(look.business)}</text><text font-family="Georgia, 'Times New Roman', serif" font-weight="700" font-size="${fit.size}" fill="${c.ink}">${title}</text>${button}</svg>`;
}
