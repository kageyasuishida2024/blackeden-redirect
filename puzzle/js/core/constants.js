// 特殊ピースの種類
export const SP = {
  H: 'stripeH', // 横ライン：1行を消す
  V: 'stripeV', // 縦ライン：1列を消す
  W: 'wrapped', // ボム：3x3を2回爆発
  B: 'bomb', // レインボー：同色を全消し
  I: 'ingredient', // お宝：一番下まで落とすと回収
};

export const isStripe = (s) => s === SP.H || s === SP.V;
/** 発動できる特殊ピースか */
export const isActive = (s) => isStripe(s) || s === SP.W || s === SP.B;

// 得点表（連鎖倍率は match 系にのみ掛かる）
export const SCORE = {
  match3: 60,
  match4: 120,
  match5: 200, // 5直線 / L・T字
  effectPiece: 60, // 特殊効果で消えた1ピース
  jelly: 1000,
  frost: 20,
  lock: 20,
  ingredient: 10000,
};

export const MAX_COLORS = 6;
