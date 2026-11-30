"""Refresh international public catalogs independently of member activity."""
import asyncio
import json
import logging
import os
import re
from collections import defaultdict
from contextlib import asynccontextmanager
from datetime import date, timedelta
from uuid import NAMESPACE_URL, uuid5
from xml.etree import ElementTree

import httpx
from sqlalchemy import text
from .db import engine
from . import etfs

ECB = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml"
PRICES = "https://prices.openfoodfacts.org/api/v1/prices"
log = logging.getLogger(__name__)


def fetch(url, **kwargs):
    response = httpx.get(url, timeout=30, **kwargs)
    response.raise_for_status()
    return response


def currencies(conn):
    series = defaultdict(list)
    for day in ElementTree.fromstring(fetch(ECB).content).iter():
        if "time" in day.attrib:
            for quote in day:
                series[quote.attrib["currency"]].append(dict(date=day.attrib["time"], price=float(quote.attrib["rate"])))
    if not series:
        raise ValueError("Empty ECB response")
    for currency, points in series.items():
        points.sort(key=lambda p: p["date"])
        conn.execute(text("""insert into market_assets(symbol,name,asset_class,price,currency,description,risk_note,
            source_kind,source_name,source_url,as_of,history) values (:symbol,:name,'Forex',:price,:currency,
            'Units of quote currency per euro.','Reference rate for information only.',
            'imported','European Central Bank',:url,:date,cast(:history as jsonb))
            on conflict(symbol) do update set price=excluded.price, as_of=excluded.as_of,history=excluded.history
            where market_assets.as_of<=excluded.as_of"""), dict(symbol="ECB.EUR/"+currency, name="Euro / "+currency,
            currency=currency, url=ECB, history=json.dumps(points), **points[-1]))
    return len(series)


def groceries(conn):
    cutoff = date.today()-timedelta(days=14)
    items = fetch(PRICES, params={"size":100,"order_by":"-created","date__gte":cutoff.isoformat()}).json()["items"]
    count = 0
    for item in items:
        product, location = item.get("product") or {}, item.get("location") or {}
        barcode = str(product.get("code",""))
        if not (product.get("source") == "off" and re.fullmatch(r"[0-9]{4,20}",barcode)
                and product.get("product_name") and location.get("osm_name") and item.get("price") is not None
                and not item.get("duplicate_of") and cutoff <= date.fromisoformat(item["date"]) <= date.today()):
            continue
        key = "off:"+barcode
        conn.execute(text("""insert into shopping_products(product_key,name,category,unit,comparison_group)
            values (:key,:name,'Groceries',:unit,:key) on conflict(product_key) do update set
            name=excluded.name,unit=excluded.unit"""),dict(key=key,name=product["product_name"][:140],
            unit=(product.get("quantity") or "1 package")[:70]))
        url = "https://prices.openfoodfacts.org/prices/"+str(int(item["id"]))
        store = ", ".join(filter(None,[location["osm_name"],location.get("osm_address_city"),location.get("osm_address_country_code")]))
        conn.execute(text("""insert into shopping_offers(id,product_key,store,price,currency,source_kind,source_name,
            source_url,as_of) values (:id,:key,:store,:price,:currency,'imported','Open Prices (Open Food Facts)',:url,:date)
            on conflict(id) do update set price=excluded.price,currency=excluded.currency,store=excluded.store,
            product_key=excluded.product_key,as_of=excluded.as_of"""),dict(id=uuid5(NAMESPACE_URL,url),key=key,
            store=store[:100],price=item["price"],currency=item["currency"],url=url,date=item["date"]))
        count += 1
    return count


def rentals(conn):
    url=os.environ["FOLIO_RENT_FEED_URL"]
    if not url.startswith("https://"):
        raise ValueError("Rental provider requires HTTPS")
    token=os.getenv("FOLIO_RENT_FEED_TOKEN")
    data=fetch(url,headers={"Authorization":"Bearer "+token} if token else {}).json()
    if data["complete"] is not True or data["as_of"] != date.today().isoformat() or not isinstance(data["listings"],list):
        raise ValueError("Expected today's complete snapshot")
    conn.execute(text("update rent_listings set feed_active=false where listing_key like 'partner:%'"))
    for listing in data["listings"]:
        if not re.fullmatch(r"[A-Za-z0-9._-]{1,90}",str(listing["id"])) or date.fromisoformat(listing["available_until"]) < date.today():
            raise ValueError("Invalid rental ID or expiry")
        conn.execute(text("""insert into rent_listings(listing_key,title,country,city,neighborhood,bedrooms,monthly_rent,
            currency,source_name,source_url,source_kind,as_of,available_until) values (:key,:title,:country,:city,
            :neighborhood,:bedrooms,:monthly_rent,:currency,:source_name,:source_url,'partner',:as_of,:available_until)
            on conflict(listing_key) do update set title=excluded.title,country=excluded.country,city=excluded.city,
            neighborhood=excluded.neighborhood,bedrooms=excluded.bedrooms,monthly_rent=excluded.monthly_rent,
            currency=excluded.currency,source_name=excluded.source_name,source_url=excluded.source_url,as_of=excluded.as_of,
            available_until=excluded.available_until,feed_active=true"""),
            dict(listing,key="partner:"+str(listing["id"]),as_of=data["as_of"]))
    return len(data["listings"])


def sync():
    sources=[(f.__name__,f) for f in (currencies,groceries)]
    sources.extend((ticker,lambda conn,s=ticker:etfs.collect(conn,s,fetch)) for ticker in etfs.FUNDS)
    if os.getenv("FOLIO_RENT_FEED_URL"):
        sources.append(("rentals",rentals))
    for name,source in sources:
        try:
            with engine().begin() as conn:
                conn.execute(text("set local role folio_feed_writer"))
                if conn.scalar(text("select pg_try_advisory_xact_lock(hashtext(:key))"),dict(key="folio-feed-"+name)):
                    count=source(conn)
                    log.info("%s imported %s records",name,count)
        except Exception as exc:
            log.error("%s refresh failed (%s)",name,type(exc).__name__)


async def refresh_loop():
    while True:
        await asyncio.to_thread(sync)
        await asyncio.sleep(6*3600)


@asynccontextmanager
async def lifespan(app):
    task=asyncio.create_task(refresh_loop())
    try:
        yield
    finally:
        task.cancel()
        await asyncio.gather(task,return_exceptions=True)


if __name__=="__main__":
    logging.basicConfig(level=logging.INFO)
    logging.getLogger("httpx").setLevel(logging.WARNING)
    sync()
