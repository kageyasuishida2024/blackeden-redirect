// レベルデータ（data/levels.json の1件）から盤面を組み立てる
//
// layout の文字:
//   .  ランダムなピース          #  穴（マスなし）
//   0-5 指定色のピース           f  霜(1層)  F 霜(2層)  G 霜(3層)
//   L  ロック付きランダムピース   I  お宝
//   H  横ライン  V 縦ライン  W ボム（色はランダム）  B レインボー
// jelly の文字:  1 ゼリー1層 / 2 ゼリー2層 / それ以外 なし
// exits の文字:  E お宝の回収口（省略時は各列の最下段）
import { Board, newPiece } from './board.js';
import { SP } from './constants.js';

export const DEFAULT_LAYOUT = Array(9).fill('.........');

export function buildBoard(level, rng) {
  const layout = level.layout || DEFAULT_LAYOUT;
  const rows = layout.length;
  const cols = Math.max(...layout.map((s) => s.length));
  const colors = level.colors || 5;
  const board = new Board(rows, cols);
  const randomCells = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const ch = layout[r][c] ?? '#';
      const x = board.get(r, c);
      switch (ch) {
        case '#': case ' ': x.playable = false; break;
        case 'f': x.frost = 1; break;
        case 'F': x.frost = 2; break;
        case 'G': x.frost = 3; break;
        case 'L': x.lock = 1; randomCells.push(x); break;
        case 'I': x.piece = newPiece(null, SP.I); break;
        case 'B': x.piece = newPiece(null, SP.B); break;
        case 'H': case 'V': case 'W':
          x.piece = newPiece(0, ch === 'H' ? SP.H : ch === 'V' ? SP.V : SP.W);
          randomCells.push(x);
          break;
        default:
          if (/[0-5]/.test(ch)) x.piece = newPiece(Math.min(+ch, colors - 1));
          else randomCells.push(x);
      }
      const j = level.jelly?.[r]?.[c];
      if (x.playable && (j === '1' || j === '2')) x.jelly = +j;
    }
  }
  board.refresh();

  // 回収口
  if (level.exits) {
    for (const x of board.list) x.exit = level.exits[x.r]?.[x.c] === 'E';
  } else {
    for (let c = 0; c < cols; c++) {
      for (let r = rows - 1; r >= 0; r--) {
        const x = board.play(r, c);
        if (x) { x.exit = true; break; }
      }
    }
  }

  // 初期配置：最初からマッチしていない & 手が存在する盤面になるまで再抽選
  for (let t = 0; t < 300; t++) {
    for (const x of randomCells) {
      if (x.piece) x.piece.color = null; else x.piece = newPiece(null);
    }
    for (const x of randomCells) {
      const bad = new Set();
      const same = (a, b) => a >= 0 && a === b;
      const l1 = board.matchColor(x.r, x.c - 1), l2 = board.matchColor(x.r, x.c - 2);
      const u1 = board.matchColor(x.r - 1, x.c), u2 = board.matchColor(x.r - 2, x.c);
      if (same(l1, l2)) bad.add(l1);
      if (same(u1, u2)) bad.add(u1);
      const opts = [];
      for (let k = 0; k < colors; k++) if (!bad.has(k)) opts.push(k);
      x.piece.color = rng.pick(opts.length ? opts : [rng.int(colors)]);
    }
    if (!board.findMatches().length && board.hasMove()) break;
  }
  return board;
}
