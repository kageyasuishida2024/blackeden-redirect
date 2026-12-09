"""日次レビュー。総損益だけでなく、実現損益・保有・手数料・失敗注文を分けて資金の動きを照合する。"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path

import pandas as pd

from .storage import Storage


def daily_review(db: Storage, engine_status: dict, day: datetime | None = None,
                 out_dir: str = "reports") -> dict:
    day = (day or datetime.now(timezone.utc).replace(tzinfo=None)).replace(hour=0, minute=0, second=0, microsecond=0)
    start, end = day - timedelta(days=1), day
    params = [start, end]

    fills = db.query_df("SELECT * FROM fills WHERE ts >= ? AND ts < ? ORDER BY ts", params)
    orders = db.query_df("SELECT * FROM orders WHERE ts >= ? AND ts < ? ORDER BY ts", params)
    eq = db.query_df("SELECT * FROM equity WHERE ts >= ? AND ts < ? ORDER BY ts", params)

    realized = float(fills.realized_pnl.sum()) if not fills.empty else 0.0
    fees = float(fills.fee.sum()) if not fills.empty else 0.0
    failed = orders[orders.status != "filled"] if not orders.empty else orders
    eq_start = float(eq.equity.iloc[0]) if not eq.empty else None
    eq_end = float(eq.equity.iloc[-1]) if not eq.empty else None
    change = (eq_end - eq_start) if eq_start is not None else 0.0
    # 照合：資産変化 = 実現損益 − 手数料 + 含み損益の変化 （残差が大きければ記録漏れの疑い）
    unrealized_change = change - (realized - fees)

    review = {
        "period": f"{start:%Y-%m-%d} 00:00 – {end:%Y-%m-%d} 00:00 UTC",
        "equity_start": eq_start,
        "equity_end": eq_end,
        "equity_change": change,
        "realized_pnl": realized,
        "fees_paid": fees,
        "unrealized_change": unrealized_change,
        "fills": int(len(fills)),
        "orders": int(len(orders)),
        "failed_orders": failed[["ts", "symbol", "side", "qty", "status", "error"]].to_dict("records")
        if not failed.empty else [],
        "open_positions": engine_status.get("positions", []),
        "halted": engine_status.get("halted"),
    }
    Path(out_dir).mkdir(exist_ok=True)
    path = Path(out_dir) / f"review_{start:%Y%m%d}.md"
    path.write_text(_to_markdown(review, fills))
    review["path"] = str(path)
    return review


def _to_markdown(r: dict, fills: pd.DataFrame) -> str:
    f = lambda v: "-" if v is None else f"{v:,.2f}"  # noqa: E731
    lines = [
        f"# 日次レビュー {r['period']}", "",
        "| 項目 | 値 |", "|---|---|",
        f"| 資産（開始→終了） | {f(r['equity_start'])} → {f(r['equity_end'])} |",
        f"| 資産変化 | {f(r['equity_change'])} |",
        f"| 実現損益（手数料前） | {f(r['realized_pnl'])} |",
        f"| 支払手数料 | {f(r['fees_paid'])} |",
        f"| 含み損益の変化 | {f(r['unrealized_change'])} |",
        f"| 約定 / 注文 | {r['fills']} / {r['orders']} |",
        f"| 失敗・未確認注文 | {len(r['failed_orders'])} |",
        f"| 停止状態 | {'停止中' if r['halted'] else '稼働'} |", "",
        "## 保有ポジション", "",
    ]
    if r["open_positions"]:
        lines += ["| 銘柄 | 数量 | 建値 | 現在値 | 損切り | 利確 |", "|---|---|---|---|---|---|"]
        for p in r["open_positions"]:
            lines.append(f"| {p['symbol']} | {p['qty']:.6f} | {f(p['avg_price'])} | "
                         f"{f(p['price'])} | {f(p['stop'])} | {f(p['take_profit'])} |")
    else:
        lines.append("なし")
    lines += ["", "## 失敗・未確認注文", ""]
    lines += [f"- {o['ts']} {o['symbol']} {o['side']} {o['qty']:.6f} {o['status']}: {o['error']}"
              for o in r["failed_orders"]] or ["なし"]
    lines += ["", "## 約定明細", ""]
    if not fills.empty:
        lines.append(fills[["ts", "symbol", "side", "qty", "price", "fee", "realized_pnl"]]
                     .to_markdown(index=False) if _has_tabulate() else fills.to_string(index=False))
    else:
        lines.append("なし")
    return "\n".join(lines) + "\n"


def _has_tabulate() -> bool:
    try:
        import tabulate  # noqa: F401

        return True
    except ImportError:
        return False


def quantstats_report(equity: pd.Series, out: str = "reports/quantstats.html"):  # pragma: no cover
    """QuantStatsのHTMLレポート（pip install quantstats）。"""
    import quantstats as qs

    daily = equity.resample("1D").last().pct_change().dropna()
    Path(out).parent.mkdir(exist_ok=True)
    qs.reports.html(daily, output=out, title="Bot Performance")
    return out
