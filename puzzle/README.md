# ジュエル・アルケミー（仮）— 5マッチパズル × 会話シーン プロトタイプ

ビルド不要の素の HTML/CSS/JavaScript（ES Modules）で作った、マッチ3系パズルの土台です。
キャラクター・会話・レベルはすべて `data/*.json` で管理しているので、コードを触らずに
ストーリーやステージを増やしていけます。

## 起動

`fetch` で JSON を読むため、`index.html` を直接開くのではなくローカルサーバー経由で開いてください。

```bash
cd puzzle
python3 -m http.server 8000
# → http://localhost:8000/
```

GitHub Pages に置けば `https://<ドメイン>/puzzle/` でそのまま動きます。

### 制作用 URL パラメータ

| URL | 内容 |
| --- | --- |
| `?debug` | 全ノード解放＋データ警告をポップアップ表示 |
| `?level=1-3` | そのレベルを直接開く |
| `?scene=prologue` | 会話シーンだけ再生 |

コンソールから `__app` でアプリ本体にアクセスできます（例: `__app.screen.game.movesLeft = 99`）。

## パズルのルール（実装済み）

- 隣り合うピースを入れ替え、同色3つ以上でマッチ。マッチしない入れ替えは元に戻る
- **4直線 → ライン**（1行 or 1列を消す。プレイヤーの手なら入れ替え方向、連鎖なら並びと垂直）
- **L字・T字 → ボム**（周囲3x3を爆発 → 落下後にもう一度爆発）
- **5直線 → レインボー**（入れ替えた相手と同じ色を全消し）
- 特殊ピース同士の組み合わせ
  - ライン＋ライン：十字消し
  - ライン＋ボム：3行＋3列
  - ボム＋ボム：5x5を2回
  - レインボー＋ライン／ボム：その色がすべてライン／ボムになって発動
  - レインボー＋レインボー：盤面全消し
- 連鎖倍率、落下・補充、穴のある盤面、詰み時の自動シャッフル、放置時のヒント
- クリア時ボーナス：残り手数ぶんラインピースを作って一斉発動
- 手数切れ時の「+5手で続ける」

### ギミック・目標

| 目標 `goals[].type` | 内容 |
| --- | --- |
| `score` | 手数を使い切った時点で `stars[0]` 以上ならクリア |
| `collect` | 指定色 `color`(0-5) を `count` 個消す |
| `jelly` | ゼリー（1層/2層）を全部消す |
| `frost` | 霜ブロック（1〜3層）を壊す。隣でのマッチ・特殊効果で削れる |
| `lock` | ロック付きピースを解放する（動かせない＆落下しない） |
| `ingredient` | お宝を最下段（回収口）まで落とす。お宝は消せない |

`score` 以外の目標は、すべて達成した時点でクリアになります（スコアで★の数が決まる）。

## フォルダ構成

```
puzzle/
├─ index.html
├─ css/style.css          … 見た目（:root の変数で色味を一括変更）
├─ data/                  … ★ データベース（ここを編集してゲームを作る）
│   ├─ levels.json        … レベル定義
│   ├─ characters.json    … キャラクター（名前・色・立ち絵・リアクション台詞）
│   ├─ scenes.json        … 会話シーン（ノベルスクリプト）
│   ├─ backgrounds.json   … 背景
│   └─ story.json         … 章とノードの並び（マップ）
├─ js/
│   ├─ core/              … パズルの純粋ロジック（DOM非依存・Node でテスト可）
│   │   ├─ board.js       … 盤面・マッチ判定・落下・有効手探索・シャッフル
│   │   ├─ game.js        … 1レベルの進行（消去・特殊効果・連鎖・目標・勝敗）
│   │   ├─ level.js       … levels.json → 盤面の組み立て
│   │   ├─ constants.js   … 特殊ピース種別・得点表
│   │   └─ rng.js         … シード付き乱数
│   ├─ data/              … db.js（JSON読み込み＋参照チェック） / save.js（localStorage）
│   ├─ ui/                … 盤面描画・会話プレイヤー・立ち絵・モーダル・効果音
│   ├─ screens/           … タイトル / マップ / パズル / 設定
│   └─ app.js             … 画面遷移とストーリー進行
└─ tests/run.js           … ロジックのテスト＋全レベルの自動プレイ
```

`core/` は描画に依存しないので、将来 Canvas/Pixi/Unity 等へ描画を移しても流用できます。
`Game` は `view` オブジェクトの `onSwap / onWave / onFall / onTransform / onShuffle / onBonus`
を await しながら進むので、描画側はこれらを実装するだけで差し替えられます。

## データの書き方

### levels.json

```jsonc
{
  "id": "1-3",                 // story.json から参照するID
  "name": "泉の汚れ",
  "moves": 30,                 // 手数
  "colors": 5,                 // 色数（3〜6）。少ないほど簡単
  "stars": [10000, 30000, 50000],
  "goals": [{ "type": "jelly" }],
  "partner": "sora",           // 画面下に出るキャラ
  "intro": "開始前のひとこと",
  "seed": 123,                 // 任意：固定すると毎回同じ盤面
  "layout": [ "#...I...#", ... ],   // 盤面（下表）。省略で 9x9 全ランダム
  "jelly":  [ ".111.111.", ... ],   // 1/2 = ゼリー層数
  "exits":  [ "...", "..E.." ],     // 任意：お宝の回収口（省略時は各列の最下段）
  "ingredients": { "maxOnBoard": 1, "spawnEvery": 3 },  // お宝の出現ルール
  "events": [ ... ]            // 下記
}
```

layout の文字：

| 文字 | 意味 | 文字 | 意味 |
| --- | --- | --- | --- |
| `.` | ランダムピース | `#` | 穴（マスなし） |
| `0`〜`5` | 指定色のピース | `f` `F` `G` | 霜 1/2/3層 |
| `L` | ロック付きピース | `I` | お宝 |
| `H` `V` | 横/縦ライン | `W` | ボム |
| `B` | レインボー | | |

色番号：0 ハート(赤) / 1 ドロップ(橙) / 2 スター(黄) / 3 リーフ(緑) / 4 スクエア(青) / 5 ヘキサ(紫)

#### レベル内イベント（キャラクター・会話の挿入ポイント）

```jsonc
"events": [
  { "on": "start", "scene": "tut_jelly" },                       // 開始時に会話シーン（初回のみ）
  { "on": "start", "scene": "boss_talk", "always": true },        // 毎回再生
  { "on": "moves", "value": 5, "say": { "char": "lumi", "expr": "sad", "text": "あと5手…！" } },
  { "on": "score", "value": 20000, "say": { ... } },              // スコア到達時
  { "on": "turn",  "value": 3, "scene": "..." },                  // 3手目の後
  { "on": "win",   "say": { ... } },                              // クリア直後
  { "on": "lose",  "scene": "..." }                               // 失敗確定時
]
```

`scene` は全画面の会話、`say` は画面下のキャラの吹き出し（パズルを止めない）。

### story.json

```jsonc
{ "chapters": [ { "id": "ch1", "title": "第1章", "bg": "town", "nodes": [
  { "scene": "prologue" },                                   // 会話だけのノード
  { "level": "1-1", "pre": "シーンID", "post": "シーンID" }    // pre: 初回の開始前 / post: 初回クリア後
]}]}
```

ノードは上から順に1つずつ解放されます（会話は既読、レベルはクリアで完了）。

### characters.json

```jsonc
"lumi": {
  "name": "ルミ", "title": "見習い錬金術師",
  "color": "#ff8fb7",            // 名前欄・仮立ち絵の髪色
  "sub": "#7a4cff",              // 仮立ち絵の服の色
  "expressions": {                // 表情 → 画像パス。空なら仮立ち絵を自動生成
    "normal": "assets/characters/lumi_normal.png",
    "smile": "assets/characters/lumi_smile.png"
  },
  "reactions": {                  // パズル中の吹き出し台詞（ランダム）
    "start": [...], "good": [...], "great": [...], "amazing": [...],
    "special": [...], "combo": [...], "low": [...], "win": [...], "lose": [...]
  }
}
```

仮立ち絵の表情：`normal` `smile` `sad` `angry` `surprised` `think`。
画像を用意したら `assets/characters/` に置いてパスを書くだけで差し替わります（縦長 2:3 推奨・背景透過）。

### scenes.json

```jsonc
"meet_sora": { "title": "先輩技師", "lines": [
  { "bg": "town" },                                         // 背景変更（backgrounds.json のID）
  { "show": "sora", "pos": "right", "expr": "think" },       // 立ち絵を出す left/center/right
  { "char": "sora", "text": "やっぱり来たか、ルミ。" },        // セリフ（立ち絵が無ければ自動表示）
  { "char": "lumi", "expr": "surprised", "text": "先輩！" },  // 表情を変えながら話す
  { "text": "ナレーション" },
  { "choice": [ { "text": "はい", "goto": "yes", "set": { "agreed": true } },
                { "text": "いいえ", "goto": "no" } ] },
  { "label": "yes" },
  { "if": "agreed", "goto": "happy" },                      // フラグ分岐（"is": 値 で値比較）
  { "set": { "metSora": true } },
  { "hide": "sora" },                                        // "all" で全員
  { "effect": "shake" },                                     // shake / flash
  { "wait": 500 },
  { "goto": "end" }, { "label": "end" }
]}
```

フラグはセーブデータに保存され、他のシーンの `if` で参照できます。

### backgrounds.json

`{ "town": { "name": "港町", "css": "linear-gradient(...)" } }` または `"image": "assets/bg/town.jpg"`。

## データチェックとテスト

- 起動時に `db.js` が参照切れ（存在しないレベル/シーン/キャラ/ラベル/背景）をチェックし、コンソールに警告を出します（`?debug` ならポップアップ）
- `node tests/run.js`（または `npm test`）でロジックのテストと、全レベルを各15シードで最後まで自動プレイする検証を実行します

## 今後の拡張ポイント

- 立ち絵・背景・ピース画像の差し替え（`expressions` / `backgrounds.image` / `ui/pieces.js`）
- BGM（`ui/audio.js` に追加）
- 新ギミック：`core/game.js` の `hit()`（ダメージ処理）と `board.js` の `settle()`（落下を止めるか）に追加
- 時間制限レベル、ブースター（ハンマー等）、ライフ制、レベルエディタ
