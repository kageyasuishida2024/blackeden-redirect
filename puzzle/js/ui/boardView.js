// 盤面の描画とアニメーション、スワイプ/タップ入力。
// Game から呼ばれる view フック（onSwap / onWave / onFall ...）を実装している。
import { h, wait } from './dom.js';
import { pieceSvg, PALETTE } from './pieces.js';

const SPEED = 1; // 全体のアニメ速度係数（大きいほど遅い）
const T = (ms) => ms * SPEED;

export class BoardView {
  /**
   * @param {HTMLElement} host
   * @param {import('../core/game.js').Game} game
   * @param {{onSwapRequest:(r1,c1,r2,c2)=>void, sfx?:any}} opts
   */
  constructor(host, game, opts) {
    this.host = host;
    this.game = game;
    this.board = game.board;
    this.opts = opts;
    this.sfx = opts.sfx;
    this.els = new Map(); // piece.id -> element
    this.cellEls = []; // overlay per cell
    this.enabled = false;
    this.selected = null;
    this.cs = 40;
    this.build();
  }

  build() {
    const b = this.board;
    this.el = h('div.board', { style: { '--rows': b.rows, '--cols': b.cols } });
    this.tiles = h('div.layer.tiles');
    this.piecesLayer = h('div.layer.pieces');
    this.overLayer = h('div.layer.overlays');
    this.fx = h('div.layer.fx');
    for (const x of b.cells) {
      if (!x.playable) { this.cellEls.push(null); continue; }
      const tile = h('div.tile', { class: (x.r + x.c) % 2 ? 'alt' : '' });
      const jelly = h('div.jelly');
      tile.append(jelly);
      if (x.exit && this.game.ingTarget) tile.append(h('div.exit'));
      const over = h('div.cover');
      this.tiles.append(tile);
      this.overLayer.append(over);
      this.cellEls.push({ tile, jelly, over });
    }
    this.el.append(this.tiles, this.piecesLayer, this.overLayer, this.fx);
    this.host.append(this.el);
    this.bindInput();
    this.ro = new ResizeObserver(() => this.layout());
    this.ro.observe(this.host);
    this.layout();
  }

  destroy() {
    this.ro?.disconnect();
    clearTimeout(this.hintTimer);
  }

  layout() {
    const b = this.board;
    const w = this.host.clientWidth, hgt = this.host.clientHeight;
    if (!w || !hgt) return;
    this.cs = Math.max(20, Math.floor(Math.min(w / b.cols, hgt / b.rows)));
    this.el.style.setProperty('--cs', this.cs + 'px');
    this.el.style.width = this.cs * b.cols + 'px';
    this.el.style.height = this.cs * b.rows + 'px';
    for (const x of b.cells) {
      const ce = this.cellEls[b.key(x)];
      if (!ce) continue;
      const t = this.tf(x.r, x.c);
      ce.tile.style.transform = t;
      ce.over.style.transform = t;
    }
    this.sync({ instant: true });
  }

  tf(r, c) {
    return `translate(${c * this.cs}px, ${r * this.cs}px)`;
  }

  // ---------- 状態の反映 ----------
  makePiece(p) {
    const el = h('div.piece');
    el.dataset.id = p.id;
    this.updateLook(el, p);
    return el;
  }

  updateLook(el, p) {
    const key = `${p.color}|${p.special}`;
    if (el._key !== key) {
      el._key = key;
      el.innerHTML = pieceSvg(p.color, p.special);
      el.className = 'piece' + (p.special ? ' sp-' + p.special : '') + (el.classList.contains('selected') ? ' selected' : '');
    }
    el.classList.toggle('primed', !!p.primed);
  }

  /** 盤面データと DOM を一致させる */
  sync({ spawns = [], dur = 0, fall = false, instant = false } = {}) {
    const b = this.board;
    const spawnMap = new Map(spawns.map((s) => [s.piece.id, s]));
    const seen = new Set();
    const moving = [];
    for (const x of b.list) {
      const p = x.piece;
      if (!p) continue;
      seen.add(p.id);
      let el = this.els.get(p.id);
      if (!el) {
        el = this.makePiece(p);
        const s = spawnMap.get(p.id);
        el.style.transition = 'none';
        if (s) {
          el._r = s.fromR;
          el._c = x.c;
          el.style.transform = this.tf(s.fromR, x.c);
        } else {
          el._r = x.r;
          el._c = x.c;
          el.style.transform = this.tf(x.r, x.c);
          if (!instant) el.classList.add('appear');
        }
        this.piecesLayer.append(el);
        this.els.set(p.id, el);
      }
      this.updateLook(el, p);
      if (el._r !== x.r || el._c !== x.c || instant) moving.push([el, x]);
    }
    for (const [id, el] of this.els) {
      if (!seen.has(id)) { el.remove(); this.els.delete(id); }
    }
    let maxDur = 0;
    if (moving.length) {
      void this.piecesLayer.offsetWidth; // 初期位置を確定させてからトランジション
      for (const [el, x] of moving) {
        let d = dur;
        if (fall) {
          const dist = Math.hypot(x.r - el._r, x.c - el._c);
          d = T(Math.min(520, 110 + dist * 55));
        }
        if (instant) d = 0;
        maxDur = Math.max(maxDur, d);
        el.style.transition = d ? `transform ${d}ms ${fall ? 'cubic-bezier(.55,0,.75,1.15)' : 'ease-out'}` : 'none';
        el.style.transform = this.tf(x.r, x.c);
        el._r = x.r;
        el._c = x.c;
      }
    }
    this.syncCells();
    return maxDur;
  }

  syncCells() {
    const b = this.board;
    for (const x of b.list) {
      const ce = this.cellEls[b.key(x)];
      ce.jelly.className = 'jelly' + (x.jelly ? ' j' + x.jelly : '');
      const cls = 'cover' + (x.frost ? ' frost f' + x.frost : '') + (x.lock ? ' lock' : '');
      if (ce.over.className !== cls) ce.over.className = cls;
    }
  }

  // ---------- Game からのフック ----------
  async onSwap() {
    this.sfx?.play('swap');
    this.sync({ dur: T(150) });
    await wait(T(160));
  }

  async onSwapBack() {
    this.sfx?.play('invalid');
    this.sync({ dur: T(150) });
    await wait(T(170));
  }

  async onFall(spawns) {
    const d = this.sync({ spawns, fall: true });
    if (d) await wait(d + 20);
  }

  async onTransform(cells) {
    this.sync();
    for (const x of cells) {
      const el = x.piece && this.els.get(x.piece.id);
      if (el) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
    }
    this.sfx?.play('special');
    await wait(T(cells.length > 3 ? 320 : 160));
  }

  async onShuffle() {
    this.piecesLayer.classList.add('shuffling');
    await wait(T(250));
    this.sync({ dur: T(200) });
    await wait(T(300));
    this.piecesLayer.classList.remove('shuffling');
  }

  async onBonus() {
    this.banner('ラストボーナス！');
    await wait(T(700));
  }

  async onWave(w) {
    const game = this.game;
    let delay = 200;
    for (const e of w.effects) {
      this.effect(e);
      if (e.type !== 'collect') delay = 300;
    }
    for (const r of w.removed) {
      const el = this.els.get(r.id);
      if (!el) continue;
      this.els.delete(r.id);
      el.classList.add('pop');
      setTimeout(() => el.remove(), T(300));
      if (r.color != null) this.sparks(r.r, r.c, PALETTE[r.color]?.base || '#fff');
    }
    for (const p of w.pops) this.scorePop(p);
    for (const j of w.jelly) this.flashCell(j.r, j.c, 'jelly-hit');
    for (const f of w.frost) this.flashCell(f.r, f.c, 'frost-hit');
    for (const l of w.locks) this.flashCell(l.r, l.c, 'lock-hit');
    if (w.removed.length) this.sfx?.play('pop', game.cascade);
    if (w.created.length) this.sfx?.play('special');
    await wait(T(delay));
    this.sync();
    if (w.created.length) await wait(T(120));
  }

  // ---------- エフェクト ----------
  effect(e) {
    const cs = this.cs, b = this.board;
    let el;
    switch (e.type) {
      case 'beam':
        el = h('div.fx-beam.' + e.dir);
        if (e.dir === 'h') Object.assign(el.style, { top: e.r * cs + 'px', left: 0, width: b.cols * cs + 'px', height: cs + 'px' });
        else Object.assign(el.style, { left: e.c * cs + 'px', top: 0, height: b.rows * cs + 'px', width: cs + 'px' });
        this.sfx?.play('beam');
        break;
      case 'blast': {
        const size = (e.radius * 2 + 1) * cs;
        el = h('div.fx-blast');
        Object.assign(el.style, { left: (e.c - e.radius) * cs + 'px', top: (e.r - e.radius) * cs + 'px', width: size + 'px', height: size + 'px' });
        this.sfx?.play('blast');
        this.shake();
        break;
      }
      case 'rainbow':
        el = h('div.fx-ring');
        Object.assign(el.style, { left: e.c * cs + 'px', top: e.r * cs + 'px', width: cs + 'px', height: cs + 'px' });
        for (const t of e.targets || []) {
          const s = h('div.fx-zap');
          Object.assign(s.style, { left: t.c * cs + 'px', top: t.r * cs + 'px', width: cs + 'px', height: cs + 'px' });
          this.fx.append(s);
          setTimeout(() => s.remove(), T(500));
        }
        this.sfx?.play('rainbow');
        break;
      case 'nova':
        el = h('div.fx-nova');
        this.shake();
        this.sfx?.play('rainbow');
        break;
      case 'collect':
        el = h('div.fx-ring.gold');
        Object.assign(el.style, { left: e.c * cs + 'px', top: e.r * cs + 'px', width: cs + 'px', height: cs + 'px' });
        this.sfx?.play('win');
        break;
      default:
        return;
    }
    this.fx.append(el);
    setTimeout(() => el.remove(), T(600));
  }

  sparks(r, c, color) {
    const cs = this.cs;
    for (let i = 0; i < 3; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = cs * (0.5 + Math.random() * 0.6);
      const s = h('div.spark', {
        style: {
          left: (c + 0.5) * cs + 'px', top: (r + 0.5) * cs + 'px', background: color,
          '--dx': Math.cos(a) * d + 'px', '--dy': Math.sin(a) * d + 'px',
        },
      });
      this.fx.append(s);
      setTimeout(() => s.remove(), T(450));
    }
  }

  scorePop({ r, c, value, color }) {
    const el = h('div.score-pop', { style: { left: (c + 0.5) * this.cs + 'px', top: (r + 0.5) * this.cs + 'px', color: PALETTE[color]?.light || '#fff' } }, value);
    this.fx.append(el);
    setTimeout(() => el.remove(), T(800));
  }

  flashCell(r, c, cls) {
    const ce = this.cellEls[this.board.key({ r, c })];
    if (!ce) return;
    const fx = h('div.cell-flash.' + cls);
    Object.assign(fx.style, { left: c * this.cs + 'px', top: r * this.cs + 'px', width: this.cs + 'px', height: this.cs + 'px' });
    this.fx.append(fx);
    setTimeout(() => fx.remove(), T(400));
  }

  shake() {
    this.el.classList.remove('shake');
    void this.el.offsetWidth;
    this.el.classList.add('shake');
  }

  banner(text) {
    const el = h('div.board-banner', {}, text);
    this.el.append(el);
    setTimeout(() => el.remove(), T(1400));
  }

  // ---------- ヒント ----------
  showHint(move) {
    this.clearHint();
    if (!move) return;
    this.hinted = move.map((x) => x.piece && this.els.get(x.piece.id)).filter(Boolean);
    const [a, b] = move;
    const dir = a.r === b.r ? 'h' : 'v';
    this.hinted.forEach((el, i) => el.classList.add('hint', `hint-${dir}${i}`));
  }

  clearHint() {
    for (const el of this.hinted || []) el.classList.remove('hint', 'hint-h0', 'hint-h1', 'hint-v0', 'hint-v1');
    this.hinted = null;
  }

  // ---------- 入力 ----------
  cellAt(clientX, clientY) {
    const rect = this.el.getBoundingClientRect();
    const c = Math.floor((clientX - rect.left) / this.cs);
    const r = Math.floor((clientY - rect.top) / this.cs);
    return this.board.play(r, c);
  }

  select(x) {
    if (this.selected?.piece) this.els.get(this.selected.piece.id)?.classList.remove('selected');
    this.selected = x && x.piece ? x : null;
    if (this.selected) this.els.get(x.piece.id)?.classList.add('selected');
  }

  request(a, b) {
    this.select(null);
    this.opts.onSwapRequest(a.r, a.c, b.r, b.c);
  }

  bindInput() {
    const el = this.el;
    el.addEventListener('pointerdown', (e) => {
      this.sfx?.unlock();
      if (!this.enabled) return;
      const x = this.cellAt(e.clientX, e.clientY);
      if (!x) return;
      this.drag = { x, sx: e.clientX, sy: e.clientY, moved: false };
      el.setPointerCapture?.(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      const d = this.drag;
      if (!d || d.moved || !this.enabled) return;
      const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < this.cs * 0.35) return;
      d.moved = true;
      const [dr, dc] = Math.abs(dx) > Math.abs(dy) ? [0, Math.sign(dx)] : [Math.sign(dy), 0];
      const t = this.board.play(d.x.r + dr, d.x.c + dc);
      if (t) this.request(d.x, t);
    });
    const end = () => {
      const d = this.drag;
      this.drag = null;
      if (!d || d.moved || !this.enabled) return;
      const x = d.x;
      const s = this.selected;
      if (s && s !== x && Math.abs(s.r - x.r) + Math.abs(s.c - x.c) === 1) this.request(s, x);
      else if (s === x) this.select(null);
      else { this.select(x); this.sfx?.play('tap'); }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', () => (this.drag = null));
  }
}

