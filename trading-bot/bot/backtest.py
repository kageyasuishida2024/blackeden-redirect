"""過去データでの検証。ライブと同じシグナル・同じサイズ計算・同じ手数料で1本ずつ進める。

vectorbt が入っていれば grid_search() でパラメータの一括比較もできる。
"""
from __future__ import annotations

from dataclasses import replace

import numpy as np
import pandas as pd

from .config import RiskConfig, StrategyConfig
from .portfolio import Portfolio
from .risk import RiskManager
from .strategy import generate_signals


def backtest(df: pd.DataFrame, scfg: StrategyConfig, rcfg: RiskConfig,
             cash: float = 1000.0) -> dict:
    sig = generate_signals(df, scfg)
    pf = Portfolio(cash=cash)
    risk = RiskManager(rcfg, cash, sig.index[0].date())
    sym = "X"
    equity_curve, trades = [], []
    pending_entry = None  # シグナルは足の確定で出し、次の足の始値で約定させる（先読み防止）

    def fill(side, qty, px, stop=None, tp=None, reason=""):
        px = px * (1 + rcfg.slippage if side == "buy" else 1 - rcfg.slippage)
        fee = px * qty * rcfg.fee_rate
        pnl = pf.apply_fill(sym, side, qty, px, fee, stop, tp)
        trades.append({"side": side, "qty": qty, "price": px, "fee": fee, "pnl": pnl,
                       "reason": reason})

    for ts, row in sig.iterrows():
        pos = pf.positions.get(sym)
        if pending_entry and not pos:
            stop, tp, qty = pending_entry
            if qty > 0 and row.open > stop:
                fill("buy", qty, row.open, stop, tp, "entry")
            pending_entry = None
        pos = pf.positions.get(sym)
        if pos:
            if row.low <= pos.stop:
                fill("sell", pos.qty, min(row.open, pos.stop), reason="stop")
            elif row.high >= pos.take_profit:
                fill("sell", pos.qty, max(row.open, pos.take_profit), reason="take_profit")
            elif row.exit:
                fill("sell", pos.qty, row.close, reason="signal")

        prices = {sym: row.close}
        eq = pf.equity(prices)
        risk.update(eq, ts.date())
        equity_curve.append((ts, eq))

        if row.entry and sym not in pf.positions and not np.isnan(row.atr) and row.atr > 0:
            stop = row.close - scfg.stop_atr * row.atr
            tp = row.close + scfg.take_profit_atr * row.atr
            qty = risk.position_size(eq, pf.cash, row.close, stop, pf.exposure(prices))
            ok, _ = risk.check_entry(sym, eq, len(pf.positions), qty * row.close)
            if ok:
                pending_entry = (stop, tp, qty)

    curve = pd.Series(dict(equity_curve), name="equity")
    return {"equity": curve, "trades": pd.DataFrame(trades), **metrics(curve, pd.DataFrame(trades))}


def metrics(curve: pd.Series, trades: pd.DataFrame) -> dict:
    rets = curve.pct_change().dropna()
    dd = 1 - curve / curve.cummax()
    sells = trades[trades.side == "sell"] if not trades.empty else trades
    # 往復ごとの損益（売り時のpnlから往復分の手数料を引く）
    wins = int((sells.pnl > 0).sum()) if not sells.empty else 0
    periods_per_year = _periods_per_year(curve.index)
    sharpe = float(rets.mean() / rets.std() * np.sqrt(periods_per_year)) if rets.std() > 0 else 0.0
    return {
        "start_equity": float(curve.iloc[0]),
        "end_equity": float(curve.iloc[-1]),
        "total_return": float(curve.iloc[-1] / curve.iloc[0] - 1),
        "max_drawdown": float(dd.max()),
        "sharpe": sharpe,
        "volatility": float(rets.std() * np.sqrt(periods_per_year)),
        "trades": int(len(sells)),
        "win_rate": wins / len(sells) if len(sells) else 0.0,
        "fees": float(trades.fee.sum()) if not trades.empty else 0.0,
    }


def _periods_per_year(idx: pd.Index) -> float:
    if len(idx) < 2:
        return 365
    step = (idx[-1] - idx[0]) / (len(idx) - 1)
    return pd.Timedelta(days=365) / step


def grid_search(df: pd.DataFrame, base: StrategyConfig, rcfg: RiskConfig,
                fast=(10, 20, 30), slow=(50, 100), cash=1000.0) -> pd.DataFrame:
    """パラメータ総当たり。結果はリターンでなくドローダウンも併記して比較する。"""
    rows = []
    for f in fast:
        for s in slow:
            if f >= s:
                continue
            r = backtest(df, replace(base, fast_ma=f, slow_ma=s), rcfg, cash)
            rows.append({"fast_ma": f, "slow_ma": s, **{k: r[k] for k in
                         ("total_return", "max_drawdown", "sharpe", "trades", "win_rate", "fees")}})
    return pd.DataFrame(rows).sort_values("sharpe", ascending=False)


def vectorbt_grid(close: pd.Series, fast=range(5, 50, 5), slow=range(20, 200, 20),
                  fee: float = 0.001):  # pragma: no cover - vectorbt任意
    """vectorbtで高速にMAクロスを総当たり（pip install vectorbt）。"""
    import vectorbt as vbt

    fast_ma, slow_ma = vbt.MA.run_combs(close, window=list(fast) + list(slow), r=2,
                                        short_names=["fast", "slow"])
    entries = fast_ma.ma_crossed_above(slow_ma)
    exits = fast_ma.ma_crossed_below(slow_ma)
    pf = vbt.Portfolio.from_signals(close, entries, exits, fees=fee)
    return pd.DataFrame({"return": pf.total_return(), "max_dd": pf.max_drawdown(),
                         "sharpe": pf.sharpe_ratio()}).sort_values("sharpe", ascending=False)
