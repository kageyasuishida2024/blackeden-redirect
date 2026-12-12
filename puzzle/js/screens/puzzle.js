// パズル画面：HUD・盤面・パートナーキャラ・レベルイベント
import { Game } from '../core/game.js';
import { BoardView } from '../ui/boardView.js';
import { h, wait, formatNum, starsText } from '../ui/dom.js';
import { goalIconSvg } from '../ui/pieces.js';
import { portrait, setPortrait } from '../ui/portrait.js';
import { openModal } from '../ui/modal.js';
import { reactionVoiceId, eventVoiceId } from '../ui/voice.js';

const HINT_DELAY = 6000;
const CONTINUE_MOVES = 5;

export class PuzzleScreen {
  /**
   * @param {*} app
   * @param {object} level  levels.json の1件
   * @param {(result, action:'next'|'retry'|'map') => void} onEnd
   */
  constructor(app, level, onEnd) {
    this.app = app;
    this.level = level;
    this.onEnd = onEnd;
    this.fired = new Set();
    this.partnerId = level.partner;
    this.partner = app.db.character(level.partner);
    this.lastReaction = 0;

    this.movesEl = h('div.hud-value');
    this.scoreEl = h('div.hud-score-value');
    this.barFill = h('div.bar-fill');
    this.bar = h('div.bar', {}, this.barFill);
    this.goalsEl = h('div.hud-goals');
    this.boardHost = h('div.board-host');
    this.bubble = h('div.bubble');
    this.partnerEl = this.partner ? portrait(this.partner, 'normal') : null;

    this.el = h('div.screen.puzzle-screen',
      h('header.hud', {},
        h('div.hud-box.hud-moves', {}, h('div.hud-label', {}, '手数'), this.movesEl),
        h('div.hud-box.hud-score', {},
          h('div.hud-label', {}, `${level.id}  ${level.name || ''}`),
          this.scoreEl, this.bar),
        h('button.icon-btn.pause', { onClick: () => this.pause(), 'aria-label': 'ポーズ' }, 'Ⅱ')),
      this.goalsEl,
      this.boardHost,
      h('footer.partner', {}, this.partnerEl ? h('div.partner-face', {}, this.partnerEl) : null, this.bubble),
    );
  }

  mounted() {
    this.start();
  }

  destroy() {
    clearTimeout(this.hintTimer);
    clearTimeout(this.bubbleTimer);
    this.view?.destroy();
  }

  start() {
    this.boardHost.innerHTML = '';
    this.fired.clear();
    this.game = new Game(this.level, { onEvent: (t, p) => this.onGameEvent(t, p) });
    this.view = new BoardView(this.boardHost, this.game, {
      sfx: this.app.sfx,
      onSwapRequest: (...a) => this.handleSwap(...a),
    });
    this.game.view = this.view;
    this.buildGoals();
    this.buildBar();
    this.updateHud();
    this.app.save.recordPlay(this.level.id);
    this.react('start');
    this.runEvents('start').then(() => this.enable());
  }

  enable() {
    if (this.game.ended) return;
    this.view.enabled = true;
    this.scheduleHint();
  }

  scheduleHint() {
    clearTimeout(this.hintTimer);
    this.hintTimer = setTimeout(() => {
      if (this.view.enabled && !this.game.busy) this.view.showHint(this.game.hint());
    }, HINT_DELAY);
  }

  async handleSwap(r1, c1, r2, c2) {
    if (this.game.busy || this.game.ended || !this.view.enabled) return;
    this.view.enabled = false;
    this.view.clearHint();
    clearTimeout(this.hintTimer);
    const ok = await this.game.trySwap(r1, c1, r2, c2);
    if (ok) await this.runEvents('turn');
    if (this.game.ended) return this.handleEnd();
    this.enable();
  }

  // ---------- HUD ----------
  buildGoals() {
    this.goalEls = this.game.goals.map((g) => {
      const count = h('span.goal-count');
      const el = h('div.goal', {}, h('span.goal-icon', { html: goalIconSvg(g) }), count);
      el._count = count;
      return el;
    });
    this.goalsEl.replaceChildren(...this.goalEls);
  }

  buildBar() {
    const s = this.game.stars;
    this.barMax = s[2] * 1.12;
    this.bar.querySelectorAll('.bar-star').forEach((e) => e.remove());
    this.barStars = s.map((v) => {
      const st = h('div.bar-star', { style: { left: (v / this.barMax) * 100 + '%' } }, '★');
      this.bar.append(st);
      return st;
    });
  }

  updateHud() {
    const g = this.game;
    this.movesEl.textContent = g.movesLeft;
    this.movesEl.classList.toggle('low', g.movesLeft <= 5);
    this.scoreEl.textContent = formatNum(g.score);
    this.barFill.style.width = Math.min(100, (g.score / this.barMax) * 100) + '%';
    this.barStars.forEach((el, i) => el.classList.toggle('on', g.score >= g.stars[i]));
    g.goals.forEach((goal, i) => {
      const el = this.goalEls[i];
      const left = Math.max(0, goal.target - goal.current);
      el._count.textContent = goal.type === 'score' ? formatNum(goal.target) : left || '✓';
      el.classList.toggle('done', goal.type !== 'score' && left === 0);
    });
  }

  onGameEvent(type, p) {
    switch (type) {
      case 'update':
      case 'move':
        this.updateHud();
        if (type === 'move' && p.movesLeft === 5 && !this.game.ended) this.react('low', 'sad');
        break;
      case 'cascade':
        if (p.count >= 7) this.react('amazing', 'surprised', true);
        else if (p.count >= 5) this.react('great', 'smile', true);
        else if (p.count >= 3) this.react('good', 'smile');
        if (p.count >= 3) this.view?.banner(['', '', '', 'いいね！', 'すごい！', 'すばらしい！', '最高！'][p.count] || '神連鎖！！');
        break;
      case 'special':
        this.react('special', 'smile');
        break;
      case 'combo':
        this.react('combo', 'surprised', true);
        break;
      case 'shuffle':
        this.view?.banner('シャッフル！');
        break;
    }
  }

  // ---------- パートナー ----------
  react(kind, expr = null, force = false) {
    const ch = this.partner;
    if (!ch) return;
    const now = Date.now();
    if (!force && now - this.lastReaction < 2500) return;
    const list = ch.reactions?.[kind];
    if (!list?.length) return;
    this.lastReaction = now;
    const i = Math.floor(Math.random() * list.length);
    const owner = ch.reactionsOf || ch.id;
    this.say(list[i], expr, null, reactionVoiceId(owner, kind, i));
  }

  say(text, expr = null, charId = null, voiceId = null) {
    const ch = charId ? this.app.db.character(charId) : this.partner;
    if (!ch) return;
    this.app.voice.play(voiceId, text, ch.id);
    if (this.partnerEl) setPortrait(this.partnerEl, ch, expr || 'normal');
    this.bubble.innerHTML = '';
    this.bubble.append(h('b', {}, ch.short || ch.name), h('span', {}, text));
    this.bubble.classList.remove('show');
    void this.bubble.offsetWidth;
    this.bubble.classList.add('show');
    clearTimeout(this.bubbleTimer);
    this.bubbleTimer = setTimeout(() => {
      this.bubble.classList.remove('show');
      if (this.partnerEl && this.partner) setPortrait(this.partnerEl, this.partner, 'normal');
    }, 3200);
  }

  // ---------- レベルイベント（levels.json の events） ----------
  async runEvents(phase) {
    const events = this.level.events || [];
    const g = this.game;
    for (let i = 0; i < events.length; i++) {
      const e = events[i];
      if (this.fired.has(i)) continue;
      let hit = false;
      if (phase === 'start') hit = e.on === 'start';
      else if (phase === 'turn') {
        hit = (e.on === 'moves' && g.movesLeft <= e.value)
          || (e.on === 'score' && g.score >= e.value)
          || (e.on === 'turn' && g.stats.moves >= e.value);
      } else hit = e.on === phase;
      if (!hit) continue;
      this.fired.add(i);
      // 会話シーンは初回のみ（"always": true で毎回）
      if (e.scene && (e.always || !this.app.save.hasSeen(e.scene))) await this.app.dialogue.play(e.scene);
      if (e.say) this.say(e.say.text, e.say.expr, e.say.char, eventVoiceId(this.level.id, i, e.say));
    }
  }

  // ---------- ポーズ・結果 ----------
  async pause() {
    if (this.game.busy || this.game.ended) return;
    this.view.enabled = false;
    const v = await openModal({
      title: 'ポーズ',
      body: [h('p', {}, `${this.level.id} ${this.level.name || ''}`)],
      buttons: [
        { label: 'マップへ', value: 'map' },
        { label: 'やり直す', value: 'retry' },
        { label: '再開', value: 'resume', primary: true },
      ],
    });
    if (v === 'resume') return this.enable();
    this.onEnd({ win: false, score: this.game.score, stars: 0, aborted: true }, v);
  }

  async handleEnd() {
    const g = this.game;
    const r = g.result;
    clearTimeout(this.hintTimer);
    if (!r.win) {
      this.react('lose', 'sad', true);
      this.app.sfx.play('lose');
      const v = await openModal({
        title: '手数切れ…',
        className: 'result lose',
        body: [
          h('div.result-goals', {}, g.goals.filter((x) => x.type !== 'score').map((x) =>
            h('div.goal', { class: x.done ? 'done' : '' }, h('span.goal-icon', { html: goalIconSvg(x) }), h('span.goal-count', {}, Math.max(0, x.target - x.current) || '✓')))),
          h('p', {}, `スコア ${formatNum(r.score)}`),
          h('p.small', {}, `あと${CONTINUE_MOVES}手あれば…？`),
        ],
        buttons: [
          { label: 'マップ', value: 'map' },
          { label: 'リトライ', value: 'retry' },
          { label: `+${CONTINUE_MOVES}手で続ける`, value: 'continue', primary: true },
        ],
      });
      if (v === 'continue') {
        await g.continueWith(CONTINUE_MOVES);
        this.updateHud();
        return this.enable();
      }
      await this.runEvents('lose');
      this.app.save.recordResult(this.level.id, r);
      return this.onEnd(r, v);
    }

    this.react('win', 'smile', true);
    this.app.sfx.play('win');
    await this.runEvents('win');
    await wait(400);
    const rec = this.app.save.recordResult(this.level.id, r);
    const starEls = [0, 1, 2].map((i) => h('span.result-star', {}, '★'));
    const p = openModal({
      title: 'クリア！',
      className: 'result win',
      body: [
        h('div.result-stars', {}, starEls),
        h('div.result-score', {}, formatNum(r.score)),
        rec.newBest ? h('div.badge', {}, 'ハイスコア更新！') : null,
        h('p.small', {}, `最大連鎖 ${r.stats.maxCascade}  /  特別なガラス ${r.stats.specials}個  /  ベスト ${starsText(this.app.save.stars(this.level.id))}`),
      ],
      buttons: [
        { label: 'マップ', value: 'map' },
        { label: 'もう一度', value: 'retry' },
        { label: 'つぎへ', value: 'next', primary: true },
      ],
    });
    for (let i = 0; i < r.stars; i++) {
      await wait(350);
      starEls[i].classList.add('on');
      this.app.sfx.play('star', i);
    }
    const v = await p;
    this.onEnd({ ...r, firstClear: rec.firstClear }, v);
  }
}
