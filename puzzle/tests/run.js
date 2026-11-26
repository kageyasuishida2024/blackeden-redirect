// コアロジックのテスト：node tests/run.js
import { readFileSync } from 'node:fs';
import { Board, newPiece } from '../js/core/board.js';
import { Game } from '../js/core/game.js';
import { SP } from '../js/core/constants.js';
import { createRng } from '../js/core/rng.js';

let failed = 0, passed = 0;
function test(name, fn) {
  return Promise.resolve().then(fn).then(() => { passed++; console.log('  ok  ' + name); })
    .catch((e) => { failed++; console.log('  NG  ' + name + '\n      ' + (e.stack || e)); });
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }

/** 文字列から盤面を作る（数字=色, H/V/W=特殊(色は直前指定不可→0), B=レインボー, x=空） */
function boardFrom(rows) {
  const b = new Board(rows.length, rows[0].length);
  rows.forEach((s, r) => [...s].forEach((ch, c) => {
    const x = b.get(r, c);
    if (ch === '#') x.playable = false;
    else if (ch === 'x') x.piece = null;
    else if (ch === 'B') x.piece = newPiece(null, SP.B);
    else x.piece = newPiece(+ch);
  }));
  b.refresh();
  let n = 0;
  b.spawner = () => newPiece(10 + (n++ % 2)); // 補充はマッチしない色
  return b;
}

function gameFrom(rows, extra = {}) {
  const level = { id: 't', moves: 10, colors: 6, stars: [1, 2, 3], layout: rows, ...extra };
  const g = new Game(level, { rng: createRng(1) });
  // buildBoard はランダムセルだけ再抽選する。数字指定は固定なのでそのまま。
  let n = 0;
  g.board.spawner = () => newPiece(20 + (n++ % 3)); // 盤上の色と絶対にマッチしない色で補充
  return g;
}

console.log('board');
await test('3マッチ検出', () => {
  const b = boardFrom(['1112', '2321', '3132']);
  const g = b.findMatches();
  assert(g.length === 1 && g[0].cells.length === 3 && g[0].kind === null);
});
await test('4直線 → stripe', () => {
  const g = boardFrom(['11112', '23232']).findMatches();
  assert(g[0].kind === 'stripe', g[0].kind);
});
await test('5直線 → bomb', () => {
  const g = boardFrom(['11111', '23232']).findMatches();
  assert(g[0].kind === 'bomb');
});
await test('L字 → wrapped', () => {
  const g = boardFrom(['1232', '1323', '1112']).findMatches();
  assert(g.length === 1 && g[0].kind === 'wrapped' && g[0].cells.length === 5, JSON.stringify(g.map(x => x.kind)));
  assert(g[0].cross.r === 2 && g[0].cross.c === 0);
});
await test('穴でマッチが途切れる', () => {
  assert(boardFrom(['11#1', '2323']).findMatches().length === 0);
});
await test('有効手の検出', () => {
  const b = boardFrom(['1213', '3134', '5656']);
  const m = b.findMoves();
  assert(m.length >= 1);
});
await test('落下と補充', () => {
  const b = boardFrom(['12', 'x3', 'x4']);
  const sp = b.settle();
  assert(b.get(2, 0).piece.color === 1 && sp.length === 2 && b.list.every(x => x.piece));
});
await test('霜で落下がせき止められ、斜めから補充', () => {
  const b = boardFrom(['123', '4x5', 'x6x']);
  b.get(1, 1).frost = 1;
  b.settle();
  assert(b.list.filter(x => !x.frost).every(x => x.piece), 'all filled');
});

console.log('game');
await test('入れ替えで3つ消えて手数が減る', async () => {
  const g = gameFrom(['1214', '3156', '4565']);
  const ok = await g.trySwap(1, 1, 0, 1);
  assert(ok && g.movesLeft === 9 && g.stats.collected[1] === 3 && g.score === 60);
});
await test('4直線でラインピースが動かした位置にできる', async () => {
  const g = gameFrom(['11214', '34156', '45652']);
  await g.trySwap(1, 2, 0, 2);
  const p = g.board.get(0, 2).piece;
  assert(p.special === SP.V && p.color === 1, JSON.stringify(p));
});
await test('ライン+ライン で十字消し', async () => {
  const g = gameFrom(['1234', '2341', '3412', '4123']);
  const b = g.board;
  b.get(1, 1).piece.special = SP.H;
  b.get(1, 2).piece.special = SP.V;
  const before = g.score;
  const ok = await g.trySwap(1, 1, 1, 2);
  assert(ok, 'swap ok');
  assert(g.movesLeft === 9);
  assert(g.score > before);
});
await test('レインボー+通常色 で同色全消し', async () => {
  const g = gameFrom(['1234', '2341', '3412', '4123']);
  const b = g.board;
  b.get(0, 0).piece = newPiece(null, SP.B);
  const ok = await g.trySwap(0, 0, 0, 1); // 色2と
  assert(ok);
  assert(g.stats.collected[2] === 4, 'collected ' + g.stats.collected[2]);
});
await test('無効な入れ替えは元に戻る', async () => {
  const g = gameFrom(['1234', '2341', '3412', '4123']);
  const id = g.board.get(0, 0).piece.id;
  const ok = await g.trySwap(0, 0, 0, 1);
  assert(!ok && g.board.get(0, 0).piece.id === id && g.movesLeft === 10);
});
await test('ゼリー目標でクリア', async () => {
  const g = gameFrom(['1214', '3156', '4565'], { jelly: ['.1..', '....', '....'], goals: [{ type: 'jelly' }] });
  assert(g.goals[0].target === 1);
  await g.trySwap(1, 1, 0, 1);
  assert(g.ended && g.result.win, 'win');
});
await test('ボム+ボムは2回爆発する', async () => {
  const g = gameFrom(['12345', '23451', '34512', '45123', '51234']);
  g.board.get(2, 1).piece.special = SP.W;
  g.board.get(2, 2).piece.special = SP.W;
  await g.trySwap(2, 1, 2, 2);
  assert(!g.board.list.some(x => x.piece?.primed));
  assert(g.stats.collected.reduce((a, b) => a + b) >= 25);
});

console.log('simulation');
const levels = JSON.parse(readFileSync(new URL('../data/levels.json', import.meta.url))).levels;
for (const lv of levels) {
  await test(`レベル ${lv.id} をランダム操作で最後まで`, async () => {
    for (let seed = 1; seed <= 15; seed++) {
      const g = new Game(lv, { rng: createRng(seed) });
      let turns = 0;
      while (!g.ended && turns < 200) {
        const m = g.hint();
        assert(m, `no move (seed ${seed})`);
        const [a, b] = m;
        const ok = await g.trySwap(a.r, a.c, b.r, b.c);
        assert(ok, 'hint move rejected');
        turns++;
        // 不変条件：解決後にマッチもプライム状態も残っていない
        if (!g.ended) {
          assert(g.board.findMatches().length === 0, 'leftover matches');
          assert(!g.board.list.some(x => x.piece?.primed), 'leftover primed');
          assert(g.board.hasMove(), 'no move after turn');
        }
      }
      assert(g.ended, 'game did not end');
    }
  });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
