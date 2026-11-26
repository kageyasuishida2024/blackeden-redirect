import { h } from '../ui/dom.js';
import { pieceSvg } from '../ui/pieces.js';
import { openSettings } from './settings.js';

export class TitleScreen {
  constructor(app) {
    this.app = app;
    const hasSave = Object.keys(app.save.data.levels).length > 0 || Object.keys(app.save.data.seen).length > 0;
    const deco = h('div.title-deco', {}, [0, 1, 2, 3, 4, 5].map((i) => h('div.title-gem', { style: { '--i': i }, html: pieceSvg(i, null) })));
    this.el = h('div.screen.title-screen',
      deco,
      h('div.title-logo', {},
        h('div.title-main', {}, 'ジュエル'),
        h('div.title-sub', {}, 'アルケミー'),
        h('div.title-note', {}, '― プロトタイプ ―')),
      h('div.title-menu', {},
        h('button.btn.primary.big', { onClick: () => app.showMap() }, hasSave ? 'つづきから' : 'はじめる'),
        h('button.btn', { onClick: () => openSettings(app) }, '設定')),
      h('div.title-foot', {}, app.debug ? 'デバッグモード' : ''),
    );
  }
}
