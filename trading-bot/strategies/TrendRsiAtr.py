"""Freqtrade用：本ボットと同じロジックの戦略。

  freqtrade backtesting --strategy TrendRsiAtr --strategy-path strategies
  freqtrade trade --dry-run --strategy TrendRsiAtr --strategy-path strategies
"""
from datetime import datetime

import talib.abstract as ta
from freqtrade.persistence import Trade
from freqtrade.strategy import IStrategy, IntParameter
from pandas import DataFrame


class TrendRsiAtr(IStrategy):
    INTERFACE_VERSION = 3
    timeframe = "15m"
    can_short = False
    minimal_roi = {"0": 100}          # 利確はATRベースのカスタム損切りで管理
    stoploss = -0.10                  # 保険の固定ストップ
    use_custom_stoploss = True
    startup_candle_count = 100

    fast_ma = IntParameter(10, 40, default=20, space="buy")
    slow_ma = IntParameter(40, 120, default=50, space="buy")

    def populate_indicators(self, df: DataFrame, metadata: dict) -> DataFrame:
        for p in set(self.fast_ma.range) | set(self.slow_ma.range):
            df[f"sma_{p}"] = ta.SMA(df, timeperiod=p)
        df["rsi"] = ta.RSI(df, timeperiod=14)
        macd = ta.MACD(df)
        df["macdhist"] = macd["macdhist"]
        df["atr"] = ta.ATR(df, timeperiod=14)
        return df

    def populate_entry_trend(self, df: DataFrame, metadata: dict) -> DataFrame:
        fast, slow = df[f"sma_{self.fast_ma.value}"], df[f"sma_{self.slow_ma.value}"]
        up = fast > slow
        df.loc[up & (df.macdhist > 0) & (df.macdhist.shift() <= 0) & (df.rsi < 70), "enter_long"] = 1
        return df

    def populate_exit_trend(self, df: DataFrame, metadata: dict) -> DataFrame:
        fast, slow = df[f"sma_{self.fast_ma.value}"], df[f"sma_{self.slow_ma.value}"]
        df.loc[(fast < slow) | (df.rsi > 80), "exit_long"] = 1
        return df

    def custom_stoploss(self, pair: str, trade: Trade, current_time: datetime,
                        current_rate: float, current_profit: float, after_fill: bool,
                        **kwargs) -> float | None:
        df, _ = self.dp.get_analyzed_dataframe(pair, self.timeframe)
        if df.empty:
            return None
        atr = df["atr"].iloc[-1]
        stop_price = trade.open_rate - 2 * atr
        return max(-0.99, stop_price / current_rate - 1)
