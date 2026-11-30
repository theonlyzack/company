"""Stripe hosted subscriptions. Entitlements follow the customer's verified Stripe state."""
from decimal import Decimal
import hashlib
import hmac
import json
import os
import re
import time
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Request
from starlette.concurrency import run_in_threadpool
from sqlalchemy import text

from .db import Actor, actor, engine, execsql, rows, transaction

router = APIRouter()
PAID = ("premium", "pro", "company")
INTERVALS = {"monthly": "month", "yearly": "year"}
CUSTOMERS = "folio_private.billing_customers"


def mode():
    setting = os.getenv("FOLIO_BILLING_MODE")
    local = urlsplit(os.getenv("APP_ORIGIN", "")).hostname in ("localhost", "127.0.0.1", "::1")
    if setting == "stripe":
        return "stripe" if os.getenv("STRIPE_SECRET_KEY") and os.getenv("STRIPE_WEBHOOK_SECRET") else "unavailable"
    return "sandbox" if local and setting in (None, "", "sandbox") else "unavailable"


def prices():
    return {(plan, interval): price for plan in PAID for interval in INTERVALS
            if (price := os.getenv(f"STRIPE_PRICE_{plan.upper()}_{interval.upper()}"))}


def stripe(method, path, data=None, key=None):
    headers = {"Stripe-Version": "2025-06-30.basil"}
    if key:
        headers["Idempotency-Key"] = key
    try:
        result = httpx.request(method, "https://api.stripe.com/v1/" + path,
            auth=(os.environ["STRIPE_SECRET_KEY"], ""), headers=headers,
            params=data if method == "GET" else None, data=data if method != "GET" else None, timeout=12)
        result.raise_for_status()
        return result.json()
    except (httpx.HTTPError, ValueError, KeyError) as exc:
        raise HTTPException(503, "Stripe is temporarily unavailable. Please try again.") from exc


def member_lock(conn, user_id):
    execsql(conn, "select pg_advisory_xact_lock(hashtextextended(:account,42))", account=str(user_id))


def customer_row(conn, user_id):
    return next(iter(rows(conn, f"select * from {CUSTOMERS} where user_id=:uid", uid=user_id)), None)


def subscriptions(customer):
    params = {"customer":customer, "status":"all", "limit":"100"}
    active = []
    while True:
        page = stripe("GET", "subscriptions", params)
        active.extend(sub for sub in page["data"] if sub["status"] not in ("canceled", "incomplete_expired"))
        if not page.get("has_more"):
            return active
        params["starting_after"] = page["data"][-1]["id"]


def redirect_to(result, host):
    url = result.get("url", "")
    if urlsplit(url).scheme != "https" or urlsplit(url).netloc != host:
        raise HTTPException(502, "Stripe did not return a hosted payment page.")
    return {"url":url}


def portal(customer):
    return redirect_to(stripe("POST", "billing_portal/sessions", {"customer":customer,
        "return_url":os.environ["APP_ORIGIN"] + "/tools/billing"}), "billing.stripe.com")


def checkout(conn, user, target, interval):
    customer = customer_row(conn, user.id)
    if customer and customer["closing"]:
        raise HTTPException(409, "Account deletion is in progress.")
    if customer and subscriptions(customer["customer_id"]):
        return portal(customer["customer_id"])
    price_id = prices().get((target["code"], interval))
    if not price_id:
        raise HTTPException(409, "This purchase option is unavailable.")
    price = stripe("GET", "prices/" + price_id)
    recurring = price.get("recurring") or {}
    if not (price.get("active") and recurring.get("interval") == INTERVALS[interval]
            and recurring.get("interval_count") == 1 and price["currency"].upper() == target["currency"]
            and price["unit_amount"] == Decimal(str(target[interval + "_price"])) * 100):
        raise HTTPException(409, "The published price and checkout price differ. Checkout is paused.")
    if not customer:
        created = stripe("POST", "customers", {"metadata[folio_user_id]":str(user.id)}, "folio-customer-" + str(user.id))
        execsql(conn, f"insert into {CUSTOMERS}(user_id, customer_id) values(:uid,:cid)", uid=user.id, cid=created["id"])
        customer = customer_row(conn, user.id)
    generation = customer["generation"]
    if customer["checkout_id"]:
        old = stripe("GET", "checkout/sessions/" + customer["checkout_id"])
        if old["status"] == "open" and old["metadata"].get("price") == price_id:
            return redirect_to(old, "checkout.stripe.com")
        if old["status"] == "open":
            stripe("POST", "checkout/sessions/" + old["id"] + "/expire")
        if old["status"] == "complete" and subscriptions(customer["customer_id"]):
            return portal(customer["customer_id"])
        generation += 1
    back = os.environ["APP_ORIGIN"] + "/tools/billing"
    result = stripe("POST", "checkout/sessions", {"mode":"subscription", "customer":customer["customer_id"],
        "line_items[0][price]":price_id, "line_items[0][quantity]":"1", "metadata[price]":price_id,
        "success_url":back + "?checkout=complete", "cancel_url":back},
        f"folio-checkout-{user.id}-{generation}")
    execsql(conn, f"update {CUSTOMERS} set checkout_id=:sid,generation=:generation where user_id=:uid",
            sid=result["id"], generation=generation, uid=user.id)
    return redirect_to(result, "checkout.stripe.com")


def entitlement(active, catalog):
    eligible = [s for s in active if s["status"] in ("active", "trialing")]
    if not eligible:
        return "free", "monthly"
    matches = []
    for sub in eligible:
        for item in sub["items"]["data"]:
            matches.extend(pair for pair, price in catalog.items() if price == item["price"]["id"])
    if len(matches) != 1 or len(eligible) != 1:
        raise HTTPException(503, "Subscription price mapping requires review.")
    return matches[0]


def verify_event(payload, signature, secret, now=None):
    fields = [pair.split("=", 1) for pair in signature.split(",") if "=" in pair]
    stamps = [v for k,v in fields if k == "t"]
    if len(stamps) != 1 or not re.fullmatch(r"[0-9]{1,12}", stamps[0]):
        return False
    stamp = stamps[0]
    if abs((time.time() if now is None else now) - int(stamp)) > 300:
        return False
    digest = hmac.digest(secret.encode(), stamp.encode() + b"." + payload, hashlib.sha256).hex()
    return any(k == "v1" and re.fullmatch("[0-9a-f]{64}", v) and hmac.compare_digest(v, digest) for k,v in fields)


def reconcile(customer):
    with engine().begin() as conn:
        conn.execute(text("set local role folio_tools_worker"))
        user_id = conn.scalar(text(f"select user_id from {CUSTOMERS} where customer_id=:customer"), {"customer":customer})
        if not user_id:
            return
        member_lock(conn, user_id)
        record = customer_row(conn, user_id)
        if not record or record["closing"]:
            return
        plan, interval = entitlement(subscriptions(customer), prices())
        execsql(conn, "select set_config('request.jwt.claims',:claims,true)",
                claims=json.dumps({"sub":str(user_id),"role":"authenticated"}))
        execsql(conn, """insert into public.tool_subscriptions(plan,billing_interval,mode) values(:p,:i,'stripe')
            on conflict(user_id) do update set plan=excluded.plan,billing_interval=excluded.billing_interval,
            mode='stripe',updated_at=now() where (tool_subscriptions.plan,tool_subscriptions.billing_interval,
            tool_subscriptions.mode) is distinct from (excluded.plan,excluded.billing_interval,'stripe')""", p=plan, i=interval)


@router.post("/stripe/events")
async def events(request: Request, stripe_signature: str = Header(default="")):
    payload = await request.body()
    if mode() != "stripe":
        raise HTTPException(503, "Stripe is unavailable.")
    if not verify_event(payload, stripe_signature, os.environ["STRIPE_WEBHOOK_SECRET"]):
        raise HTTPException(400, "Invalid payment notification.")
    try:
        event = json.loads(payload)
        if event["type"].startswith("customer.subscription.") or event["type"] == "checkout.session.completed":
            customer = event["data"]["object"]["customer"]
            if not isinstance(customer, str):
                raise ValueError()
            await run_in_threadpool(reconcile, customer)
    except (KeyError, TypeError, ValueError) as exc:
        raise HTTPException(400, "Invalid payment notification.") from exc
    return {"received":True}


@router.post("/billing/portal")
def manage(user: Actor = Depends(actor)):
    if mode() != "stripe":
        raise HTTPException(409, "Subscription management is unavailable.")
    with transaction(user) as conn:
        customer = customer_row(conn, user.id)
        if not customer or customer["closing"]:
            raise HTTPException(409, "There is no billing account to manage.")
        return portal(customer["customer_id"])


def close_billing(user):
    with transaction(user) as conn:
        member_lock(conn, user.id)
        record = customer_row(conn, user.id)
        if not record:
            execsql(conn, f"insert into {CUSTOMERS}(user_id,closing) values(:uid,true)", uid=user.id)
            return
        if not record["closing"]:
            if mode() != "stripe":
                raise HTTPException(503, "Billing cancellation is unavailable. Please retry.")
            customer = stripe("GET", "customers/" + record["customer_id"])
            if not customer.get("deleted"):
                stripe("DELETE", "customers/" + record["customer_id"])
            execsql(conn, f"update {CUSTOMERS} set closing=true where user_id=:uid", uid=user.id)
