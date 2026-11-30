"""Deterministic breakout tickets. All price levels use the instrument's tick size."""
from datetime import datetime, timezone, timedelta
from decimal import Decimal, ROUND_CEILING, ROUND_FLOOR
from math import isfinite
from .vendor.trader_skill.screen import screen

REFERENCE = ("high[1]", "low[1]", "close[1]", "EMA20[1]", "EMA50[1]", "ATR[1]", "time[1]")


def positive(value):
    return isinstance(value, (int, float)) and isfinite(value) and value > 0


def evaluate(bar, quote, interval, now, news_block, symbol):
    """Use a completed trend bar for levels and require fresh trade and BBO confirmation."""
    ticket = {"state":"wait","reason":"","levels":None,"checked_at":now,"expires_at":None,
              "quote_at":None,"bid":None,"ask":None,"last":None,"screen":None}

    def finish(reason,state="wait"):
        return dict(ticket,state=state,reason=reason)

    for key, out in (("bid","bid"),("ask","ask"),("close|1","last")):
        if positive(quote.get(key)):
            ticket[out]=quote[key]
    minute=quote.get("time|1")
    if positive(minute):
        ticket["quote_at"]=datetime.fromtimestamp(minute,timezone.utc)
    if not all(positive(bar.get(k)) for k in (*REFERENCE,"time","high","low")):
        return finish("The provider has no complete reference candle and volatility reading for this interval.","blocked")
    seconds={"60":3600,"240":14400,"1D":86400}[interval]
    start=datetime.fromtimestamp(bar["time"],timezone.utc)
    if not start<=now<start+timedelta(seconds=seconds):
        return finish("The latest analysis candle is outside the selected trading interval.","blocked")
    if not 0 < bar["time"]-bar["time[1]"] <= seconds*1.1:
        return finish("The reference candle is separated by a session gap.","blocked")
    if quote.get("update_mode")!="streaming" or not ticket["quote_at"] or not 0<=(now-ticket["quote_at"]).total_seconds()<90:
        return finish("A fresh, streaming one-minute price is required. The feed is delayed, stale or closed.","blocked")
    if not all(positive(quote.get(k)) for k in ("minmov","pricescale","bid","ask","close|1")) or quote["ask"]<quote["bid"]:
        return finish("A valid two-sided quote and tick size are required.","blocked")
    ticket["expires_at"]=min(now+timedelta(seconds=20),ticket["quote_at"]+timedelta(seconds=90),start+timedelta(seconds=seconds))
    close,fast,slow=(bar[k] for k in ("close[1]","EMA20[1]","EMA50[1]"))
    if close>fast>slow:
        long=True
    elif close<fast<slow:
        long=False
    else:
        return finish("The last completed candle and its 20/50 EMAs did not align.")
    dec=lambda n: Decimal(str(n))
    tick=dec(quote["minmov"])/dec(quote["pricescale"])
    def snap(price,up):
        return (price/tick).to_integral_value(rounding=ROUND_CEILING if up else ROUND_FLOOR)*tick
    high,low,atr=(dec(bar[k]) for k in ("high[1]","low[1]","ATR[1]"))
    if low>high or not low<=dec(close)<=high:
        return finish("Inconsistent reference-candle data.","blocked")
    entry=snap(high+tick,True) if long else snap(low-tick,False)
    stop=snap(low-tick,False) if long else snap(high+tick,True)
    risk=abs(entry-stop)
    sign=1 if long else -1
    limit=snap(entry+sign*min(atr,risk)/10,not long)
    target=limit+sign*2*abs(limit-stop)
    if min(entry,stop,limit,target)<=0:
        return finish("This setup has no valid positive-price target.")
    ticket["levels"]={"direction":"Long" if long else "Short","trigger":float(entry),"limit":float(limit),
                      "stop":float(stop),"target":float(target),"reference_at":datetime.fromtimestamp(bar["time[1]"],timezone.utc)}
    bid,ask,last=(dec(quote[k]) for k in ("bid","ask","close|1"))
    price=ask if long else bid
    metrics={"ticker":symbol,"risk_atr":float(risk/atr),"spread_pct_risk":float(100*(ask-bid)/risk),
             "trade_beyond_trigger_ticks":float(sign*(last-entry)/tick),
             "quote_beyond_trigger_ticks":float(sign*(price-entry)/tick),
             "remaining_band_ticks":float(sign*(limit-price)/tick)}
    rules=[("risk_atr","between",[0.25,2]),("spread_pct_risk","<=",10),
           ("trade_beyond_trigger_ticks",">=",0),("quote_beyond_trigger_ticks",">=",0),("remaining_band_ticks",">=",0)]
    spec={"rules":[{"metric":key,"op":op,"value":v} for key,op,v in rules]}
    verdict=screen([metrics],spec)[0]
    ticket["screen"]={k:verdict[k] for k in ("passed","passes","fails")}
    if (long and dec(bar["low"])<=stop) or (not long and dec(bar["high"])>=stop):
        price_seen=bar["low"] if long else bar["high"]
        return finish(f"This candle reached {price_seen}, crossing the invalidation level {stop}.","invalidated")
    if (long and dec(bar["high"])>=target) or (not long and dec(bar["low"])<=target):
        return finish(f"This candle already reached the projected target {target}.","invalidated")
    if news_block:
        return finish(news_block,"blocked")
    if not verdict["passed"]:
        if not atr/4<=risk<=2*atr:
            return finish("Reference-candle risk is outside the 0.25–2 ATR filter.")
        if ask-bid>risk/10:
            return finish("The quoted spread exceeds 10% of trigger-to-stop risk.","blocked")
        if sign*(price-limit)>0:
            return finish("Price has moved beyond the entry band. Waiting for a new price check.")
        return finish("Waiting for the last trade and executable side of the quote to cross the trigger.","watch")
    return dict(finish("The completed-bar trend, breakout, spread and news checks passed.","qualified"),
                entry_quote=float(price),risk_per_unit=float(abs(price-stop)),gross_rr=float(abs(target-price)/abs(price-stop)))
