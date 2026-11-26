/** h('div.a.b', {onClick, style:{}, html:'..'}, ...children) */
export function h(tag, props = {}, ...kids) {
  // 第2引数に子要素を直接渡してもよい
  if (props == null || props instanceof Node || Array.isArray(props) || typeof props !== 'object') {
    kids.unshift(props);
    props = {};
  }
  const [t, ...cls] = tag.split('.');
  const el = document.createElement(t || 'div');
  if (cls.length) el.classList.add(...cls);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.classList.add(...String(v).split(/\s+/).filter(Boolean));
    else if (k === 'style' && typeof v === 'object') {
      for (const [sk, sv] of Object.entries(v)) {
        if (sk.startsWith('--')) el.style.setProperty(sk, sv);
        else el.style[sk] = sv;
      }
    }
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    el.append(k instanceof Node ? k : String(k));
  }
  return el;
}

export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export function starsText(n, max = 3) {
  return '★'.repeat(n) + '☆'.repeat(Math.max(0, max - n));
}

export function formatNum(n) {
  return Math.round(n).toLocaleString('ja-JP');
}
