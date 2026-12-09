"""ポートフォリオ配分。skfolioがあれば平均分散最適化（手数料・回転率考慮）、無ければ逆ボラ加重。"""
from __future__ import annotations

import numpy as np
import pandas as pd


def inverse_vol_weights(returns: pd.DataFrame, max_weight: float = 0.5) -> pd.Series:
    vol = returns.std().replace(0, np.nan)
    w = (1 / vol).fillna(0)
    w = w / w.sum() if w.sum() > 0 else w
    for _ in range(10):  # 上限を超えた分を他に再配分
        over = w > max_weight
        if not over.any():
            break
        excess = (w[over] - max_weight).sum()
        w[over] = max_weight
        w[~over] += excess * w[~over] / w[~over].sum()
    return w


def optimize_weights(returns: pd.DataFrame, previous: pd.Series | None = None,
                     fee_rate: float = 0.001, max_weight: float = 0.5) -> pd.Series:
    try:
        from skfolio.optimization import MeanRisk, ObjectiveFunction
        from skfolio import RiskMeasure
    except ImportError:
        return inverse_vol_weights(returns, max_weight)

    prev = None if previous is None else previous.reindex(returns.columns).fillna(0).values
    model = MeanRisk(
        objective_function=ObjectiveFunction.MAXIMIZE_RATIO,
        risk_measure=RiskMeasure.CVAR,
        max_weights=max_weight,
        transaction_costs=fee_rate,       # 売買手数料
        previous_weights=prev,            # 現在の配分（回転率を抑える）
        max_turnover=0.3 if prev is not None else None,
    )
    model.fit(returns.values)
    return pd.Series(model.weights_, index=returns.columns)
