import { h } from '../ui/dom.js';
import { openModal, confirmModal } from '../ui/modal.js';

export async function openSettings(app) {
  const s = app.save.settings;
  const sound = h('input', { type: 'checkbox', checked: s.sound, onChange: (e) => app.save.setSetting('sound', e.target.checked) });
  const speed = h('select', { onChange: (e) => app.save.setSetting('textSpeed', e.target.value) },
    [['slow', 'おそい'], ['normal', 'ふつう'], ['fast', 'はやい'], ['instant', '一瞬']].map(([v, l]) => h('option', { value: v, selected: s.textSpeed === v }, l)));
  const voice = h('input', { type: 'checkbox', checked: s.voice, onChange: (e) => { app.save.setSetting('voice', e.target.checked); if (!e.target.checked) app.voice.stop(); } });
  const tts = h('input', { type: 'checkbox', checked: s.tts, onChange: (e) => app.save.setSetting('tts', e.target.checked) });
  const vol = h('input', { type: 'range', min: 0, max: 1, step: 0.1, value: s.voiceVolume ?? 1, onChange: (e) => app.save.setSetting('voiceVolume', +e.target.value) });
  const res = await openModal({
    title: '設定',
    body: [
      h('label.setting-row', {}, h('span', {}, '効果音'), sound),
      h('label.setting-row', {}, h('span', {}, '文字送り'), speed),
      h('label.setting-row', {}, h('span', {}, 'ボイス'), voice),
      h('label.setting-row', {}, h('span', {}, 'ボイス音量'), vol),
      h('label.setting-row', {}, h('span', {}, '仮ボイス（収録前は読み上げで代用）'), tts),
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
