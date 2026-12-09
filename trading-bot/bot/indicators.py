"""テクニカル指標。TA-Libがあれば使い、無ければpandas実装で同じ値を返す。"""
from __future__ import annotations

import numpy as np
import pandas as pd

try:  # pragma: no cover - 環境依存
    import talib  # type: ignore

    HAS_TALIB = True
except Exception:  # noqa: BLE001
    talib = None
    HAS_TALIB = False


def sma(close: pd.Series, period: int) -> pd.Series:
    if HAS_TALIB:
        return pd.Series(talib.SMA(close.values.astype(float), period), index=close.index)
    return close.rolling(period).mean()


def ema(close: pd.Series, period: int) -> pd.Series:
    return close.ewm(span=period, adjust=False).mean()


def rsi(close: pd.Series, period: int = 14) -> pd.Series:
    if HAS_TALIB:
        return pd.Series(talib.RSI(close.values.astype(float), period), index=close.index)
    delta = close.diff()
    gain = delta.clip(lower=0)
    loss = -delta.clip(upper=0)
    # Wilder平滑化
    avg_gain = gain.ewm(alpha=1 / period, min_periods=period, adjust=False).mean()
    avg_loss = loss.ewm(alpha=1 / period, min_periods=period, adjust=False).mean()
    rs = avg_gain / avg_loss.replace(0, np.nan)
    out = 100 - 100 / (1 + rs)
    return out.where(avg_loss != 0, 100.0)


def macd(close: pd.Series, fast: int = 12, slow: int = 26, signal: int = 9):
    line = ema(close, fast) - ema(close, slow)
    sig = ema(line, signal)
    return line, sig, line - sig


def atr(df: pd.DataFrame, period: int = 14) -> pd.Series:
    if HAS_TALIB:
        return pd.Series(
            talib.ATR(df.high.values.astype(float), df.low.values.astype(float),
                      df.close.values.astype(float), period),
            index=df.index,
        )
    prev_close = df.close.shift()
    tr = pd.concat(
        [df.high - df.low, (df.high - prev_close).abs(), (df.low - prev_close).abs()], axis=1
    ).max(axis=1)
    return tr.ewm(alpha=1 / period, min_periods=period, adjust=False).mean()
