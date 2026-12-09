"""ダッシュボード：TradingView Lightweight Chartsでローソク足と約定マーカーを表示。"""
from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles

from .engine import Engine


def create_app(engine: Engine) -> FastAPI:
    app = FastAPI(title="Trading Terminal")
    db = engine.db
    app.mount("/static", StaticFiles(directory=Path(__file__).parent / "static"), name="static")

    @app.get("/", response_class=HTMLResponse)
    def index():
        return HTML.replace("__SYMBOLS__", ",".join(engine.cfg.symbols))

    @app.get("/api/status")
    def status():
        return engine.status()

    @app.get("/api/candles")
    def candles(symbol: str, limit: int = 500):
        df = db.load_candles(symbol, limit)
        return [{"time": int(ts.timestamp()), "open": r.open, "high": r.high, "low": r.low,
                 "close": r.close} for ts, r in df.iterrows()]

    @app.get("/api/fills")
    def fills(symbol: str):
        df = db.query_df("SELECT ts, side, qty, price, realized_pnl FROM fills WHERE symbol=? "
                         "ORDER BY ts", [symbol])
        return [{"time": int(r.ts.timestamp()), "side": r.side, "qty": r.qty, "price": r.price,
                 "pnl": r.realized_pnl} for r in df.itertuples()]

    @app.get("/api/equity")
    def equity():
        df = db.query_df("SELECT ts, equity FROM equity ORDER BY ts")
        df = df.drop_duplicates("ts", keep="last")
        return [{"time": int(r.ts.timestamp()), "value": r.equity} for r in df.itertuples()]

    @app.get("/api/events")
    def events(limit: int = 50):
        df = db.query_df("SELECT ts, level, message FROM events ORDER BY ts DESC LIMIT ?", [limit])
        return [{"ts": str(r.ts)[:19], "level": r.level, "message": r.message}
                for r in df.itertuples()]

    @app.post("/api/halt")
    def halt():
        engine.risk.state.halted, engine.risk.state.halt_reason = True, "ダッシュボードから手動停止"
        return engine.status()

    @app.post("/api/resume")
    def resume():
        engine.risk.state.halted, engine.risk.state.halt_reason = False, ""
        engine.risk.state.blocked_symbols.clear()
        engine.risk.state.peak_equity = engine.pf.equity(engine.prices)
        return engine.status()

    return app


HTML = r"""<!DOCTYPE html>
<html lang="ja"><head><meta charset="utf-8"><title>Trading Terminal</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<script src="/static/lightweight-charts.standalone.production.js"></script>
<style>
:root{--bg:#0d1117;--panel:#161b22;--line:#30363d;--fg:#e6edf3;--mute:#8b949e;--up:#26a69a;--down:#ef5350}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.4 system-ui,sans-serif}
header{display:flex;gap:16px;align-items:center;padding:10px 16px;border-bottom:1px solid var(--line);flex-wrap:wrap}
h1{font-size:16px;margin:0}.badge{padding:2px 8px;border-radius:4px;font-size:12px;font-weight:600}
.paper{background:#1f6feb33;color:#58a6ff}.live{background:#da363333;color:#ff7b72}
.halted{background:#da3633;color:#fff}.ok{background:#23863633;color:#3fb950}
main{display:grid;grid-template-columns:1fr 340px;gap:12px;padding:12px}
@media(max-width:900px){main{grid-template-columns:1fr}}
.card{background:var(--panel);border:1px solid var(--line);border-radius:6px;padding:12px}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;margin-bottom:12px}
.kpi .l{color:var(--mute);font-size:12px}.kpi .v{font-size:18px;font-variant-numeric:tabular-nums}
#chart,#eq{width:100%}#chart{height:420px}#eq{height:160px}
table{width:100%;border-collapse:collapse;font-size:12px;font-variant-numeric:tabular-nums}
td,th{padding:4px;border-bottom:1px solid var(--line);text-align:right}td:first-child,th:first-child{text-align:left}
.pos{color:var(--up)}.neg{color:var(--down)}select,button{background:var(--panel);color:var(--fg);border:1px solid var(--line);border-radius:4px;padding:4px 10px}
button.danger{border-color:var(--down);color:var(--down)}
#events{max-height:300px;overflow:auto;font-size:12px}#events div{padding:3px 0;border-bottom:1px solid var(--line)}
.ERROR{color:var(--down)}.WARN{color:#d29922}h2{font-size:13px;margin:0 0 8px;color:var(--mute)}
</style></head><body>
<header><h1>自動売買ターミナル</h1><span id="mode" class="badge"></span><span id="state" class="badge"></span>
<select id="sym"></select><span style="flex:1"></span>
<button class="danger" onclick="post('halt')">緊急停止</button><button onclick="post('resume')">再開</button></header>
<main><section>
<div class="kpis">
<div class="card kpi"><div class="l">資産</div><div class="v" id="k-eq">-</div></div>
<div class="card kpi"><div class="l">現金</div><div class="v" id="k-cash">-</div></div>
<div class="card kpi"><div class="l">実現損益</div><div class="v" id="k-real">-</div></div>
<div class="card kpi"><div class="l">含み損益</div><div class="v" id="k-unreal">-</div></div>
<div class="card kpi"><div class="l">支払手数料</div><div class="v" id="k-fee">-</div></div></div>
<div class="card"><div id="chart"></div></div>
<div class="card" style="margin-top:12px"><h2>資産推移</h2><div id="eq"></div></div>
</section><aside>
<div class="card"><h2>保有ポジション</h2><table id="pos"></table></div>
<div class="card" style="margin-top:12px"><h2>イベントログ</h2><div id="events"></div></div>
</aside></main>
<script>
const SYMBOLS="__SYMBOLS__".split(","), $=id=>document.getElementById(id);
const fmt=v=>v==null?"-":Number(v).toLocaleString(undefined,{maximumFractionDigits:2});
const sign=(el,v)=>{el.textContent=fmt(v);el.className="v "+(v>0?"pos":v<0?"neg":"")};
SYMBOLS.forEach(s=>$("sym").add(new Option(s,s)));
const opt={layout:{background:{color:"#161b22"},textColor:"#8b949e"},grid:{vertLines:{color:"#21262d"},horzLines:{color:"#21262d"}},timeScale:{timeVisible:true}};
const chart=LightweightCharts.createChart($("chart"),opt);
const candles=chart.addCandlestickSeries({upColor:"#26a69a",downColor:"#ef5350",borderVisible:false,wickUpColor:"#26a69a",wickDownColor:"#ef5350"});
const eqChart=LightweightCharts.createChart($("eq"),opt);
const eqLine=eqChart.addAreaSeries({lineColor:"#58a6ff",topColor:"#58a6ff44",bottomColor:"#58a6ff05"});
new ResizeObserver(()=>{chart.applyOptions({width:$("chart").clientWidth});eqChart.applyOptions({width:$("eq").clientWidth})}).observe(document.body);
const get=u=>fetch(u).then(r=>r.json());
async function post(a){await fetch("/api/"+a,{method:"POST"});refresh()}
async function refresh(){
  const s=$("sym").value, enc=encodeURIComponent(s);
  const [st,c,f,eq,ev]=await Promise.all([get("/api/status"),get("/api/candles?symbol="+enc),get("/api/fills?symbol="+enc),get("/api/equity"),get("/api/events")]);
  $("mode").textContent=st.mode.toUpperCase();$("mode").className="badge "+st.mode;
  $("state").textContent=st.halted?"停止中: "+st.halt_reason:"稼働中";$("state").className="badge "+(st.halted?"halted":"ok");
  $("k-eq").textContent=fmt(st.equity);$("k-cash").textContent=fmt(st.cash);
  sign($("k-real"),st.realized_pnl);sign($("k-unreal"),st.unrealized_pnl);$("k-fee").textContent=fmt(st.fees_paid);
  candles.setData(c);
  const t0=c.length?c[0].time:0;
  candles.setMarkers(f.filter(x=>x.time>=t0).map(x=>{
    // マーカーは約定時刻を含む足に寄せる
    let bar=c.reduce((a,b)=>b.time<=x.time?b:a,c[0]);
    return {time:bar.time,position:x.side==="buy"?"belowBar":"aboveBar",color:x.side==="buy"?"#26a69a":"#ef5350",
      shape:x.side==="buy"?"arrowUp":"arrowDown",text:(x.side==="buy"?"買 ":"売 ")+fmt(x.price)}}));
  eqLine.setData(eq);
  $("pos").innerHTML="<tr><th>銘柄</th><th>数量</th><th>建値</th><th>損益</th></tr>"+st.positions.map(p=>{
    const pnl=(p.price-p.avg_price)*p.qty;return `<tr><td>${p.symbol}</td><td>${p.qty.toFixed(5)}</td><td>${fmt(p.avg_price)}</td><td class="${pnl>=0?"pos":"neg"}">${fmt(pnl)}</td></tr>`}).join("")||"<tr><td>なし</td></tr>";
  $("events").innerHTML=ev.map(e=>`<div class="${e.level}">${e.ts.slice(5)} ${e.message}</div>`).join("");
}
$("sym").onchange=refresh;refresh();setInterval(refresh,5000);
</script></body></html>"""
