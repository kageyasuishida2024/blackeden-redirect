"""相場データ取得：ccxt（REST）／cryptofeed（WebSocket、任意）／合成データ（オフライン検証用）。"""
from __future__ import annotations

import logging

import numpy as np
import pandas as pd

log = logging.getLogger(__name__)

TF_MINUTES = {"1m": 1, "5m": 5, "15m": 15, "30m": 30, "1h": 60, "4h": 240, "1d": 1440}


def make_exchange(exchange_id: str, api_key: str | None = None, secret: str | None = None):
    import ccxt

    params = {"enableRateLimit": True}
    if api_key:
        params.update(apiKey=api_key, secret=secret)
    return getattr(ccxt, exchange_id)(params)


def ohlcv_to_df(rows: list[list]) -> pd.DataFrame:
    df = pd.DataFrame(rows, columns=["ts", "open", "high", "low", "close", "volume"])
    df["ts"] = pd.to_datetime(df.ts, unit="ms")
    return df.set_index("ts").astype(float)


def fetch_ohlcv(exchange, symbol: str, timeframe: str, limit: int = 500) -> pd.DataFrame:
    return ohlcv_to_df(exchange.fetch_ohlcv(symbol, timeframe=timeframe, limit=limit))


def fetch_orderbook_summary(exchange, symbol: str, depth: int = 20) -> dict:
    ob = exchange.fetch_order_book(symbol, limit=depth)
    bids, asks = ob.get("bids") or [], ob.get("asks") or []
    return {
        "best_bid": bids[0][0] if bids else None,
        "best_ask": asks[0][0] if asks else None,
        "bid_depth": float(sum(b[1] for b in bids)),
        "ask_depth": float(sum(a[1] for a in asks)),
    }


def synthetic_ohlcv(n: int = 2000, start_price: float = 100.0, timeframe: str = "15m",
                    seed: int = 0, drift: float = 0.0, vol: float = 0.004) -> pd.DataFrame:
    """取引所に繋がらない環境用。トレンド局面が切り替わるランダムウォーク。"""
    rng = np.random.default_rng(seed)
    regime = np.repeat(rng.normal(drift, vol / 3, n // 200 + 1), 200)[:n]
    rets = regime + rng.normal(0, vol, n)
    close = start_price * np.exp(np.cumsum(rets))
    open_ = np.concatenate([[start_price], close[:-1]])
    spread = np.abs(rng.normal(0, vol, n)) * close
    high = np.maximum(open_, close) + spread
    low = np.minimum(open_, close) - spread
    volume = rng.lognormal(3, 0.5, n)
    idx = pd.date_range(end=pd.Timestamp.now("UTC").floor("min").tz_localize(None),
                        periods=n, freq=f"{TF_MINUTES.get(timeframe, 15)}min", name="ts")
    return pd.DataFrame({"open": open_, "high": high, "low": low, "close": close,
                         "volume": volume}, index=idx)


class SyntheticFeed:
    """ペーパー用：呼ぶたびに1本ずつ進む疑似相場。オフラインのデモ/テストに使う。"""

    def __init__(self, symbols: list[str], timeframe: str = "15m", history: int = 300):
        self.timeframe = timeframe
        self.full = {s: synthetic_ohlcv(history + 5000, 100 * (i + 1), timeframe, seed=i)
                     for i, s in enumerate(symbols)}
        self.pos = history

    def step(self) -> None:
        self.pos += 1

    def ohlcv(self, symbol: str, limit: int = 300) -> pd.DataFrame:
        df = self.full[symbol].iloc[: self.pos]
        return df.iloc[-limit:]

    def price(self, symbol: str) -> float:
        return float(self.full[symbol].close.iloc[self.pos - 1])


def run_cryptofeed(exchange_name: str, symbols: list[str], on_trade, on_book=None):  # pragma: no cover
    """cryptofeedでリアルタイム約定/板を受信（ブロッキング）。pip install cryptofeed が必要。"""
    from cryptofeed import FeedHandler
    from cryptofeed.defines import L2_BOOK, TRADES
    from cryptofeed import exchanges

    feed_cls = getattr(exchanges, exchange_name.capitalize())
    cf_symbols = [s.replace("/", "-") for s in symbols]
    callbacks = {TRADES: on_trade}
    channels = [TRADES]
    if on_book:
        callbacks[L2_BOOK] = on_book
        channels.append(L2_BOOK)
    fh = FeedHandler()
    fh.add_feed(feed_cls(symbols=cf_symbols, channels=channels, callbacks=callbacks))
    fh.run()
