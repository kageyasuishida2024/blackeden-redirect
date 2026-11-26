// 1レベル分のゲーム進行（入れ替え → 消去 → 落下 → 連鎖 → 勝敗判定）
// 描画は view（非同期メソッドを持つ任意のオブジェクト）に委譲する。
// view が無くても動くので Node 上でシミュレーション・テストできる。
//
// view のフック（すべて任意・async 可）:
//   onSwap(a, b) / onSwapBack(a, b) / onWave(wave) / onFall(spawns)
//   onTransform(cells) / onShuffle() / onBonus()
// onEvent(type, payload) で発火するイベント:
//   update, move, cascade, special, combo, shuffle, bonus, end
import { newPiece } from './board.js';
import { SP, SCORE, isStripe, isActive } from './constants.js';
import { buildBoard } from './level.js';
import { createRng } from './rng.js';

export class Game {
  constructor(level, opts = {}) {
    this.level = level;
    this.rng = opts.rng || createRng(level.seed);
    this.view = opts.view || {};
    this.onEvent = opts.onEvent || (() => {});
    this.colors = level.colors || 5;
    this.movesLeft = level.moves ?? 20;
    this.stars = level.stars || [1000, 3000, 5000];
    this.score = 0;
    this.cascade = 0;
    this.busy = false;
    this.ended = false;
    this.result = null;
    this.stats = {
      collected: new Array(6).fill(0),
      jelly: 0, frost: 0, lock: 0, ingredient: 0,
      specials: 0, maxCascade: 0, moves: 0,
    };
    this.ing = { ...{ maxOnBoard: 1, spawnEvery: 3 }, ...(level.ingredients || {}) };
    this.board = buildBoard(level, this.rng);
    this.board.spawner = (c) => this.spawn(c);
    this.ingSpawned = this.board.countPieces((p) => p.special === SP.I);
    this.movesSinceIng = 0;
    this.initGoals();
  }

  emit(type, payload = {}) {
    this.onEvent(type, payload, this);
  }

  async v(name, ...args) {
    const f = this.view[name];
    if (f) await f.apply(this.view, args);
  }

  // ---------- 目標 ----------
  initGoals() {
    const b = this.board;
    const goals = this.level.goals?.length ? this.level.goals : [{ type: 'score' }];
    this.goals = goals.map((g) => {
      const goal = { ...g, current: 0, target: g.count ?? 0 };
      if (g.type === 'score') goal.target = g.count ?? this.stars[0];
      if (g.type === 'jelly') goal.target = g.count ?? b.list.filter((x) => x.jelly > 0).length;
      if (g.type === 'frost') goal.target = g.count ?? b.list.filter((x) => x.frost > 0).length;
      if (g.type === 'lock') goal.target = g.count ?? b.list.filter((x) => x.lock > 0).length;
      return goal;
    });
    this.scoreOnly = this.goals.every((g) => g.type === 'score');
    this.ingTarget = this.goals.find((g) => g.type === 'ingredient')?.target ?? 0;
    this.updateGoals();
  }

  updateGoals() {
    for (const g of this.goals) {
      switch (g.type) {
        case 'score': g.current = this.score; break;
        case 'jelly': g.current = this.stats.jelly; break;
        case 'frost': g.current = this.stats.frost; break;
        case 'lock': g.current = this.stats.lock; break;
        case 'ingredient': g.current = this.stats.ingredient; break;
        case 'collect': g.current = this.stats.collected[g.color] ?? 0; break;
      }
      g.done = g.current >= g.target;
    }
  }

  goalsComplete() {
    const gs = this.goals.filter((g) => g.type !== 'score');
    return gs.length > 0 && gs.every((g) => g.current >= g.target);
  }

  starCount(score = this.score) {
    return this.stars.filter((s) => score >= s).length;
  }

  // ---------- 補充 ----------
  spawn() {
    if (this.ingTarget && this.ingSpawned < this.ingTarget && this.movesSinceIng >= this.ing.spawnEvery) {
      const onBoard = this.board.countPieces((p) => p.special === SP.I);
      if (onBoard < this.ing.maxOnBoard) {
        this.ingSpawned++;
        this.movesSinceIng = 0;
        return newPiece(null, SP.I);
      }
    }
    return newPiece(this.rng.int(this.colors));
  }

  // ---------- プレイヤー操作 ----------
  /** (r1,c1) のピースを (r2,c2) へ動かす。成立した手なら true */
  async trySwap(r1, c1, r2, c2) {
    if (this.busy || this.ended) return false;
    const b = this.board;
    const A = b.play(r1, c1), B = b.play(r2, c2);
    if (!A || !B || Math.abs(r1 - r2) + Math.abs(c1 - c2) !== 1) return false;
    if (!b.canSwap(A) || !b.canSwap(B)) return false;
    this.busy = true;
    try {
      [A.piece, B.piece] = [B.piece, A.piece];
      await this.v('onSwap', A, B);
      this.cascade = 1;
      this.stats.maxCascade = Math.max(this.stats.maxCascade, 1);
      let wave;
      if (b.isCombo(B.piece, A.piece)) {
        wave = await this.comboWave(B, A);
      } else {
        const groups = b.findMatches();
        if (!groups.length) {
          [A.piece, B.piece] = [B.piece, A.piece];
          await this.v('onSwapBack', A, B);
          this.emit('invalid');
          return false;
        }
        wave = this.runWave({ groups, moved: [B, A], swapDir: r1 === r2 ? 'h' : 'v' });
      }
      this.movesLeft--;
      this.movesSinceIng++;
      this.stats.moves++;
      this.emit('move', { movesLeft: this.movesLeft });
      await this.v('onWave', wave);
      this.emit('update');
      await this.resolve();
      await this.afterTurn();
      return true;
    } finally {
      this.busy = false;
    }
  }

  hint() {
    const moves = this.board.findMoves(40);
    return moves.length ? this.rng.pick(moves) : null;
  }

  /** 手数切れ後のコンティニュー */
  async continueWith(extraMoves = 5) {
    this.ended = false;
    this.result = null;
    this.movesLeft += extraMoves;
    this.emit('move', { movesLeft: this.movesLeft });
    await this.ensureMove();
  }

  // ---------- 消去処理 ----------
  newWave() {
    return { removed: [], created: [], effects: [], pops: [], jelly: [], frost: [], locks: [] };
  }

  /** 2つの特殊ピースの組み合わせ（B が動かした先＝中心） */
  async comboWave(B, A) {
    const b = this.board;
    const s1 = B.piece.special, s2 = A.piece.special;
    const wave = this.newWave();
    const hits = [];
    const skip = [];
    const rowsCols = (rs, cs) => {
      for (const r of rs) {
        if (r < 0 || r >= b.rows) continue;
        wave.effects.push({ type: 'beam', dir: 'h', r, c: B.c });
        for (let c = 0; c < b.cols; c++) hits.push(b.get(r, c));
      }
      for (const c of cs) {
        if (c < 0 || c >= b.cols) continue;
        wave.effects.push({ type: 'beam', dir: 'v', r: B.r, c });
        for (let r = 0; r < b.rows; r++) hits.push(b.get(r, c));
      }
    };

    if (s1 === SP.B && s2 === SP.B) {
      this.removeAt(B, wave);
      this.removeAt(A, wave);
      wave.effects.push({ type: 'nova', r: B.r, c: B.c });
      hits.push(...b.list);
      this.emit('combo', { type: 'bomb+bomb' });
    } else if (s1 === SP.B || s2 === SP.B) {
      const bombCell = s1 === SP.B ? B : A;
      const otherCell = s1 === SP.B ? A : B;
      const op = otherCell.piece;
      const color = op.color;
      this.removeAt(bombCell, wave);
      const targets = b.list.filter((x) => x.piece && !x.frost && x.piece.color === color && x.piece.special !== SP.I);
      if (isStripe(op.special) || op.special === SP.W) {
        for (const x of targets) {
          if (x.piece.special == null) x.piece.special = op.special === SP.W ? SP.W : this.rng.next() < 0.5 ? SP.H : SP.V;
        }
        await this.v('onTransform', targets);
        this.emit('combo', { type: op.special === SP.W ? 'bomb+wrapped' : 'bomb+stripe' });
      } else {
        this.emit('combo', { type: 'bomb' });
      }
      wave.effects.push({ type: 'rainbow', r: bombCell.r, c: bombCell.c, color, targets: targets.map((x) => ({ r: x.r, c: x.c })) });
      hits.push(...targets);
    } else {
      const stripes = [s1, s2].filter(isStripe).length;
      if (stripes === 2) {
        this.removeAt(B, wave);
        this.removeAt(A, wave);
        rowsCols([B.r], [B.c]);
        this.emit('combo', { type: 'stripe+stripe' });
      } else if (stripes === 1) {
        this.removeAt(B, wave);
        this.removeAt(A, wave);
        rowsCols([B.r - 1, B.r, B.r + 1], [B.c - 1, B.c, B.c + 1]);
        this.emit('combo', { type: 'stripe+wrapped' });
      } else {
        // ボム+ボム：5x5 を2回
        this.removeAt(A, wave);
        B.piece.primed = 2;
        skip.push(B);
        wave.effects.push({ type: 'blast', r: B.r, c: B.c, radius: 2 });
        hits.push(...this.area(B, 2).filter((x) => x !== B));
        this.emit('combo', { type: 'wrapped+wrapped' });
      }
    }
    return this.runWave({ hits, wave, skip });
  }

  area(center, radius) {
    const out = [];
    for (let r = center.r - radius; r <= center.r + radius; r++) {
      for (let c = center.c - radius; c <= center.c + radius; c++) {
        const x = this.board.play(r, c);
        if (x) out.push(x);
      }
    }
    return out;
  }

  /**
   * 1回分の消去（マッチ＋特殊効果の連鎖）を盤面に適用し、演出用データを返す。
   * groups: マッチグループ / hits: 直接ヒットさせるセル
   */
  runWave({ groups = [], hits = [], moved = null, swapDir = null, wave = null, skip = [] }) {
    const b = this.board;
    const w = wave || this.newWave();
    const mark = new Set(skip.map((x) => b.key(x)));
    const frostMark = new Set();
    const queue = [];
    const placements = [];

    for (const g of groups) {
      const base = g.kind === 'bomb' || g.kind === 'wrapped' ? SCORE.match5 : g.kind === 'stripe' ? SCORE.match4 : SCORE.match3;
      const pts = base * Math.max(1, this.cascade);
      this.score += pts;
      w.pops.push({ r: g.mid.r, c: g.mid.c, value: pts, color: g.color });
      if (g.kind) {
        let pos = moved ? moved.find((m) => g.cells.includes(m)) : null;
        let special;
        if (g.kind === 'bomb') special = SP.B;
        else if (g.kind === 'wrapped') special = SP.W;
        else if (pos) special = swapDir === 'h' ? SP.H : SP.V;
        else special = g.longest.dir === 'h' ? SP.V : SP.H;
        if (!pos) pos = g.kind === 'wrapped' ? g.cross : g.mid;
        placements.push({ cell: pos, color: special === SP.B ? null : g.color, special, group: g });
        this.emit('special', { kind: g.kind });
      }
      for (const x of g.cells) {
        queue.push({ x, src: 'match' });
        for (const n of b.neighbors(x)) if (n.frost) this.damageFrost(n, w, frostMark);
      }
    }
    for (const x of hits) queue.push({ x, src: 'effect' });
    while (queue.length) this.hit(queue.shift(), w, queue, mark, frostMark);

    for (const p of placements) {
      let cell = p.cell;
      if (cell.piece || cell.frost) cell = p.group.cells.find((x) => !x.piece && !x.frost);
      if (!cell) continue;
      const piece = newPiece(p.color, p.special);
      cell.piece = piece;
      w.created.push({ piece, r: cell.r, c: cell.c });
      this.stats.specials++;
    }
    this.updateGoals();
    return w;
  }

  hit({ x, src }, w, queue, mark, frostMark) {
    const k = this.board.key(x);
    if (mark.has(k)) return;
    mark.add(k);
    if (!x.playable) return;
    if (x.frost) { this.damageFrost(x, w, frostMark); return; }
    if (x.lock) {
      x.lock = 0;
      this.stats.lock++;
      this.score += SCORE.lock;
      w.locks.push({ r: x.r, c: x.c });
      if (src !== 'match') return;
    }
    const p = x.piece;
    if (!p || p.special === SP.I) return;
    if ((isActive(p.special) || p.primed) && this.activate(x, p, w, queue)) return;
    this.removeAt(x, w);
    if (src === 'effect') this.score += SCORE.effectPiece;
  }

  /** 特殊ピースの発動。ピースを盤面に残す場合 true */
  activate(x, p, w, queue) {
    const b = this.board;
    const push = (cell) => cell && queue.push({ x: cell, src: 'effect' });
    if (p.primed) {
      const radius = p.primed;
      p.primed = 0;
      w.effects.push({ type: 'blast', r: x.r, c: x.c, radius });
      this.area(x, radius).forEach(push);
      return false;
    }
    switch (p.special) {
      case SP.H:
        w.effects.push({ type: 'beam', dir: 'h', r: x.r, c: x.c });
        for (let c = 0; c < b.cols; c++) push(b.get(x.r, c));
        return false;
      case SP.V:
        w.effects.push({ type: 'beam', dir: 'v', r: x.r, c: x.c });
        for (let r = 0; r < b.rows; r++) push(b.get(r, x.c));
        return false;
      case SP.W:
        // 1回目の爆発。ピースは残り、落下後にもう一度爆発する
        w.effects.push({ type: 'blast', r: x.r, c: x.c, radius: 1 });
        this.area(x, 1).filter((y) => y !== x).forEach(push);
        p.primed = 1;
        return true;
      case SP.B: {
        const color = this.mostCommonColor();
        const targets = b.list.filter((y) => y.piece && !y.frost && y.piece.color === color && y.piece.special !== SP.I);
        w.effects.push({ type: 'rainbow', r: x.r, c: x.c, color, targets: targets.map((y) => ({ r: y.r, c: y.c })) });
        targets.forEach(push);
        return false;
      }
    }
    return false;
  }

  removeAt(x, w) {
    const p = x.piece;
    if (!p) return;
    x.piece = null;
    w.removed.push({ id: p.id, r: x.r, c: x.c, color: p.color, special: p.special });
    if (p.color != null && p.special !== SP.B && p.special !== SP.I) this.stats.collected[p.color] = (this.stats.collected[p.color] || 0) + 1;
    if (x.jelly > 0) {
      x.jelly--;
      this.score += SCORE.jelly;
      w.jelly.push({ r: x.r, c: x.c, left: x.jelly });
      if (x.jelly === 0) this.stats.jelly++;
    }
  }

  damageFrost(x, w, frostMark) {
    const k = this.board.key(x);
    if (frostMark.has(k)) return;
    frostMark.add(k);
    x.frost--;
    this.score += SCORE.frost;
    w.frost.push({ r: x.r, c: x.c, left: x.frost });
    if (x.frost === 0) this.stats.frost++;
  }

  mostCommonColor() {
    const counts = new Array(this.colors).fill(0);
    for (const x of this.board.list) {
      const p = x.piece;
      if (p && !x.frost && p.color != null && p.special !== SP.B && p.special !== SP.I) counts[p.color]++;
    }
    const max = Math.max(...counts);
    const best = counts.map((n, i) => (n === max ? i : -1)).filter((i) => i >= 0);
    return this.rng.pick(best);
  }

  // ---------- 落下・連鎖 ----------
  async settle() {
    for (let i = 0; i < 30; i++) {
      const spawns = this.board.settle();
      await this.v('onFall', spawns);
      const exits = this.board.list.filter((x) => x.exit && x.piece?.special === SP.I);
      if (!exits.length) break;
      const w = this.newWave();
      for (const x of exits) {
        this.removeAt(x, w);
        this.stats.ingredient++;
        this.score += SCORE.ingredient;
        w.pops.push({ r: x.r, c: x.c, value: SCORE.ingredient });
        w.effects.push({ type: 'collect', r: x.r, c: x.c });
      }
      this.updateGoals();
      await this.v('onWave', w);
      this.emit('update');
    }
  }

  async resolve() {
    for (let guard = 0; guard < 300; guard++) {
      await this.settle();
      const primed = this.board.list.filter((x) => x.piece?.primed);
      if (primed.length) {
        const w = this.runWave({ hits: primed });
        await this.v('onWave', w);
        this.emit('update');
        continue;
      }
      const groups = this.board.findMatches();
      if (!groups.length) break;
      this.cascade++;
      this.stats.maxCascade = Math.max(this.stats.maxCascade, this.cascade);
      const w = this.runWave({ groups });
      this.emit('cascade', { count: this.cascade });
      await this.v('onWave', w);
      this.emit('update');
    }
  }

  async ensureMove() {
    if (this.board.hasMove()) return;
    this.emit('shuffle');
    this.board.shuffle(this.rng, this.colors);
    await this.v('onShuffle');
  }

  // ---------- 勝敗 ----------
  async afterTurn() {
    this.updateGoals();
    if (this.goalsComplete()) return this.finish(true);
    if (this.movesLeft <= 0) {
      return this.finish(this.scoreOnly && this.score >= this.stars[0]);
    }
    await this.ensureMove();
  }

  async finish(win) {
    this.ended = true;
    if (win) {
      await this.bonus();
      this.updateGoals();
    }
    this.result = {
      win,
      score: this.score,
      stars: win ? Math.max(1, this.starCount()) : 0,
      reason: win ? null : 'moves',
      stats: this.stats,
    };
    this.emit('end', this.result);
  }

  /** クリア時ボーナス：残り手数ぶんラインピースを作り、盤上の特殊ピースを全部発動 */
  async bonus() {
    if (this.movesLeft <= 0 && !this.board.list.some((x) => isActive(x.piece?.special))) return;
    this.emit('bonus', { moves: this.movesLeft });
    await this.v('onBonus');
    while (this.movesLeft > 0) {
      const cands = this.board.list.filter((x) => x.piece && x.piece.color != null && x.piece.special == null && !x.lock);
      if (!cands.length) break;
      const x = this.rng.pick(cands);
      x.piece.special = this.rng.next() < 0.5 ? SP.H : SP.V;
      this.movesLeft--;
      this.emit('move', { movesLeft: this.movesLeft });
      await this.v('onTransform', [x]);
    }
    for (let g = 0; g < 60; g++) {
      const sp = this.board.list.filter((x) => x.piece && (isActive(x.piece.special) || x.piece.primed));
      if (!sp.length) break;
      this.cascade = 1;
      const w = this.runWave({ hits: [sp[0]] });
      await this.v('onWave', w);
      this.emit('update');
      await this.resolve();
    }
  }
}
