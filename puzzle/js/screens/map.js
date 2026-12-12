import { h, starsText } from '../ui/dom.js';
import { openSettings } from './settings.js';

const BOOK = `<svg viewBox="0 0 24 24"><path d="M4 5a2 2 0 0 1 2-2h12v16H6a2 2 0 0 0-2 2z" fill="currentColor" opacity=".9"/><path d="M6 19h12v2H6a2 2 0 0 1 0-4" fill="currentColor" opacity=".5"/></svg>`;
const LOCK = `<svg viewBox="0 0 24 24"><rect x="5" y="10" width="14" height="11" rx="2" fill="currentColor"/><path d="M8 10V7a4 4 0 0 1 8 0v3" stroke="currentColor" stroke-width="2.5" fill="none"/></svg>`;

export class MapScreen {
  constructor(app) {
    this.app = app;
    const { db, save } = app;
    const states = app.nodeStates();
    let current = null;

    const chapters = db.chapters.map((ch) => {
      const bg = db.background(ch.bg);
      const nodes = ch.nodes.map((node, i) => {
        const st = states.get(node);
        const isLevel = !!node.level;
        const lv = isLevel ? db.level(node.level) : null;
        const label = isLevel ? node.level : db.scene(node.scene)?.title || node.scene;
        const btn = h('button.map-node',
          {
            class: `${isLevel ? 'level' : 'scene'} ${st}`,
            disabled: st === 'locked',
            onClick: () => app.openNode(node),
            title: isLevel ? lv?.name : label,
          },
          h('div.map-node-icon', { html: st === 'locked' ? LOCK : isLevel ? '' : BOOK }, isLevel && st !== 'locked' ? node.level.split('-').pop() : ''),
          h('div.map-node-label', {},
            isLevel ? h('span.map-stars', {}, starsText(save.stars(node.level))) : null,
            h('span', {}, isLevel ? lv?.name || node.level : label)),
        );
        if (st === 'open' && !current) current = btn;
        return h('div.map-row', { style: { '--i': i } }, btn);
      });
      return h('section.chapter', {},
        h('div.chapter-head', { style: { background: bg?.css || '' } }, h('h2', {}, ch.title)),
        nodes.length ? h('div.chapter-path', {}, nodes) : h('div.chapter-empty', {}, '近日公開…'));
    });

    this.current = current;
    this.el = h('div.screen.map-screen',
      h('header.topbar', {},
        h('button.icon-btn', { onClick: () => app.showTitle(), 'aria-label': 'タイトルへ' }, '‹'),
        h('div.topbar-title', {}, '宮殿めぐり'),
        h('div.topbar-stars', {}, `★ ${save.totalStars()}`),
        h('button.icon-btn', { onClick: () => openSettings(app), 'aria-label': '設定' }, '⚙')),
      h('div.map-scroll', {}, chapters, app.debug ? h('p.small.center', {}, 'デバッグ：全ノード解放中') : null),
    );
  }

  mounted() {
    // scrollIntoView は親(body)までスクロールしてしまうので手動で
    const sc = this.el.querySelector('.map-scroll');
    if (this.current && sc) {
      const r = this.current.getBoundingClientRect(), sr = sc.getBoundingClientRect();
      sc.scrollTop += r.top - sr.top - sr.height / 2 + r.height / 2;
    }
  }
}
