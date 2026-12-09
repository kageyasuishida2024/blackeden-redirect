"""コマンドライン入口。

  python -m bot.cli backtest [--offline] [--grid]   過去データ検証
  python -m bot.cli run [--offline]                 自動売買＋ダッシュボード
  python -m bot.cli demo                            オフラインで高速シミュレーション
  python -m bot.cli review                          日次レビュー作成
"""
from __future__ import annotations

import argparse
import json
import logging

from .config import load_config


def cmd_backtest(args, cfg):
    from .backtest import backtest, grid_search
    from .data import fetch_ohlcv, make_exchange, synthetic_ohlcv

    for i, sym in enumerate(cfg.symbols):
        if args.offline:
            df = synthetic_ohlcv(args.bars, 100 * (i + 1), cfg.timeframe, seed=i)
        else:
            df = fetch_ohlcv(make_exchange(cfg.exchange), sym, cfg.timeframe, limit=args.bars)
        print(f"\n=== {sym} ({len(df)}本, {df.index[0]} – {df.index[-1]}) ===")
        if args.grid:
            print(grid_search(df, cfg.strategy, cfg.risk, cash=cfg.starting_cash).to_string(index=False))
            continue
        r = backtest(df, cfg.strategy, cfg.risk, cfg.starting_cash)
        bh = df.close.iloc[-1] / df.close.iloc[0] - 1
        print(f"  最終資産     {r['end_equity']:,.2f}  (開始 {r['start_equity']:,.2f})")
        print(f"  リターン     {r['total_return']:+.2%}   （ガチホ {bh:+.2%}）")
        print(f"  最大DD       {r['max_drawdown']:.2%}")
        print(f"  シャープ     {r['sharpe']:.2f}")
        print(f"  取引数/勝率  {r['trades']} / {r['win_rate']:.1%}")
        print(f"  手数料合計   {r['fees']:,.2f}")


def cmd_run(args, cfg):
    import uvicorn

    from .dashboard import create_app
    from .engine import build_engine
    from .scheduler import start_scheduler

    engine = build_engine(cfg, offline=args.offline)
    engine._event(f"起動 mode={engine.broker.mode} offline={args.offline}")
    start_scheduler(engine, step_feed=args.offline)
    print(f"ダッシュボード: http://{cfg.dashboard_host}:{cfg.dashboard_port}  (mode={engine.broker.mode})")
    uvicorn.run(create_app(engine), host=cfg.dashboard_host, port=cfg.dashboard_port,
                log_level="warning")


def cmd_demo(args, cfg):
    """オフラインの疑似相場で一晩分（N本）を一気に回し、レビューを出す。"""
    from datetime import timedelta

    from .engine import build_engine
    from .report import daily_review

    engine = build_engine(cfg, offline=True)
    for _ in range(args.bars):
        engine.feed.step()
        engine.scan()
    st = engine.status()
    print(json.dumps({k: v for k, v in st.items() if k != "positions"}, ensure_ascii=False,
                     indent=2, default=str))
    r = daily_review(engine.db, st, day=engine.ts + timedelta(days=1))
    print(f"レビュー: {r['path']}")


def cmd_review(args, cfg):
    from .engine import Engine
    from .broker import PaperBroker
    from .report import daily_review
    from .storage import Storage

    db = Storage(cfg.db_path)
    eng = Engine(cfg, db, PaperBroker())
    print(daily_review(db, eng.status())["path"])


def main():
    p = argparse.ArgumentParser(prog="bot")
    p.add_argument("--config", default="config.yaml")
    sub = p.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("backtest")
    b.add_argument("--offline", action="store_true", help="合成データで検証")
    b.add_argument("--grid", action="store_true", help="パラメータ総当たり")
    b.add_argument("--bars", type=int, default=1000)
    r = sub.add_parser("run")
    r.add_argument("--offline", action="store_true", help="合成データでペーパー稼働")
    d = sub.add_parser("demo")
    d.add_argument("--bars", type=int, default=96 * 3)
    sub.add_parser("review")
    args = p.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    cfg = load_config(args.config)
    {"backtest": cmd_backtest, "run": cmd_run, "demo": cmd_demo, "review": cmd_review}[args.cmd](args, cfg)


if __name__ == "__main__":
    main()
