from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

import yaml


@dataclass
class StrategyConfig:
    fast_ma: int = 20
    slow_ma: int = 50
    rsi_period: int = 14
    rsi_entry_max: float = 70
    rsi_exit: float = 80
    atr_period: int = 14
    stop_atr: float = 2.0
    take_profit_atr: float = 4.0


@dataclass
class RiskConfig:
    risk_per_trade: float = 0.01
    max_position_pct: float = 0.25
    max_total_exposure: float = 0.75
    max_daily_loss_pct: float = 0.03
    max_drawdown_pct: float = 0.15
    max_open_positions: int = 3
    fee_rate: float = 0.001
    slippage: float = 0.0005


@dataclass
class ScheduleConfig:
    scan_seconds: int = 60
    account_check_minutes: int = 5
    daily_review_hour: int = 0


@dataclass
class Config:
    mode: str = "paper"
    exchange: str = "binance"
    symbols: list[str] = field(default_factory=lambda: ["BTC/USDT"])
    timeframe: str = "15m"
    quote_currency: str = "USDT"
    starting_cash: float = 1000.0
    strategy: StrategyConfig = field(default_factory=StrategyConfig)
    risk: RiskConfig = field(default_factory=RiskConfig)
    schedule: ScheduleConfig = field(default_factory=ScheduleConfig)
    db_path: str = "data/bot.duckdb"
    dashboard_host: str = "127.0.0.1"
    dashboard_port: int = 8000

    @property
    def is_live(self) -> bool:
        return self.mode == "live"


def load_config(path: str | Path = "config.yaml") -> Config:
    path = Path(path)
    raw: dict = {}
    if path.exists():
        raw = yaml.safe_load(path.read_text()) or {}
    elif Path("config.example.yaml").exists():
        raw = yaml.safe_load(Path("config.example.yaml").read_text()) or {}

    cfg = Config(
        mode=raw.get("mode", "paper"),
        exchange=raw.get("exchange", "binance"),
        symbols=raw.get("symbols", ["BTC/USDT"]),
        timeframe=raw.get("timeframe", "15m"),
        quote_currency=raw.get("quote_currency", "USDT"),
        starting_cash=float(raw.get("starting_cash", 1000)),
        strategy=StrategyConfig(**raw.get("strategy", {})),
        risk=RiskConfig(**raw.get("risk", {})),
        schedule=ScheduleConfig(**raw.get("schedule", {})),
        db_path=raw.get("storage", {}).get("db_path", "data/bot.duckdb"),
        dashboard_host=raw.get("dashboard", {}).get("host", "127.0.0.1"),
        dashboard_port=int(raw.get("dashboard", {}).get("port", 8000)),
    )

    if cfg.mode not in ("paper", "live"):
        raise ValueError(f"mode は paper か live: {cfg.mode}")
    # 実発注は設定ファイルだけでは有効にならない。環境変数での二重確認を必須にする。
    if cfg.is_live and os.environ.get("BOT_ALLOW_LIVE") != "yes":
        raise RuntimeError(
            "mode: live ですが BOT_ALLOW_LIVE=yes が設定されていません。"
            "まずペーパートレードで一巡検証してから有効にしてください。"
        )
    return cfg
