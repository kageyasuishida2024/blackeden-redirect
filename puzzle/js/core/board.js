// 盤面の純粋ロジック（DOMに依存しない）
// セル: { r, c, playable, piece, jelly, frost, lock, exit }
// ピース: { id, color, special, primed }
import { SP, isActive } from './constants.js';

let nextId = 1;
export function newPiece(color, special = null) {
  return { id: nextId++, color, special, primed: 0 };
}

export class Board {
  constructor(rows, cols) {
    this.rows = rows;
    this.cols = cols;
    this.cells = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        this.cells.push({ r, c, playable: true, piece: null, jelly: 0, frost: 0, lock: 0, exit: false });
      }
    }
    this.list = this.cells;
    /** 補充ピースを返す関数（列番号を受け取る） */
    this.spawner = () => newPiece(0);
  }

  /** playable の変更後に呼ぶ */
  refresh() {
    this.list = this.cells.filter((x) => x.playable);
  }

  get(r, c) {
    if (r < 0 || c < 0 || r >= this.rows || c >= this.cols) return null;
    return this.cells[r * this.cols + c];
  }

  /** プレイ可能なセルだけ返す */
  play(r, c) {
    const x = this.get(r, c);
    return x && x.playable ? x : null;
  }

  key(x) {
    return x.r * this.cols + x.c;
  }

  neighbors(x) {
    return [
      this.play(x.r - 1, x.c),
      this.play(x.r + 1, x.c),
      this.play(x.r, x.c - 1),
      this.play(x.r, x.c + 1),
    ].filter(Boolean);
  }

  /** マッチ判定用の色（マッチ不可なら -1） */
  matchColor(r, c) {
    const x = this.play(r, c);
    if (!x || x.frost || !x.piece) return -1;
    const p = x.piece;
    if (p.color == null || p.special === SP.B || p.special === SP.I || p.primed) return -1;
    return p.color;
  }

  canSwap(x) {
    return !!(x && x.playable && x.piece && !x.lock && !x.frost);
  }

  /** 入れ替えだけで発動する組み合わせか */
  isCombo(pa, pb) {
    if (!pa || !pb) return false;
    const a = pa.special, b = pb.special;
    if (a === SP.I || b === SP.I) return false;
    if (a === SP.B || b === SP.B) return true;
    return isActive(a) && isActive(b);
  }

  /**
   * 盤面上の全マッチを探し、つながったラインをグループ化して返す。
   * kind: 'bomb'(5直線) > 'wrapped'(L/T) > 'stripe'(4直線) > null(3)
   */
  findMatches() {
    const { rows, cols } = this;
    const runs = [];
    for (let r = 0; r < rows; r++) {
      let c = 0;
      while (c < cols) {
        const col = this.matchColor(r, c);
        if (col < 0) { c++; continue; }
        let e = c + 1;
        while (e < cols && this.matchColor(r, e) === col) e++;
        if (e - c >= 3) {
          const cells = [];
          for (let i = c; i < e; i++) cells.push(this.get(r, i));
          runs.push({ dir: 'h', color: col, cells });
        }
        c = e;
      }
    }
    for (let c = 0; c < cols; c++) {
      let r = 0;
      while (r < rows) {
        const col = this.matchColor(r, c);
        if (col < 0) { r++; continue; }
        let e = r + 1;
        while (e < rows && this.matchColor(e, c) === col) e++;
        if (e - r >= 3) {
          const cells = [];
          for (let i = r; i < e; i++) cells.push(this.get(i, c));
          runs.push({ dir: 'v', color: col, cells });
        }
        r = e;
      }
    }
    if (!runs.length) return [];

    // セルを共有するラインを union-find でまとめる
    const parent = runs.map((_, i) => i);
    const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const owner = new Map();
    runs.forEach((run, i) => {
      for (const x of run.cells) {
        const k = this.key(x);
        if (owner.has(k)) parent[find(i)] = find(owner.get(k));
        else owner.set(k, i);
      }
    });
    const map = new Map();
    runs.forEach((run, i) => {
      const root = find(i);
      if (!map.has(root)) map.set(root, { color: run.color, runs: [], cells: new Set() });
      const g = map.get(root);
      g.runs.push(run);
      run.cells.forEach((x) => g.cells.add(x));
    });

    return [...map.values()].map((g) => {
      const longest = g.runs.reduce((a, b) => (b.cells.length > a.cells.length ? b : a));
      const maxLen = longest.cells.length;
      const hasH = g.runs.some((r) => r.dir === 'h');
      const hasV = g.runs.some((r) => r.dir === 'v');
      let kind = null;
      if (maxLen >= 5) kind = 'bomb';
      else if (hasH && hasV) kind = 'wrapped';
      else if (maxLen === 4) kind = 'stripe';
      let cross = null;
      if (hasH && hasV) {
        const hs = new Set(g.runs.filter((r) => r.dir === 'h').flatMap((r) => r.cells));
        cross = g.runs.filter((r) => r.dir === 'v').flatMap((r) => r.cells).find((x) => hs.has(x)) || null;
      }
      const mid = longest.cells[Math.floor((longest.cells.length - 1) / 2)];
      return { color: g.color, runs: g.runs, cells: [...g.cells], maxLen, kind, cross, longest, mid };
    });
  }

  hasMatchAt(r, c) {
    const col = this.matchColor(r, c);
    if (col < 0) return false;
    let n = 1;
    for (let i = c - 1; this.matchColor(r, i) === col; i--) n++;
    for (let i = c + 1; this.matchColor(r, i) === col; i++) n++;
    if (n >= 3) return true;
    n = 1;
    for (let i = r - 1; this.matchColor(i, c) === col; i--) n++;
    for (let i = r + 1; this.matchColor(i, c) === col; i++) n++;
    return n >= 3;
  }

  /** 有効な手をすべて列挙（limit 件で打ち切り） */
  findMoves(limit = Infinity) {
    const moves = [];
    for (const a of this.list) {
      if (!this.canSwap(a)) continue;
      for (const [dr, dc] of [[0, 1], [1, 0]]) {
        const b = this.play(a.r + dr, a.c + dc);
        if (!this.canSwap(b)) continue;
        let ok = this.isCombo(a.piece, b.piece);
        if (!ok) {
          [a.piece, b.piece] = [b.piece, a.piece];
          ok = this.hasMatchAt(a.r, a.c) || this.hasMatchAt(b.r, b.c);
          [a.piece, b.piece] = [b.piece, a.piece];
        }
        if (ok) {
          moves.push([a, b]);
          if (moves.length >= limit) return moves;
        }
      }
    }
    return moves;
  }

  hasMove() {
    return this.findMoves(1).length > 0;
  }

  /**
   * 重力で落下させ、上から補充する。
   * 霜(frost)・ロック(lock)は落下をせき止める。穴(playable=false)は素通り。
   * せき止められた区画には斜め上から滑り込ませる。
   * @returns {{piece, c, fromR}[]} 新規に出現したピース（アニメ用の出現行つき）
   */
  settle() {
    const spawns = [];
    const stack = new Array(this.cols).fill(0);
    for (let guard = 0; guard < 2000; guard++) {
      let changed = false;
      for (let c = 0; c < this.cols; c++) {
        let seg = [];
        let fed = true;
        const flush = () => {
          if (seg.length && this._compact(seg, fed, c, spawns, stack)) changed = true;
          seg = [];
        };
        for (let r = 0; r < this.rows; r++) {
          const x = this.play(r, c);
          if (!x) continue;
          if (x.frost || x.lock) { flush(); fed = false; } else seg.push(x);
        }
        flush();
      }
      if (changed) continue;
      if (!this._diagonal()) break;
    }
    return spawns;
  }

  _compact(seg, fed, c, spawns, stack) {
    const pieces = [];
    for (const x of seg) if (x.piece) pieces.push(x.piece);
    const empty = seg.length - pieces.length;
    if (empty === 0) return false;
    let changed = false;
    for (let i = 0; i < seg.length; i++) {
      const want = i < empty ? null : pieces[i - empty];
      if (seg[i].piece !== want) { seg[i].piece = want; changed = true; }
    }
    if (fed) {
      for (let i = 0; i < empty; i++) {
        const p = this.spawner(c);
        seg[i].piece = p;
        spawns.push({ piece: p, c, fromR: seg[0].r - (empty - i) - stack[c] });
      }
      stack[c] += empty;
      changed = true;
    }
    return changed;
  }

  _diagonal() {
    for (let r = this.rows - 1; r > 0; r--) {
      for (let c = 0; c < this.cols; c++) {
        const x = this.play(r, c);
        if (!x || x.piece || x.frost || x.lock) continue;
        const dirs = (r + c) % 2 ? [-1, 1] : [1, -1];
        for (const dc of dirs) {
          const s = this.play(r - 1, c + dc);
          if (s && s.piece && !s.lock && !s.frost) {
            x.piece = s.piece;
            s.piece = null;
            return true;
          }
        }
      }
    }
    return false;
  }

  /** 通常ピースの色をシャッフル（特殊・ロック・お宝はそのまま） */
  shuffle(rng, colors) {
    const cells = this.list.filter((x) => x.piece && !x.lock && x.piece.special == null && x.piece.color != null);
    if (!cells.length) return false;
    for (let t = 0; t < 200; t++) {
      const cols = rng.shuffle(cells.map((x) => x.piece.color));
      cells.forEach((x, i) => (x.piece.color = cols[i]));
      if (!this.findMatches().length && this.hasMove()) return true;
    }
    for (let t = 0; t < 200; t++) {
      for (const x of cells) x.piece.color = rng.int(colors);
      if (!this.findMatches().length && this.hasMove()) return true;
    }
    return false;
  }

  countPieces(pred) {
    let n = 0;
    for (const x of this.list) if (x.piece && pred(x.piece, x)) n++;
    return n;
  }
}
