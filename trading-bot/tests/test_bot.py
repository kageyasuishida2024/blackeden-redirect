import os
from datetime import date

import numpy as np
import pandas as pd
import pytest

from bot.backtest import backtest
from bot.broker import OrderResult, PaperBroker
from bot.config import Config, RiskConfig, StrategyConfig, load_config
from bot.data import SyntheticFeed, synthetic_ohlcv
from bot.engine import Engine
from bot.indicators import atr, rsi
from bot.portfolio import Portfolio
from bot.report import daily_review
from bot.risk import RiskManager
from bot.storage import Storage


def test_rsi_bounds_and_trend():
    up = pd.Series(np.linspace(100, 200, 100))
    assert rsi(up).iloc[-1] == pytest.approx(100)
    r = rsi(pd.Series(synthetic_ohlcv(500).close.values)).dropna()
    assert ((r >= 0) & (r <= 100)).all()


def test_atr_positive():
    df = synthetic_ohlcv(200)
    assert (atr(df).dropna() > 0).all()


def test_portfolio_accounting():
    pf = Portfolio(cash=1000)
    pf.apply_fill("A", "buy", 2, 100, 0.2)
    assert pf.cash == pytest.approx(1000 - 200 - 0.2)
    pnl = pf.apply_fill("A", "sell", 2, 110, 0.22)
    assert pnl == pytest.approx(20)
    assert pf.cash == pytest.approx(1000 + 20 - 0.42)
    assert pf.fees_paid == pytest.approx(0.42)
    assert "A" not in pf.positions


def test_position_size_respects_limits():
    rm = RiskManager(RiskConfig(risk_per_trade=0.01, max_position_pct=0.25), 1000, date.today())
    # 損切り幅が狭いとリスク基準では大きくなるが、最大ポジション25%で頭打ち
    qty = rm.position_size(1000, 1000, price=100, stop=99.9, exposure=0)
    assert qty * 100 <= 250 + 1e-9
    # 現金以上は買えない
    assert rm.position_size(1000, 50, 100, 90, 0) * 100 <= 50
    # 損切りが価格以上なら0
    assert rm.position_size(1000, 1000, 100, 100, 0) == 0


def test_daily_loss_and_drawdown_halt():
    cfg = RiskConfig(max_daily_loss_pct=0.03, max_drawdown_pct=0.10)
    rm = RiskManager(cfg, 1000, date(2026, 1, 1))
    ok, _ = rm.check_entry("A", 965, 0, 100)
    assert not ok  # 日次-3.5%
    rm.update(1000, date(2026, 1, 2))
    assert rm.check_entry("A", 1000, 0, 100)[0]
    rm.update(890, date(2026, 1, 2))
    assert rm.state.halted
    assert not rm.check_entry("A", 890, 0, 100)[0]
    assert rm.check_exit("A")[0]  # 決済は停止中でも許可


def test_unknown_order_blocks_symbol():
    class FlakyBroker(PaperBroker):
        def market_order(self, symbol, side, qty, ref_price):
            return OrderResult("x1", symbol, side, qty, "unknown", error="timeout")

    cfg = Config(symbols=["BTC/USDT"], db_path=":memory:")
    eng = Engine(cfg, Storage(":memory:"), FlakyBroker(), feed=SyntheticFeed(cfg.symbols))
    eng.refresh_market()
    eng._submit("BTC/USDT", "buy", 1, 100, "test")
    assert "BTC/USDT" in eng.risk.state.blocked_symbols
    assert not eng.pf.positions  # 未確認注文は台帳に反映しない
    ok, why = eng.risk.check_entry("BTC/USDT", 1000, 0, 100)
    assert not ok and "未確認" in why


def test_backtest_runs_and_no_negative_cash():
    df = synthetic_ohlcv(1500, seed=3)
    r = backtest(df, StrategyConfig(), RiskConfig(), 1000)
    assert r["trades"] > 0
    assert r["max_drawdown"] < 0.5
    assert len(r["equity"]) == len(df)


def test_engine_paper_loop_and_review_reconciles(tmp_path):
    cfg = Config(symbols=["BTC/USDT", "ETH/USDT"], db_path=":memory:")
    db = Storage(":memory:")
    eng = Engine(cfg, db, PaperBroker(), feed=SyntheticFeed(cfg.symbols))
    for _ in range(600):
        eng.feed.step()
        eng.scan()
        assert eng.pf.cash >= -1e-6
        assert eng.pf.exposure(eng.prices) <= eng.pf.equity(eng.prices) * cfg.risk.max_total_exposure * 1.2
    fills = db.query_df("SELECT * FROM fills")
    assert len(fills) > 0
    # 台帳と記録の一致
    assert fills.fee.sum() == pytest.approx(eng.pf.fees_paid)
    assert fills.realized_pnl.sum() == pytest.approx(eng.pf.realized_pnl)
    r = daily_review(db, eng.status(), day=pd.Timestamp(eng.ts).normalize().to_pydatetime(),
                     out_dir=str(tmp_path))
    assert os.path.exists(r["path"])


def test_live_requires_env(tmp_path, monkeypatch):
    p = tmp_path / "c.yaml"
    p.write_text("mode: live\n")
    monkeypatch.delenv("BOT_ALLOW_LIVE", raising=False)
    with pytest.raises(RuntimeError):
        load_config(p)
