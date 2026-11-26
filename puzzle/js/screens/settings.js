import { h } from '../ui/dom.js';
import { openModal, confirmModal } from '../ui/modal.js';

export async function openSettings(app) {
  const s = app.save.settings;
  const sound = h('input', { type: 'checkbox', checked: s.sound, onChange: (e) => app.save.setSetting('sound', e.target.checked) });
  const speed = h('select', { onChange: (e) => app.save.setSetting('textSpeed', e.target.value) },
    [['slow', 'おそい'], ['normal', 'ふつう'], ['fast', 'はやい'], ['instant', '一瞬']].map(([v, l]) => h('option', { value: v, selected: s.textSpeed === v }, l)));
  const res = await openModal({
    title: '設定',
    body: [
      h('label.setting-row', {}, h('span', {}, '効果音'), sound),
      h('label.setting-row', {}, h('span', {}, '文字送り'), speed),
      h('p.small', {}, `獲得★ ${app.save.totalStars()}`),
    ],
    buttons: [
      { label: 'データ消去', value: 'reset', danger: true },
      { label: '閉じる', value: 'close', primary: true },
    ],
  });
  if (res === 'reset' && (await confirmModal('データ消去', 'セーブデータをすべて消去します。よろしいですか？', '消去する', 'やめる'))) {
    app.save.reset();
    app.showTitle();
  }
}
