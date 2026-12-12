// 会話シーン再生（ノベル形式）。scenes.json の lines を上から順に実行する。
//
// 1行の書式（どれか1つのキーを持つオブジェクト）:
//   {"bg": "town"}                                  背景を切り替え
//   {"show": "violetta", "pos": "left|center|right", "expr": "smile"}  立ち絵を出す
//   {"hide": "violetta"}                                立ち絵を消す（"all" で全員）
//   {"char": "violetta", "expr": "smile", "text": "…"}   セリフ（未表示なら自動で出す）
//   {"text": "…"}                                   ナレーション
//   {"choice": [{"text": "…", "goto": "label", "set": {"flag": true}}]}
//   {"label": "name"} / {"goto": "name"}            ジャンプ
//   {"set": {"flag": value}}                        フラグ設定
//   {"if": "flag", "is": value, "goto": "name"}     条件ジャンプ（is 省略時は真偽）
//   {"effect": "shake|flash"} / {"wait": 500} / {"end": true}
import { h, wait } from './dom.js';
import { portrait, setPortrait } from './portrait.js';
import { sceneVoiceId } from './voice.js';

const SPEEDS = { slow: 55, normal: 30, fast: 12, instant: 0 };

export class DialoguePlayer {
  constructor(app) {
    this.app = app;
  }

  get db() { return this.app.db; }
  get save() { return this.app.save; }

  /** シーンを再生し、終わったら resolve */
  async play(sceneId) {
    const scene = this.db.scene(sceneId);
    if (!scene) {
      console.warn('scene not found:', sceneId);
      return;
    }
    this.build();
    this.log = [];
    this.chars = new Map();
    this.skipping = false;
    const lines = scene.lines;
    const labels = new Map();
    lines.forEach((l, i) => l.label && labels.set(l.label, i));
    document.body.append(this.el);
    requestAnimationFrame(() => this.el.classList.add('show'));

    let pc = 0;
    let guard = 0;
    while (pc < lines.length && guard++ < 5000) {
      const l = lines[pc++];
      if (l.end) break;
      if (l.label) continue;
      if (l.goto && !l.choice && l.if === undefined) { pc = labels.get(l.goto) ?? lines.length; continue; }
      if (l.if !== undefined) {
        const v = this.save.flag(l.if);
        const ok = 'is' in l ? v === l.is : !!v;
        if (ok) pc = labels.get(l.goto) ?? lines.length;
        continue;
      }
      if (l.set) { this.save.setFlags(l.set); continue; }
      if (l.bg) { await this.setBg(l.bg); continue; }
      if (l.show) { this.show(l.show, l.pos, l.expr); continue; }
      if (l.hide) { this.hide(l.hide); continue; }
      if (l.wait) { if (!this.skipping) await wait(l.wait); continue; }
      if (l.effect) { this.doEffect(l.effect); continue; }
      if (l.choice) {
        const opt = await this.choose(l.choice);
        if (opt.set) this.save.setFlags(opt.set);
        this.log.push({ name: '▶', text: opt.text });
        if (opt.goto) pc = labels.get(opt.goto) ?? lines.length;
        continue;
      }
      if (l.text != null) {
        if (l.char) this.show(l.char, l.pos, l.expr, true);
        const voiceId = l.char || l.voice ? sceneVoiceId(sceneId, pc - 1, l) : null;
        await this.say(l.char, l.text, voiceId);
      }
    }
    this.app.voice.stop();
    this.save.markSeen(sceneId);
    this.el.classList.remove('show');
    await wait(250);
    this.el.remove();
  }

  build() {
    this.bg = h('div.dlg-bg');
    this.bg2 = h('div.dlg-bg.next');
    this.stage = h('div.dlg-stage');
    this.nameEl = h('div.dlg-name');
    this.textEl = h('div.dlg-text');
    this.box = h('div.dlg-box', {}, this.nameEl, this.textEl, h('div.dlg-next', {}, '▼'));
    this.choices = h('div.dlg-choices');
    const skipBtn = h('button.dlg-btn', { onClick: (e) => { e.stopPropagation(); this.skipping = true; this.advance?.(); } }, 'スキップ ≫');
    const logBtn = h('button.dlg-btn', { onClick: (e) => { e.stopPropagation(); this.showLog(); } }, 'ログ');
    this.controls = h('div.dlg-controls', {}, logBtn, skipBtn);
    this.el = h('div.dlg', {}, this.bg, this.bg2, this.stage, this.box, this.choices, this.controls);
    this.el.addEventListener('click', () => this.advance?.());
    this.bg.style.background = 'rgba(8,6,20,.55)';
  }

  async setBg(id) {
    const bg = this.db.background(id);
    if (!bg) return;
    // 画像があれば画像、読み込めなければ css のグラデーション（仮背景）
    const css = bg.image ? `center/cover no-repeat url("${bg.image}"), ${bg.css || '#000'}` : bg.css;
    this.bg2.style.background = css;
    this.bg2.classList.add('in');
    await wait(this.skipping ? 0 : 400);
    this.bg.style.background = css;
    this.bg2.classList.remove('in');
  }

  show(id, pos, expr, keep = false) {
    const ch = this.db.character(id);
    if (!ch) return;
    let c = this.chars.get(id);
    if (!c) {
      const el = h('div.dlg-char', {}, portrait(ch, expr || 'normal'));
      c = { el, pos: pos || this.freePos() };
      this.chars.set(id, c);
      this.stage.append(el);
      requestAnimationFrame(() => el.classList.add('in'));
    } else if (pos && !keep) {
      c.pos = pos;
    } else if (pos) {
      c.pos = pos;
    }
    c.el.dataset.pos = c.pos;
    if (expr) setPortrait(c.el.firstChild, ch, expr);
  }

  freePos() {
    const used = new Set([...this.chars.values()].map((c) => c.pos));
    return ['center', 'left', 'right'].find((p) => !used.has(p)) || 'center';
  }

  hide(id) {
    const ids = id === 'all' ? [...this.chars.keys()] : [id];
    for (const k of ids) {
      const c = this.chars.get(k);
      if (!c) continue;
      c.el.classList.remove('in');
      setTimeout(() => c.el.remove(), 300);
      this.chars.delete(k);
    }
  }

  doEffect(name) {
    if (this.skipping) return;
    this.el.classList.remove('fx-shake', 'fx-flash');
    void this.el.offsetWidth;
    this.el.classList.add('fx-' + name);
  }

  async say(charId, text, voiceId = null) {
    const ch = charId ? this.db.character(charId) : null;
    this.nameEl.textContent = ch ? ch.name : '';
    this.nameEl.style.display = ch ? '' : 'none';
    this.nameEl.style.background = ch?.color || '';
    this.box.classList.toggle('narration', !ch);
    for (const [id, c] of this.chars) c.el.classList.toggle('dim', !!charId && id !== charId);
    this.log.push({ name: ch?.name || '', text });

    if (this.skipping) this.app.voice.stop();
    else if (voiceId || charId) this.app.voice.play(voiceId, text, charId);
    const speed = SPEEDS[this.save.settings.textSpeed] ?? 30;
    this.textEl.textContent = '';
    this.box.classList.remove('done');
    let shown = 0;
    let full = false;
    await new Promise((resolve) => {
      let timer;
      const finish = () => {
        full = true;
        clearInterval(timer);
        this.textEl.textContent = text;
        this.box.classList.add('done');
      };
      this.advance = () => {
        if (!full) { finish(); if (this.skipping) setTimeout(() => this.advance(), 60); return; }
        this.advance = null;
        resolve();
      };
      if (this.skipping || !speed) {
        finish();
        if (this.skipping) setTimeout(() => this.advance?.(), 60);
        return;
      }
      timer = setInterval(() => {
        shown++;
        this.textEl.textContent = text.slice(0, shown);
        if (shown % 2 === 0 && !charId) this.app.sfx.play('text');
        if (shown >= text.length) finish();
      }, speed);
    });
  }

  choose(options) {
    this.skipping = false;
    return new Promise((resolve) => {
      this.advance = null;
      this.choices.innerHTML = '';
      for (const o of options) {
        this.choices.append(
          h('button.dlg-choice', {
            onClick: (e) => {
              e.stopPropagation();
              this.app.sfx.play('tap');
              this.choices.innerHTML = '';
              this.choices.classList.remove('show');
              resolve(o);
            },
          }, o.text),
        );
      }
      this.choices.classList.add('show');
    });
  }

  showLog() {
    const prev = this.advance;
    this.advance = null;
    const list = h('div.dlg-log-list', {}, this.log.map((l) => h('div.dlg-log-item', {}, l.name ? h('b', {}, l.name) : null, h('span', {}, l.text))));
    const panel = h('div.dlg-log', {
      onClick: (e) => {
        e.stopPropagation();
        panel.remove();
        this.advance = prev;
      },
    }, h('div.dlg-log-title', {}, 'ログ（タップで閉じる）'), list);
    this.el.append(panel);
    list.scrollTop = list.scrollHeight;
  }
}
