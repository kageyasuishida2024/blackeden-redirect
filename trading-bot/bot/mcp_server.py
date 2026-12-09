"""MCPサーバー：Claude等のAIエージェントからボットを操作する（pip install mcp）。

起動:  python -m bot.mcp_server
Claude Code への登録:  claude mcp add trading-bot -- python -m bot.mcp_server

注意: 発注ツールは意図的に提供しない。AIは状態確認・検証・停止のみ行える。
"""
from __future__ import annotations

from .config import load_config
from .storage import Storage


def main():  # pragma: no cover - mcp任意
    from mcp.server.fastmcp import FastMCP

    cfg = load_config()
    db = Storage(cfg.db_path)
    mcp = FastMCP("trading-bot")

    @mcp.tool()
    def recent_fills(limit: int = 20) -> list[dict]:
        """直近の約定一覧"""
        return db.query_df("SELECT * FROM fills ORDER BY ts DESC LIMIT ?", [limit]) \
            .astype(str).to_dict("records")

    @mcp.tool()
    def failed_orders(limit: int = 20) -> list[dict]:
        """失敗・状態不明の注文"""
        return db.query_df("SELECT * FROM orders WHERE status <> 'filled' ORDER BY ts DESC LIMIT ?",
                           [limit]).astype(str).to_dict("records")

    @mcp.tool()
    def equity_summary() -> dict:
        """資産推移の要約（開始・最新・最大ドローダウン）"""
        df = db.query_df("SELECT ts, equity FROM equity ORDER BY ts")
        if df.empty:
            return {}
        dd = (1 - df.equity / df.equity.cummax()).max()
        return {"start": float(df.equity.iloc[0]), "latest": float(df.equity.iloc[-1]),
                "max_drawdown": float(dd), "points": len(df)}

    @mcp.tool()
    def run_backtest(symbol_index: int = 0, bars: int = 1000, fast_ma: int = 20,
                     slow_ma: int = 50) -> dict:
        """合成データでパラメータを検証する"""
        from dataclasses import replace

        from .backtest import backtest
        from .data import synthetic_ohlcv

        df = synthetic_ohlcv(bars, seed=symbol_index)
        r = backtest(df, replace(cfg.strategy, fast_ma=fast_ma, slow_ma=slow_ma), cfg.risk,
                     cfg.starting_cash)
        return {k: r[k] for k in ("total_return", "max_drawdown", "sharpe", "trades",
                                  "win_rate", "fees")}

    @mcp.tool()
    def emergency_stop() -> str:
        """STOPファイルを作成し、稼働中のボットの新規発注を止める"""
        from pathlib import Path

        Path("STOP").write_text("stopped via MCP\n")
        return "STOPファイルを作成しました。次のスキャンで新規発注が停止します。"

    mcp.run()


if __name__ == "__main__":
    main()
