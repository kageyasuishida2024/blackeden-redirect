import { h } from '../ui/dom.js';
import { pieceSvg } from '../ui/pieces.js';
import { openModal } from '../ui/modal.js';
import { openSettings } from './settings.js';

// このデモの立ち位置（タイトル画面・起動時に必ず表示）
export const PROPOSAL_NOTICE = [
  '本アプリは、株式会社一迅社様へ公式アプリ化をご提案するために制作した「提案用デモ」です。',
  '権利者様の許諾を得て制作・公開しているものではなく、公式のアプリではありません。',
  '作品名・キャラクター名・設定は提案内容の説明のためにのみ使用しています。台詞・シナリオは提案用の試作で、原作の文章ではありません。',
  'キャラクターの絵・ボイスは、ご許諾いただいた素材に差し替える前提の仮のもの（仮絵・仮読み上げ）です。',
  '一般公開・配布・販売は行いません。',
];
export const WORK_CREDIT = '原作：『ふつつかな悪女ではございますが ～雛宮蝶鼠とりかえ伝～』中村颯希（一迅社）';

let noticeShown = false;

export function openNotice() {
  return openModal({
    title: 'このデモについて',
    className: 'notice',
    body: [
      ...PROPOSAL_NOTICE.map((t) => h('p.notice-line', {}, t)),
      h('p.small', {}, WORK_CREDIT),
      h('p.small', {}, '権利表記・クレジットは、権利者様のご指示に従って正式に記載します。'),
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
      h('div.title-badge', {}, '公式アプリ企画　ご提案用デモ（非公式）'),
      h('div.title-logo', {},
        h('div.title-main', {}, 'ふつつかな悪女では', h('br'), 'ございますが'),
        h('div.title-sub', {}, '〜雛宮とりかえパズル〜（仮）'),
        h('div.title-note', {}, '玉をそろえて、雛宮を駆けめぐれ')),
      h('div.title-menu', {},
        h('button.btn.primary.big', { onClick: () => app.showMap() }, hasSave ? 'つづきから' : 'はじめる'),
        h('div.title-row', {},
          h('button.btn', { onClick: () => openSettings(app) }, '設定'),
          h('button.btn', { onClick: () => openNotice() }, 'このデモについて'))),
      h('div.title-foot', {},
        h('div', {}, '※株式会社一迅社様へのご提案用に制作した試作品です。公式のアプリではありません。'),
        h('div', {}, WORK_CREDIT),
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
