// キャラクター立ち絵。
// assets/characters/<キャラID>_<表情>.png（または characters.json の expressions のパス）を表示する。
// その表情の画像が無ければ normal を使い、それも無ければ立ち絵は出さない。
import { h } from './dom.js';

/** 立ち絵要素を作る */
export function portrait(ch, expr = 'normal') {
  const el = h('div.portrait');
  setPortrait(el, ch, expr);
  return el;
}

// 読み込みに失敗した画像パスは覚えておき、二度目以降は試さない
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
  // 画像が無いキャラは立ち絵を出さない（名前と台詞だけ）
  const showNone = () => {
    if (el._key !== key) return;
    el.replaceChildren();
    el.classList.add('no-art');
  };
  const tryNext = (i) => {
    if (el._key !== key) return;
    if (i >= list.length) return showNone();
    const img = new Image();
    img.alt = ch.name;
    img.draggable = false;
    img.onload = () => {
      if (el._key !== key) return;
      el.classList.remove('no-art');
      el.replaceChildren(img);
    };
    img.onerror = () => { missing.add(list[i]); tryNext(i + 1); };
    img.src = list[i];
  };
  if (!list.length) showNone();
  else tryNext(0);
}
