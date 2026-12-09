"""リスク管理：ポジションサイズ計算と、発注前の強制チェック（ハードリミット）。"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date

from .config import RiskConfig


@dataclass
class RiskState:
    peak_equity: float
    day: date
    day_start_equity: float
    halted: bool = False          # キルスイッチ（最大DD到達）。手動で解除するまで新規発注しない
    halt_reason: str = ""
    blocked_symbols: set[str] = field(default_factory=set)  # 注文状態が未確認の銘柄


class RiskManager:
    def __init__(self, cfg: RiskConfig, equity: float, today: date):
        self.cfg = cfg
        self.state = RiskState(peak_equity=equity, day=today, day_start_equity=equity)

    # --- 口座状態の更新 ---------------------------------------------------
    def update(self, equity: float, today: date) -> None:
        s = self.state
        if today != s.day:
            s.day, s.day_start_equity = today, equity
        s.peak_equity = max(s.peak_equity, equity)
        dd = 1 - equity / s.peak_equity if s.peak_equity > 0 else 0
        if dd >= self.cfg.max_drawdown_pct and not s.halted:
            s.halted = True
            s.halt_reason = f"最大ドローダウン {dd:.1%} に到達。全新規発注を停止"

    def daily_loss(self, equity: float) -> float:
        s = self.state
        return max(0.0, 1 - equity / s.day_start_equity) if s.day_start_equity > 0 else 0.0

    # --- サイズ計算 -------------------------------------------------------
    def position_size(self, equity: float, cash: float, price: float, stop: float,
                      exposure: float) -> float:
        """損切りに掛かった時の損失が equity*risk_per_trade になる数量。各上限でクリップ。"""
        per_unit_risk = price - stop
        if per_unit_risk <= 0 or price <= 0:
            return 0.0
        qty = equity * self.cfg.risk_per_trade / per_unit_risk
        max_by_position = equity * self.cfg.max_position_pct / price
        max_by_exposure = max(0.0, equity * self.cfg.max_total_exposure - exposure) / price
        cost_per_unit = price * (1 + self.cfg.fee_rate + self.cfg.slippage)
        max_by_cash = cash / cost_per_unit
        return max(0.0, min(qty, max_by_position, max_by_exposure, max_by_cash))

    # --- 発注前チェック ---------------------------------------------------
    def check_entry(self, symbol: str, equity: float, open_positions: int,
                    notional: float) -> tuple[bool, str]:
        s = self.state
        if s.halted:
            return False, s.halt_reason
        if symbol in s.blocked_symbols:
            return False, f"{symbol} に状態未確認の注文あり。照合が済むまで再発注しない"
        if self.daily_loss(equity) >= self.cfg.max_daily_loss_pct:
            return False, f"日次損失上限 {self.cfg.max_daily_loss_pct:.0%} に到達"
        if open_positions >= self.cfg.max_open_positions:
            return False, f"同時保有上限 {self.cfg.max_open_positions} 銘柄"
        if notional < 10:  # 取引所の最小発注額を下回る注文は出さない
            return False, f"発注額が小さすぎる ({notional:.2f})"
        return True, "ok"

    def check_exit(self, symbol: str) -> tuple[bool, str]:
        # 決済は損失拡大を防ぐため、停止中でも許可する（未確認注文がある銘柄を除く）
        if symbol in self.state.blocked_symbols:
            return False, f"{symbol} に状態未確認の注文あり"
        return True, "ok"
