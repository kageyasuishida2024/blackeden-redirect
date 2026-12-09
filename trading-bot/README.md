# 自動売買ターミナル（ペーパートレード優先）

暗号資産の相場を定期スキャンし、シグナル → リスクチェック → 発注 → 記録 → 日次レビューまでを自動で回すボットです。
**初期設定は模擬売買（paper）**。実発注は二重の確認をしないと有効になりません。

> ⚠️ 「一晩で $69 → $13,370」のような結果は現実的ではありません（約19,000%）。
> 自動売買は損失も自動で出します。必ずバックテスト → ペーパーで一巡 → 少額ライブ、の順に進めてください。

## 構成

| 役割 | 使用ライブラリ | ファイル |
|---|---|---|
| 相場データ（REST / WebSocket） | CCXT / Cryptofeed（任意） | `bot/data.py` |
| 取引所への発注・残高照会 | CCXT | `bot/broker.py` |
| 指標計算（RSI・MACD・MA・ATR） | TA-Lib（無ければpandas実装） | `bot/indicators.py` |
| 売買シグナル | — | `bot/strategy.py` |
| リスク管理（サイズ・損失上限・キルスイッチ） | — | `bot/risk.py` |
| 売買エンジン | — | `bot/engine.py` |
| バックテスト／パラメータ探索 | 自前 ＋ VectorBT（任意） | `bot/backtest.py` |
| ポートフォリオ配分 | skfolio（無ければ逆ボラ加重） | `bot/allocation.py` |
| 記録（注文・約定・資産・板） | DuckDB | `bot/storage.py` |
| 定期実行 | APScheduler | `bot/scheduler.py` |
| 日次レビュー | QuantStats（任意） | `bot/report.py` |
| ダッシュボード（ローソク足＋約定マーカー） | Lightweight Charts ＋ FastAPI | `bot/dashboard.py` |
| AIエージェント連携 | MCP（任意） | `bot/mcp_server.py` |
| Freqtrade で動かす場合 | Freqtrade | `strategies/TrendRsiAtr.py` |

## 使い方

```bash
cd trading-bot
pip install -r requirements.txt
cp config.example.yaml config.yaml      # 銘柄・時間足・リスク設定を編集

# 1. 合成データで動作確認（ネット不要）
python -m bot.cli backtest --offline
python -m bot.cli demo                  # 疑似相場で約3日分を高速実行し、レビューを reports/ に出力

# 2. 実データでバックテスト（APIキー不要）
python -m bot.cli backtest
python -m bot.cli backtest --grid       # MA期間の総当たり

# 3. ペーパートレード（実相場・模擬約定）＋ダッシュボード
python -m bot.cli run                   # http://127.0.0.1:8000
python -m bot.cli run --offline         # ネット無しで疑似相場

# 日次レビュー（スケジューラが毎日自動作成。手動でも可）
python -m bot.cli review
```

### ライブ（実発注）に切り替える場合

ペーパーで最低1サイクル（数週間）回してからにしてください。

1. 取引所でAPIキーを作成。**出金権限は付けない**。可能ならIP制限を掛ける。
2. `config.yaml` で `mode: live`
3. 環境変数を設定して起動：
   ```bash
   export EXCHANGE_API_KEY=... EXCHANGE_API_SECRET=...
   export BOT_ALLOW_LIVE=yes
   python -m bot.cli run
   ```

## 安全装置

- **ハードリミット**：1トレードの許容損失（既定1%）、1銘柄の上限（25%）、合計エクスポージャ（75%）、同時保有数
- **日次損失上限**（既定3%）に達するとその日は新規エントリー停止
- **最大ドローダウン**（既定15%）でキルスイッチ。ダッシュボードの「再開」を押すまで止まったまま
- **注文状態が不明なら再発注しない**：タイムアウト時はクライアント注文IDで照会のみ。それでも不明ならその銘柄をブロック
- **手動停止**：ダッシュボードの「緊急停止」、または作業ディレクトリに `STOP` ファイルを置く
- 決済（損切り）は停止中でも実行される
- MCPサーバーは**発注ツールを持たない**（AIは状態確認・検証・停止のみ）

## 日次レビューの見方

総損益だけでなく、次を分けて表示し、資産の変化と突き合わせます。

```
資産変化 = 実現損益 − 支払手数料 + 含み損益の変化
```

- 実現損益（手数料前）
- 支払手数料
- 保有ポジション（建値・現在値・損切り・利確）
- 失敗・未確認の注文

## MCP 連携

```bash
pip install mcp
claude mcp add trading-bot -- python -m bot.mcp_server
```

ツール: `recent_fills` / `failed_orders` / `equity_summary` / `run_backtest` / `emergency_stop`

## テスト

```bash
pip install pytest && python -m pytest -q tests
```

## 戦略の中身

- エントリー：短期MAが長期MAを上抜け（またはMACDヒストグラムがプラス転換）かつ RSI < 70
- 損切り：建値 − ATR×2、利確：建値 + ATR×4
- 決済シグナル：短期MA < 長期MA、または RSI > 80
- シグナルは確定足のみで判定（未確定足は使わない）。バックテストは次の足の始値で約定

これは出発点の例です。利益を保証するものではありません。

---
`bot/static/lightweight-charts.standalone.production.js` は TradingView Lightweight Charts（Apache-2.0、`bot/static/LICENSE-lightweight-charts`）。
