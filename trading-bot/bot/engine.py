"""売買エンジン：スキャン → シグナル → リスクチェック → 発注 → 記録。"""
from __future__ import annotations

import logging
from pathlib import Path

from .broker import OrderResult, PaperBroker
from .config import Config
from .portfolio import Portfolio
from .risk import RiskManager
from .storage import Storage, now
from .strategy import latest_signal

log = logging.getLogger(__name__)

STOP_FILE = Path("STOP")  # このファイルを置くと即座に新規発注を止める（手動キルスイッチ）


class Engine:
    def __init__(self, cfg: Config, storage: Storage, broker, feed=None, exchange=None):
        self.cfg, self.db, self.broker = cfg, storage, broker
        self.feed, self.exchange = feed, exchange
        self.pf = Portfolio(cash=cfg.starting_cash)
        self.risk = RiskManager(cfg.risk, cfg.starting_cash, now().date())
        self.prices: dict[str, float] = {}
        self.ts = now()  # 判定に使った足の時刻（オフライン時は疑似時刻）

    def _event(self, message: str, level: str = "INFO") -> None:
        self.db.log_event(message, level, self.ts)
        getattr(log, {"WARN": "warning"}.get(level, level.lower()), log.info)(message)

    # --- データ -----------------------------------------------------------
    def _candles(self, symbol: str):
        if self.feed is not None:
            return self.feed.ohlcv(symbol)
        from .data import fetch_ohlcv

        return fetch_ohlcv(self.exchange, symbol, self.cfg.timeframe, limit=300)

    def refresh_market(self) -> dict:
        frames = {}
        for s in self.cfg.symbols:
            try:
                df = self._candles(s)
            except Exception as e:  # noqa: BLE001
                self._event(f"{s} 相場取得失敗: {e}", "ERROR")
                continue
            # 未確定の最新足は使わない（ライブ時）。合成フィードは確定足のみ返す。
            if self.feed is None and len(df) > 1:
                df = df.iloc[:-1]
            # 初回は履歴ごと保存（チャート表示用）、以降は直近だけ追記
            self.db.save_candles(s, df if s not in self.prices else df.tail(5))
            self.prices[s] = float(df.close.iloc[-1])
            frames[s] = df
        if self.feed is not None and frames:
            self.ts = max(df.index[-1] for df in frames.values()).to_pydatetime()
        else:
            self.ts = now()
        return frames

    # --- 1サイクル --------------------------------------------------------
    def scan(self) -> list[OrderResult]:
        frames = self.refresh_market()
        equity = self.pf.equity(self.prices)
        self.risk.update(equity, self.ts.date())
        if STOP_FILE.exists() and not self.risk.state.halted:
            self.risk.state.halted, self.risk.state.halt_reason = True, "STOPファイル検出"
        results: list[OrderResult] = []

        for s, df in frames.items():
            low, high, price = float(df.low.iloc[-1]), float(df.high.iloc[-1]), self.prices[s]
            pos = self.pf.positions.get(s)

            # 1) 保有中：損切り・利確（足の高値/安値で判定）
            if pos:
                if pos.stop and low <= pos.stop:
                    results.append(self._exit(s, pos.qty, min(price, pos.stop), "損切り"))
                    continue
                if pos.take_profit and high >= pos.take_profit:
                    results.append(self._exit(s, pos.qty, max(price, pos.take_profit), "利確"))
                    continue

            sig = latest_signal(s, df, self.cfg.strategy)
            if sig.action == "sell" and pos:
                results.append(self._exit(s, pos.qty, price, sig.reason))
            elif sig.action == "buy" and not pos:
                r = self._entry(s, sig)
                if r:
                    results.append(r)

        self.db.log_equity(self.pf.cash, self.pf.exposure(self.prices), self.ts)
        return results

    def _entry(self, s, sig) -> OrderResult | None:
        equity = self.pf.equity(self.prices)
        qty = self.risk.position_size(equity, self.pf.cash, sig.price, sig.stop,
                                      self.pf.exposure(self.prices))
        ok, why = self.risk.check_entry(s, equity, len(self.pf.positions), qty * sig.price)
        if not ok:
            self._event(f"{s} 買い見送り: {why}")
            return None
        return self._submit(s, "buy", qty, sig.price, sig.reason, sig.stop, sig.take_profit)

    def _exit(self, s, qty, price, reason) -> OrderResult:
        ok, why = self.risk.check_exit(s)
        if not ok:
            self._event(f"{s} 決済保留: {why}", "WARN")
            return OrderResult("-", s, "sell", qty, "rejected", error=why)
        return self._submit(s, "sell", qty, price, reason)

    def _submit(self, s, side, qty, price, reason, stop=None, tp=None) -> OrderResult:
        r = self.broker.market_order(s, side, qty, price)
        self.db.log_order({"id": r.id, "ts": self.ts, "symbol": s, "side": side, "qty": r.qty, "price": r.price,
                           "status": r.status, "mode": self.broker.mode, "reason": reason,
                           "error": r.error})
        if r.status == "filled":
            pnl = self.pf.apply_fill(s, side, r.qty, r.price, r.fee, stop, tp, self.ts)
            self.db.log_fill({"order_id": r.id, "ts": self.ts, "symbol": s, "side": side, "qty": r.qty,
                              "price": r.price, "fee": r.fee, "realized_pnl": pnl})
            self._event(f"{side.upper()} {s} {r.qty:.6f} @ {r.price:.4f} ({reason})")
        elif r.status == "unknown":
            self.risk.state.blocked_symbols.add(s)
            self._event(f"{s} 注文状態不明 {r.id}: {r.error}。照合まで停止", "ERROR")
        else:
            self._event(f"{s} 注文拒否: {r.error}", "WARN")
        return r

    # --- 口座照合 ---------------------------------------------------------
    def reconcile(self) -> None:
        bal = self.broker.fetch_balance()
        if bal is None:
            return
        quote = self.cfg.quote_currency
        ex_cash = float((bal.get("free") or {}).get(quote, 0))
        if abs(ex_cash - self.pf.cash) > max(1.0, 0.01 * self.pf.cash):
            self._event(f"現金残高の不一致: 取引所 {ex_cash:.2f} / 台帳 {self.pf.cash:.2f}", "WARN")
        for s in list(self.risk.state.blocked_symbols):
            base = s.split("/")[0]
            held = float((bal.get("total") or {}).get(base, 0))
            self._event(f"{s} の保有 {held} を確認。手動で台帳を確認後ブロック解除してください", "WARN")

    def status(self) -> dict:
        return {
            "mode": self.broker.mode,
            "cash": self.pf.cash,
            "equity": self.pf.equity(self.prices),
            "realized_pnl": self.pf.realized_pnl,
            "unrealized_pnl": self.pf.unrealized(self.prices),
            "fees_paid": self.pf.fees_paid,
            "halted": self.risk.state.halted,
            "halt_reason": self.risk.state.halt_reason,
            "blocked": sorted(self.risk.state.blocked_symbols),
            "positions": [
                {"symbol": p.symbol, "qty": p.qty, "avg_price": p.avg_price, "stop": p.stop,
                 "take_profit": p.take_profit, "price": self.prices.get(p.symbol)}
                for p in self.pf.positions.values()
            ],
        }


def build_engine(cfg: Config, offline: bool = False) -> Engine:
    import os

    db = Storage(cfg.db_path)
    if offline:
        from .data import SyntheticFeed

        return Engine(cfg, db, PaperBroker(cfg.risk.fee_rate, cfg.risk.slippage),
                      feed=SyntheticFeed(cfg.symbols, cfg.timeframe))
    from .data import make_exchange

    if cfg.is_live:
        from .broker import LiveBroker

        ex = make_exchange(cfg.exchange, os.environ.get("EXCHANGE_API_KEY"),
                           os.environ.get("EXCHANGE_API_SECRET"))
        eng = Engine(cfg, db, LiveBroker(ex), exchange=ex)
        # 実口座では台帳の初期現金を取引所の残高に合わせる
        free = float((ex.fetch_balance().get("free") or {}).get(cfg.quote_currency, 0))
        eng.pf.cash = free
        eng.risk = RiskManager(cfg.risk, free, now().date())
        return eng
    ex = make_exchange(cfg.exchange)  # 公開データのみ（APIキー不要）
    return Engine(cfg, db, PaperBroker(cfg.risk.fee_rate, cfg.risk.slippage), exchange=ex)
