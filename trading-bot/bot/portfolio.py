"""ローカル台帳。現金・ポジション・実現損益・手数料を約定単位で管理する。"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime


@dataclass
class Position:
    symbol: str
    qty: float
    avg_price: float
    stop: float | None = None
    take_profit: float | None = None
    opened_at: datetime | None = None


@dataclass
class Portfolio:
    cash: float
    positions: dict[str, Position] = field(default_factory=dict)
    realized_pnl: float = 0.0   # 手数料控除前
    fees_paid: float = 0.0

    def apply_fill(self, symbol: str, side: str, qty: float, price: float, fee: float,
                   stop=None, take_profit=None, ts=None) -> float:
        """約定を反映し、その約定で確定した実現損益（手数料控除前）を返す。"""
        self.fees_paid += fee
        if side == "buy":
            self.cash -= qty * price + fee
            p = self.positions.get(symbol)
            if p:
                total = p.qty + qty
                p.avg_price = (p.avg_price * p.qty + price * qty) / total
                p.qty = total
                p.stop, p.take_profit = stop or p.stop, take_profit or p.take_profit
            else:
                self.positions[symbol] = Position(symbol, qty, price, stop, take_profit, ts)
            return 0.0
        p = self.positions.get(symbol)
        if not p:
            raise ValueError(f"{symbol} のポジションが無いのに売り約定")
        qty = min(qty, p.qty)
        self.cash += qty * price - fee
        pnl = (price - p.avg_price) * qty
        self.realized_pnl += pnl
        p.qty -= qty
        if p.qty <= 1e-12:
            del self.positions[symbol]
        return pnl

    def exposure(self, prices: dict[str, float]) -> float:
        return sum(p.qty * prices.get(s, p.avg_price) for s, p in self.positions.items())

    def equity(self, prices: dict[str, float]) -> float:
        return self.cash + self.exposure(prices)

    def unrealized(self, prices: dict[str, float]) -> float:
        return sum((prices.get(s, p.avg_price) - p.avg_price) * p.qty
                   for s, p in self.positions.items())
