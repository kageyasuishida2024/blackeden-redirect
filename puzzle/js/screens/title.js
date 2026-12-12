import { h } from '../ui/dom.js';
import { pieceSvg } from '../ui/pieces.js';
import { openModal } from '../ui/modal.js';
import { openSettings } from './settings.js';

// このデモの立ち位置（タイトル画面・起動時に必ず表示）
export const PROPOSAL_NOTICE = [
  '本アプリは、企画のご提案・商談のために制作した「提案用デモ」です。製品版・公式のアプリではありません。',
  '作品名・キャラクター・シナリオはすべて仮のもので、実在の作品・団体・人物とは関係ありません。',
  '舞台の「セレニッシマ王国」は、ヴェネツィアをモデルにした架空の王国です。',
  'キャラクターの絵・ボイスは、正式素材に差し替える前提の仮のもの（仮絵・仮読み上げ）です。',
  '一般公開・配布・販売は行いません。',
];

let noticeShown = false;

export function openNotice() {
  return openModal({
    title: 'このデモについて',
    className: 'notice',
    body: [
      ...PROPOSAL_NOTICE.map((t) => h('p.notice-line', {}, t)),
    ],
    buttons: [{ label: '確認しました', value: true, primary: true }],
  });
}

export class TitleScreen {
  constructor(app) {
    this.app = app;
    const hasSave = Object.keys(app.save.data.levels).length > 0 || Object.keys(app.save.data.seen).length > 0;
    const deco = h('div.title-deco', {}, [0, 1, 2, 3, 4, 5].map((i) => h('div.title-gem', { style: { '--i': i }, html: pieceSvg(i, null) })));
    this.el = h('div.screen.title-screen',
      deco,
      h('div.title-badge', {}, '企画提案用デモ（作品・キャラクターはすべて仮）'),
      h('div.title-logo', {},
        h('div.title-main', {}, '悪役令嬢ですが、', h('br'), '宮殿で下働きはじめました'),
        h('div.title-sub', {}, '〜水の都の仮面パズル〜（仮）'),
        h('div.title-note', {}, 'ガラスをそろえて、宮殿を駆けめぐれ')),
      h('div.title-menu', {},
        h('button.btn.primary.big', { onClick: () => app.showMap() }, hasSave ? 'つづきから' : 'はじめる'),
        h('div.title-row', {},
          h('button.btn', { onClick: () => openSettings(app) }, '設定'),
          h('button.btn', { onClick: () => openNotice() }, 'このデモについて'))),
      h('div.title-foot', {},
        h('div', {}, '※企画提案用の試作品です。作品・キャラクター・舞台はすべて仮のものです。'),
        app.debug ? h('div.debug', {}, 'デバッグモード') : null),
    );
  }

  mounted() {
    // 起動して最初にタイトルを出したときは、必ず立ち位置を表示する
    if (!noticeShown) {
      noticeShown = true;
      openNotice();
    }
  }
}
