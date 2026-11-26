import { h, wait } from './dom.js';

/**
 * モーダルを開く。buttons: [{label, value, primary}]
 * 押されたボタンの value で resolve する。
 */
export function openModal({ title, body = [], buttons = [{ label: 'OK', value: true, primary: true }], className = '' }) {
  return new Promise((resolve) => {
    const close = async (v) => {
      panel.classList.remove('show');
      await wait(180);
      wrap.remove();
      resolve(v);
    };
    const panel = h('div.modal', { class: className },
      title ? h('div.modal-title', {}, title) : null,
      h('div.modal-body', {}, body),
      h('div.modal-buttons', {}, buttons.map((b) =>
        h('button.btn', { class: b.primary ? 'primary' : b.danger ? 'danger' : '', onClick: () => close(b.value) }, b.label))),
    );
    const wrap = h('div.modal-wrap', {}, panel);
    document.body.append(wrap);
    requestAnimationFrame(() => panel.classList.add('show'));
  });
}

export function confirmModal(title, text, ok = 'はい', cancel = 'いいえ') {
  return openModal({
    title,
    body: [h('p', {}, text)],
    buttons: [{ label: cancel, value: false }, { label: ok, value: true, primary: true }],
  });
}
