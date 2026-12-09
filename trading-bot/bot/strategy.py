"""シグナル生成：トレンドフォロー（MAクロス＋MACD）にRSIフィルタとATRベースの損切り/利確。"""
from __future__ import annotations

from dataclasses import dataclass

import pandas as pd

from . import indicators as ind
from .config import StrategyConfig


def add_indicators(df: pd.DataFrame, cfg: StrategyConfig) -> pd.DataFrame:
    df = df.copy()
    df["fast_ma"] = ind.sma(df.close, cfg.fast_ma)
    df["slow_ma"] = ind.sma(df.close, cfg.slow_ma)
    df["rsi"] = ind.rsi(df.close, cfg.rsi_period)
    df["macd"], df["macd_signal"], df["macd_hist"] = ind.macd(df.close)
    df["atr"] = ind.atr(df, cfg.atr_period)
    return df


def generate_signals(df: pd.DataFrame, cfg: StrategyConfig) -> pd.DataFrame:
    """entry/exit 列（bool）を付けて返す。各行はその足の確定時点で判定（先読みなし）。"""
    df = add_indicators(df, cfg)
    uptrend = df.fast_ma > df.slow_ma
    cross_up = uptrend & ~uptrend.shift(1, fill_value=False)
    momentum = df.macd_hist > 0
    df["entry"] = (cross_up | (uptrend & (df.macd_hist > 0) & (df.macd_hist.shift() <= 0))) \
        & momentum & (df.rsi < cfg.rsi_entry_max)
    df["exit"] = (df.fast_ma < df.slow_ma) | (df.rsi > cfg.rsi_exit)
    df[["entry", "exit"]] = df[["entry", "exit"]].fillna(False).astype(bool)
    return df


@dataclass
class Signal:
    symbol: str
    action: str  # "buy" / "sell" / "hold"
    price: float
    atr: float
    stop: float | None = None
    take_profit: float | None = None
    reason: str = ""


def latest_signal(symbol: str, df: pd.DataFrame, cfg: StrategyConfig) -> Signal:
    sig = generate_signals(df, cfg)
    row = sig.iloc[-1]
    price, a = float(row.close), float(row.atr) if pd.notna(row.atr) else 0.0
    if pd.isna(row.slow_ma) or a <= 0:
        return Signal(symbol, "hold", price, a, reason="指標の計算に必要な本数が不足")
    if row.entry:
        return Signal(symbol, "buy", price, a,
                      stop=price - cfg.stop_atr * a,
                      take_profit=price + cfg.take_profit_atr * a,
                      reason=f"上昇トレンド入り RSI={row.rsi:.1f} MACDh={row.macd_hist:.4f}")
    if row.exit:
        return Signal(symbol, "sell", price, a, reason=f"トレンド終了/過熱 RSI={row.rsi:.1f}")
    return Signal(symbol, "hold", price, a)
