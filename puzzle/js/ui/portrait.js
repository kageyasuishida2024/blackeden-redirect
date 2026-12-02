// キャラクター立ち絵。
// characters.json の expressions[表情] に画像パスがあればそれを使い、
// 無ければ仮の立ち絵（SVG）を自動生成する。画像は assets/characters/ などに置く。
import { h } from './dom.js';

const EYES = {
  normal: `<ellipse cx="80" cy="128" rx="6" ry="9" fill="#2b2233"/><ellipse cx="120" cy="128" rx="6" ry="9" fill="#2b2233"/>
           <circle cx="82" cy="124" r="2.4" fill="#fff"/><circle cx="122" cy="124" r="2.4" fill="#fff"/>`,
  smile: `<path d="M72 130Q80 120 88 130M112 130Q120 120 128 130" stroke="#2b2233" stroke-width="4" fill="none" stroke-linecap="round"/>`,
  sad: `<ellipse cx="80" cy="130" rx="5" ry="7" fill="#2b2233"/><ellipse cx="120" cy="130" rx="5" ry="7" fill="#2b2233"/>
        <path d="M70 114L88 118M130 114L112 118" stroke="#2b2233" stroke-width="3" stroke-linecap="round"/>`,
  angry: `<ellipse cx="80" cy="130" rx="6" ry="7" fill="#2b2233"/><ellipse cx="120" cy="130" rx="6" ry="7" fill="#2b2233"/>
          <path d="M70 114L90 122M130 114L110 122" stroke="#2b2233" stroke-width="4" stroke-linecap="round"/>`,
  surprised: `<circle cx="80" cy="128" r="9" fill="#fff" stroke="#2b2233" stroke-width="3"/><circle cx="120" cy="128" r="9" fill="#fff" stroke="#2b2233" stroke-width="3"/>
              <circle cx="80" cy="128" r="4" fill="#2b2233"/><circle cx="120" cy="128" r="4" fill="#2b2233"/>`,
  think: `<path d="M72 130L88 130" stroke="#2b2233" stroke-width="4" stroke-linecap="round"/><ellipse cx="120" cy="128" rx="6" ry="9" fill="#2b2233"/>
          <path d="M112 112L128 108" stroke="#2b2233" stroke-width="3" stroke-linecap="round"/>`,
};
const MOUTH = {
  normal: `<path d="M93 156Q100 160 107 156" stroke="#9c4a4a" stroke-width="3" fill="none" stroke-linecap="round"/>`,
  smile: `<path d="M88 150Q100 166 112 150Z" fill="#c95a6a"/>`,
  sad: `<path d="M92 160Q100 153 108 160" stroke="#9c4a4a" stroke-width="3" fill="none" stroke-linecap="round"/>`,
  angry: `<path d="M90 158L110 156" stroke="#9c4a4a" stroke-width="3.5" stroke-linecap="round"/>`,
  surprised: `<ellipse cx="100" cy="158" rx="6" ry="8" fill="#9c4a4a"/>`,
  think: `<path d="M94 158L106 155" stroke="#9c4a4a" stroke-width="3" stroke-linecap="round"/>`,
};

function placeholderSvg(ch, expr) {
  const hair = ch.color || '#888';
  const cloth = ch.sub || '#555';
  const skin = ch.skin || '#ffe3d3';
  const e = EYES[expr] ? expr : 'normal';
  const blush = e === 'smile' || e === 'surprised' ? `<ellipse cx="70" cy="146" rx="9" ry="5" fill="#ff8aa0" opacity=".45"/><ellipse cx="130" cy="146" rx="9" ry="5" fill="#ff8aa0" opacity=".45"/>` : '';
  return `<svg viewBox="0 0 200 300" xmlns="http://www.w3.org/2000/svg">
    <path d="M24 300C24 236 60 212 100 212C140 212 176 236 176 300Z" fill="${cloth}"/>
    <path d="M76 214L100 250L124 214Z" fill="#fff" opacity=".85"/>
    <rect x="88" y="182" width="24" height="34" rx="10" fill="${skin}"/>
    ${ch.hairStyle === 'short' ? '' : `<path d="M40 150C30 88 64 58 100 58C136 58 170 88 160 150C166 190 150 220 140 226C150 180 144 150 140 140L60 140C56 150 50 180 60 226C50 220 34 190 40 150Z" fill="${hair}"/>`}
    <ellipse cx="100" cy="134" rx="50" ry="56" fill="${skin}"/>
    <path d="M48 128C46 84 74 64 100 64C130 64 156 84 152 128C140 104 124 92 112 90C108 100 96 106 82 104C70 110 56 118 48 128Z" fill="${hair}"/>
    <path d="M70 80Q90 70 108 76" stroke="#fff" stroke-width="5" opacity=".35" fill="none" stroke-linecap="round"/>
    ${ch.hairStyle === 'short' ? '' : `<circle cx="146" cy="88" r="9" fill="${cloth}" stroke="#fff" stroke-width="2"/><path d="M146 97L150 120" stroke="${cloth}" stroke-width="3"/>`}
    ${EYES[e]}${blush}${MOUTH[e]}
  </svg>`;
}

/** 立ち絵要素を作る */
export function portrait(ch, expr = 'normal') {
  const el = h('div.portrait');
  setPortrait(el, ch, expr);
  return el;
}

// 読み込みに失敗した画像パスは覚えておき、二度目以降はすぐ仮絵にする
const missing = new Set();

/** 表情ごとの画像候補（優先順） */
function candidates(ch, expr) {
  const list = [];
  if (ch.expressions?.[expr]) list.push(ch.expressions[expr]);
  if (ch.art) list.push(`${ch.art}_${expr}.png`);
  if (ch.expressions?.normal) list.push(ch.expressions.normal);
  if (ch.art) list.push(`${ch.art}_normal.png`);
  if (ch.image) list.push(ch.image);
  return [...new Set(list)].filter((p) => !missing.has(p));
}

export function setPortrait(el, ch, expr = 'normal') {
  if (!ch) return;
  const key = `${ch.id}|${expr}`;
  if (el._key === key) return;
  el._key = key;
  const list = candidates(ch, expr);
  const showPlaceholder = () => {
    if (el._key !== key) return;
    el.innerHTML = placeholderSvg(ch, expr) + '<span class="tmp-badge">仮絵</span>';
    el.classList.add('placeholder');
  };
  const tryNext = (i) => {
    if (el._key !== key) return;
    if (i >= list.length) return showPlaceholder();
    const img = new Image();
    img.alt = ch.name;
    img.draggable = false;
    img.onload = () => {
      if (el._key !== key) return;
      el.classList.remove('placeholder');
      el.replaceChildren(img);
    };
    img.onerror = () => { missing.add(list[i]); tryNext(i + 1); };
    img.src = list[i];
  };
  if (!list.length) showPlaceholder();
  else {
    if (!el.firstChild) showPlaceholder(); // 読み込み中は仮絵
    tryNext(0);
  }
}
