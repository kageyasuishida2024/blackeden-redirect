// ピースの見た目（SVG）。色ごとに形を変えて色覚に頼らず判別できるようにしている。
// 画像に差し替える場合は pieceSvg() を <img> を返すように変えればよい。
import { SP, isStripe } from '../core/constants.js';

export const PALETTE = [
  { name: 'ハート', light: '#ffc2cf', base: '#ff4d6d', dark: '#a3112f' },
  { name: 'ドロップ', light: '#ffe0b0', base: '#ff9a1f', dark: '#b35400' },
  { name: 'スター', light: '#fff6b8', base: '#ffd21f', dark: '#b08400' },
  { name: 'リーフ', light: '#c4f7d6', base: '#2fc26b', dark: '#0f6e3a' },
  { name: 'スクエア', light: '#c4dcff', base: '#3a86ff', dark: '#163f9e' },
  { name: 'ヘキサ', light: '#ead1ff', base: '#a55cff', dark: '#5a1aa8' },
];

function star(cx, cy, ro, ri, n = 5) {
  const pts = [];
  for (let i = 0; i < n * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / n;
    const r = i % 2 ? ri : ro;
    pts.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(' ');
}
function poly(cx, cy, r, n, rot = -90) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = ((rot + (360 / n) * i) * Math.PI) / 180;
    pts.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(' ');
}

const SHAPES = [
  `<path d="M50 85C22 65 10 51 12 35C14 21 26 13 37 14C44 15 48 19 50 25C52 19 56 15 63 14C74 13 86 21 88 35C90 51 78 65 50 85Z"/>`,
  `<path d="M50 12C60 28 82 44 82 62C82 80 67 90 50 90C33 90 18 80 18 62C18 44 40 28 50 12Z"/>`,
  `<polygon points="${star(50, 54, 42, 20)}"/>`,
  `<path d="M50 10C74 22 86 40 84 58C82 76 66 88 50 90C34 88 18 76 16 58C14 40 26 22 50 10Z"/>`,
  `<rect x="15" y="15" width="70" height="70" rx="16"/>`,
  `<polygon points="${poly(50, 50, 39, 6)}"/>`,
];

let defsInjected = false;
export function injectDefs() {
  if (defsInjected) return;
  defsInjected = true;
  const grads = PALETTE.map(
    (p, i) => `
    <radialGradient id="pg${i}" cx=".35" cy=".3" r=".85">
      <stop offset="0" stop-color="${p.light}"/><stop offset=".55" stop-color="${p.base}"/><stop offset="1" stop-color="${p.dark}"/>
    </radialGradient>
    <clipPath id="pc${i}">${SHAPES[i]}</clipPath>`,
  ).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
    ${grads}
    <radialGradient id="pg-bomb" cx=".38" cy=".32" r=".8"><stop offset="0" stop-color="#6b5a86"/><stop offset=".6" stop-color="#2a1f3d"/><stop offset="1" stop-color="#0d0816"/></radialGradient>
    <radialGradient id="pg-gold" cx=".4" cy=".3" r=".8"><stop offset="0" stop-color="#fffbe0"/><stop offset=".5" stop-color="#ffcc33"/><stop offset="1" stop-color="#a86b00"/></radialGradient>
    <pattern id="pat-h" width="100" height="14" patternUnits="userSpaceOnUse"><rect y="4" width="100" height="6" fill="#fff"/></pattern>
    <pattern id="pat-v" width="14" height="100" patternUnits="userSpaceOnUse"><rect x="4" width="6" height="100" fill="#fff"/></pattern>
  </defs></svg>`;
  document.body.insertAdjacentHTML('afterbegin', svg);
}

const HIGHLIGHT = `<ellipse cx="37" cy="31" rx="12" ry="7" fill="#fff" opacity=".55" transform="rotate(-28 37 31)"/>`;
const BOMB_DOTS = [[30, 40, 0], [62, 30, 2], [70, 58, 4], [45, 68, 3], [36, 56, 5], [55, 48, 1], [50, 26, 3], [26, 60, 2]]
  .map(([x, y, k]) => `<circle cx="${x}" cy="${y}" r="5" fill="${PALETTE[k].base}" stroke="#fff" stroke-width="1.2"/>`)
  .join('');

function colored(i, inner = '') {
  return `<g fill="url(#pg${i})" stroke="${PALETTE[i].dark}" stroke-width="3" stroke-linejoin="round">${SHAPES[i]}</g>${inner}${HIGHLIGHT}`;
}

const cache = new Map();
export function pieceSvg(color, special) {
  const key = `${color}|${special}`;
  if (cache.has(key)) return cache.get(key);
  let body;
  if (special === SP.B) {
    body = `<circle cx="50" cy="50" r="38" fill="url(#pg-bomb)" stroke="#fff" stroke-width="3"/>${BOMB_DOTS}${HIGHLIGHT}`;
  } else if (special === SP.I) {
    body = `<polygon points="${poly(50, 52, 38, 8, -22.5)}" fill="url(#pg-gold)" stroke="#8a5600" stroke-width="3" stroke-linejoin="round"/>
      <polygon points="${star(50, 52, 20, 8, 4)}" fill="#fff" opacity=".85"/>${HIGHLIGHT}`;
  } else if (special === SP.W) {
    body = `<rect x="7" y="7" width="86" height="86" rx="22" fill="${PALETTE[color].light}" opacity=".55" stroke="#fff" stroke-width="4" stroke-dasharray="11 6"/>
      <g transform="translate(17 17) scale(.66)">${colored(color)}</g>`;
  } else if (isStripe(special)) {
    const pat = special === SP.H ? 'pat-h' : 'pat-v';
    body = colored(color, `<g clip-path="url(#pc${color})"><rect width="100" height="100" fill="url(#${pat})" opacity=".8"/></g>`);
  } else {
    body = colored(color ?? 0);
  }
  const svg = `<svg viewBox="0 0 100 100" aria-hidden="true">${body}</svg>`;
  cache.set(key, svg);
  return svg;
}

/** 目標表示などのアイコン */
export function goalIconSvg(goal) {
  switch (goal.type) {
    case 'collect': return pieceSvg(goal.color, null);
    case 'ingredient': return pieceSvg(null, SP.I);
    case 'jelly': return `<svg viewBox="0 0 100 100"><rect x="10" y="10" width="80" height="80" rx="18" fill="#ff7ad9" opacity=".8" stroke="#fff" stroke-width="5"/><ellipse cx="35" cy="32" rx="12" ry="6" fill="#fff" opacity=".6"/></svg>`;
    case 'frost': return `<svg viewBox="0 0 100 100"><rect x="10" y="10" width="80" height="80" rx="12" fill="#dff6ff" stroke="#8fd0ef" stroke-width="5"/><path d="M50 22V78M26 36L74 64M74 36L26 64" stroke="#7ab8d8" stroke-width="6" stroke-linecap="round"/></svg>`;
    case 'lock': return `<svg viewBox="0 0 100 100"><rect x="20" y="44" width="60" height="44" rx="8" fill="#7d6a58" stroke="#3b2f24" stroke-width="5"/><path d="M32 46V34a18 18 0 0 1 36 0V46" fill="none" stroke="#3b2f24" stroke-width="8"/></svg>`;
    default: return `<svg viewBox="0 0 100 100"><polygon points="${star(50, 54, 42, 20)}" fill="#ffd21f" stroke="#b08400" stroke-width="4" stroke-linejoin="round"/></svg>`;
  }
}

export function goalLabel(goal) {
  switch (goal.type) {
    case 'collect': return `${PALETTE[goal.color]?.name ?? '結晶'}を集める`;
    case 'ingredient': return 'お宝を下まで落とす';
    case 'jelly': return 'ゼリーを全部消す';
    case 'frost': return '霜を壊す';
    case 'lock': return 'ロックを外す';
    default: return '目標スコアに到達';
  }
}
