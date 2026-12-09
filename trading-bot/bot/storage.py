"""DuckDBによる記録：ローソク足・注文・約定・資産推移・板スナップショット。"""
from __future__ import annotations

import threading
from datetime import datetime, timezone
from pathlib import Path

import duckdb
import pandas as pd

SCHEMA = """
CREATE TABLE IF NOT EXISTS candles (
    symbol VARCHAR, ts TIMESTAMP, open DOUBLE, high DOUBLE, low DOUBLE, close DOUBLE, volume DOUBLE,
    PRIMARY KEY (symbol, ts));
CREATE TABLE IF NOT EXISTS orders (
    id VARCHAR PRIMARY KEY, ts TIMESTAMP, symbol VARCHAR, side VARCHAR, qty DOUBLE, price DOUBLE,
    status VARCHAR, mode VARCHAR, reason VARCHAR, error VARCHAR);
CREATE TABLE IF NOT EXISTS fills (
    order_id VARCHAR, ts TIMESTAMP, symbol VARCHAR, side VARCHAR, qty DOUBLE, price DOUBLE,
    fee DOUBLE, realized_pnl DOUBLE);
CREATE TABLE IF NOT EXISTS equity (
    ts TIMESTAMP, cash DOUBLE, positions_value DOUBLE, equity DOUBLE);
CREATE TABLE IF NOT EXISTS orderbook (
    ts TIMESTAMP, symbol VARCHAR, best_bid DOUBLE, best_ask DOUBLE, bid_depth DOUBLE, ask_depth DOUBLE);
CREATE TABLE IF NOT EXISTS events (
    ts TIMESTAMP, level VARCHAR, message VARCHAR);
"""


def now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class Storage:
    def __init__(self, path: str = "data/bot.duckdb"):
        if path != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.con = duckdb.connect(path)
        self.con.execute(SCHEMA)
        self._lock = threading.Lock()  # スケジューラとダッシュボードからの同時アクセス対策

    def execute(self, sql: str, params=None):
        with self._lock:
            return self.con.execute(sql, params or [])

    def query_df(self, sql: str, params=None) -> pd.DataFrame:
        with self._lock:
            return self.con.execute(sql, params or []).df()

    def save_candles(self, symbol: str, df: pd.DataFrame) -> None:
        if df.empty:
            return
        d = df.reset_index()[["ts", "open", "high", "low", "close", "volume"]].copy()
        d.insert(0, "symbol", symbol)
        with self._lock:
            self.con.register("_c", d)
            self.con.execute("INSERT OR REPLACE INTO candles SELECT * FROM _c")
            self.con.unregister("_c")

    def load_candles(self, symbol: str, limit: int = 500) -> pd.DataFrame:
        df = self.query_df(
            "SELECT ts, open, high, low, close, volume FROM candles WHERE symbol=? "
            "ORDER BY ts DESC LIMIT ?", [symbol, limit])
        return df.sort_values("ts").set_index("ts")

    def log_order(self, o: dict) -> None:
        self.execute(
            "INSERT OR REPLACE INTO orders VALUES (?,?,?,?,?,?,?,?,?,?)",
            [o["id"], o.get("ts", now()), o["symbol"], o["side"], o["qty"], o.get("price"),
             o["status"], o.get("mode"), o.get("reason", ""), o.get("error")])

    def log_fill(self, f: dict) -> None:
        self.execute(
            "INSERT INTO fills VALUES (?,?,?,?,?,?,?,?)",
            [f["order_id"], f.get("ts", now()), f["symbol"], f["side"], f["qty"], f["price"],
             f["fee"], f.get("realized_pnl", 0.0)])

    def log_equity(self, cash: float, positions_value: float, ts: datetime | None = None) -> None:
        self.execute("INSERT INTO equity VALUES (?,?,?,?)",
                     [ts or now(), cash, positions_value, cash + positions_value])

    def log_orderbook(self, symbol, best_bid, best_ask, bid_depth, ask_depth) -> None:
        self.execute("INSERT INTO orderbook VALUES (?,?,?,?,?,?)",
                     [now(), symbol, best_bid, best_ask, bid_depth, ask_depth])

    def log_event(self, message: str, level: str = "INFO", ts: datetime | None = None) -> None:
        self.execute("INSERT INTO events VALUES (?,?,?)", [ts or now(), level, message])
