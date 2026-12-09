"""発注層。PaperBroker（模擬約定）と LiveBroker（ccxt実発注）。

方針: 注文の状態が確認できない時は決してリトライしない。
クライアント注文IDで照会し、それでも不明なら「unknown」として銘柄をブロックする。
"""
from __future__ import annotations

import logging
import uuid
from dataclasses import dataclass

log = logging.getLogger(__name__)


@dataclass
class OrderResult:
    id: str
    symbol: str
    side: str
    qty: float
    status: str            # filled / rejected / unknown
    price: float | None = None
    fee: float = 0.0
    error: str | None = None


class PaperBroker:
    mode = "paper"

    def __init__(self, fee_rate: float = 0.001, slippage: float = 0.0005):
        self.fee_rate, self.slippage = fee_rate, slippage

    def market_order(self, symbol: str, side: str, qty: float, ref_price: float) -> OrderResult:
        oid = f"paper-{uuid.uuid4().hex[:12]}"
        if qty <= 0 or ref_price <= 0:
            return OrderResult(oid, symbol, side, qty, "rejected", error="数量または価格が不正")
        px = ref_price * (1 + self.slippage if side == "buy" else 1 - self.slippage)
        fee = px * qty * self.fee_rate
        return OrderResult(oid, symbol, side, qty, "filled", px, fee)

    def fetch_balance(self) -> dict | None:
        return None  # ペーパーではローカル台帳が正


class LiveBroker:  # pragma: no cover - 実取引所が必要
    mode = "live"

    def __init__(self, exchange):
        self.ex = exchange

    def market_order(self, symbol: str, side: str, qty: float, ref_price: float) -> OrderResult:
        client_id = f"bot{uuid.uuid4().hex[:16]}"
        try:
            qty = float(self.ex.amount_to_precision(symbol, qty))
            o = self.ex.create_order(symbol, "market", side, qty, params={"clientOrderId": client_id})
        except Exception as e:  # noqa: BLE001
            import ccxt

            if isinstance(e, (ccxt.InsufficientFunds, ccxt.InvalidOrder, ccxt.BadSymbol)):
                return OrderResult(client_id, symbol, side, qty, "rejected", error=str(e))
            # ネットワーク断・タイムアウト：注文が通ったか分からない。照会のみ行う。
            o = self._lookup(symbol, client_id)
            if o is None:
                return OrderResult(client_id, symbol, side, qty, "unknown", error=str(e))
        return self._to_result(o, symbol, side, qty, client_id)

    def _lookup(self, symbol: str, client_id: str):
        try:
            for o in self.ex.fetch_open_orders(symbol) + self.ex.fetch_closed_orders(symbol, limit=20):
                if o.get("clientOrderId") == client_id:
                    return o
        except Exception as e:  # noqa: BLE001
            log.error("注文照会に失敗: %s", e)
        return None

    def _to_result(self, o: dict, symbol, side, qty, client_id) -> OrderResult:
        status = o.get("status")
        if status == "closed":
            fee = (o.get("fee") or {}).get("cost") or 0.0
            return OrderResult(o.get("id", client_id), symbol, side, float(o.get("filled") or qty),
                               "filled", float(o.get("average") or o.get("price")), float(fee))
        if status in ("canceled", "rejected", "expired"):
            return OrderResult(o.get("id", client_id), symbol, side, qty, "rejected", error=status)
        return OrderResult(o.get("id", client_id), symbol, side, qty, "unknown",
                           error=f"status={status}")

    def fetch_balance(self) -> dict | None:
        return self.ex.fetch_balance()
