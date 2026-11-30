"""Private cash-basis ledger and company filing research."""
import csv
import io
import re
from datetime import date
from decimal import Decimal, InvalidOperation
from threading import Lock
from time import monotonic
from typing import Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import text
from .db import Actor, actor, audit, execsql, rows, transaction

router = APIRouter(prefix="/company")
ACCOUNTS = ("Sales","Rent","Payroll","Software","Supplies","Bank fees","Other expense","Transfers","Loans","Owner equity","Review")
PATTERNS = {"Rent":r"\brent\b","Payroll":r"\b(payroll|wages)\b","Software":r"\b(software|hosting)\b","Supplies":r"\bsupplies\b","Bank fees":r"\bbank fee[s]?\b"}
ISSUERS = {"AAPL":"0000320193","MSFT":"0000789019","NVDA":"0001045810","GOOGL":"0001652044","AMZN":"0001018724"}
cache = {}
cache_lock = Lock()


def require_company(conn):
    if not conn.scalar(text("select exists(select 1 from tool_subscriptions where user_id=auth.uid() and plan='company')")):
        raise HTTPException(403,"Select the Company plan in Billing to open these tools.")


class Statement(BaseModel):
    csv_text: str = Field(min_length=1,max_length=14000)


class Classification(BaseModel):
    reference: str = Field(min_length=1,max_length=100)
    account: str


def parse_statement(content):
    reader=csv.DictReader(io.StringIO(content.lstrip("\ufeff")),strict=True)
    if reader.fieldnames!=["reference","date","description","amount","currency"]:
        raise ValueError("Unexpected columns")
    records=[]
    for row in reader:
        ref,desc=row['reference'].strip(),row['description'].strip()
        amount=Decimal(row['amount'])
        if (None in row or not 1<=len(ref)<=100 or not 1<=len(desc)<=300 or not amount.is_finite()
                or amount==0 or abs(amount)>=10**16 or amount!=amount.quantize(Decimal(".01"))
                or not re.fullmatch("[A-Z]{3}",row["currency"])):
            raise ValueError("Invalid bank entry")
        account="Review"
        if amount<0:
            account=next((k for k,p in PATTERNS.items() if re.search(p,desc,re.I)),"Review")
        elif re.search(r"\b(invoice payment|customer payment|sales receipt)\b",desc,re.I):
            account="Sales"
        records.append(dict(reference=ref,booked=date.fromisoformat(row["date"]),description=desc,
                            amount=amount,currency=row["currency"],account=account))
    if not records:
        raise ValueError("Empty statement")
    return records


@router.post("/import")
def statement(body:Statement,user:Actor=Depends(actor)):
    with transaction(user) as conn:
        require_company(conn)
        try:
            entries=parse_statement(body.csv_text)
        except (csv.Error,InvalidOperation,ValueError,TypeError,AttributeError):
            raise HTTPException(422,"Check the CSV headers, ISO dates, signed amounts and three-letter currencies.")
        inserted=0
        for entry in entries:
            result=execsql(conn,"""insert into company_journal(reference,booked,description,amount,currency,account)
                values(:reference,:booked,:description,:amount,:currency,:account) on conflict do nothing""",**entry)
            if result.rowcount:
                inserted+=1
            else:
                old=rows(conn,"select booked,description,amount,currency from company_journal where reference=:ref",ref=entry["reference"])[0]
                if any(entry[k]!=v for k,v in old.items()):
                    raise HTTPException(409,"A reference already identifies a different entry. Check the source statement.")
        audit(conn,"company.import",f"Imported {inserted} bank entries")
    return {"added":inserted,"duplicates":len(entries)-inserted}


@router.post("/classify")
def classify(body:Classification,user:Actor=Depends(actor)):
    with transaction(user) as conn:
        require_company(conn)
        if body.account not in ACCOUNTS:
            raise HTTPException(422,"Unknown account.")
        if not execsql(conn,"update company_journal set account=:account where reference=:reference",**body.model_dump()).rowcount:
            raise HTTPException(404,"Entry unavailable.")
        audit(conn,"company.classify",f"{body.reference} classified as {body.account}")
    return {"ok":True}


@router.get("/books")
def books(user:Actor=Depends(actor)):
    with transaction(user) as conn:
        require_company(conn)
        documents=rows(conn,"""select d.number,d.kind,d.party,d.due,d.currency,d.total,d.bank_reference,
            case when j.reference is not null then 'Paid' when d.due < current_date then 'Overdue' else 'Open' end as status
            from company_documents d left join company_journal j on d.user_id=j.user_id and d.bank_reference=j.reference
            and d.currency=j.currency and j.amount=case when d.kind='invoice' then d.total else -d.total end
            order by d.due,d.number""")
        return {"accounts":ACCOUNTS,"documents":documents,"entries":rows(conn,"select reference,booked,description,amount,currency,account from company_journal order by booked desc,reference")}


def annual_facts(facts,tags,unit):
    values={}
    for tag in tags:
        for item in facts.get(tag,{}).get("units",{}).get(unit,[]):
            if item.get("form") not in ("10-K","10-K/A") or "start" not in item:
                continue
            end=date.fromisoformat(item["end"])
            if not 350<=(end-date.fromisoformat(item["start"])).days<=380:
                continue
            if item["end"] not in values or item["filed"]>values[item["end"]]["filed"]:
                values[item["end"]]=item
    return values


def research(symbol):
    cik=ISSUERS[symbol]
    url=f"https://data.sec.gov/api/xbrl/companyfacts/CIK{cik}.json"
    response=httpx.get(url,headers={"User-Agent":"Plonora financial workspace research"},timeout=25)
    response.raise_for_status()
    data=response.json()
    facts=data["facts"]["us-gaap"]
    revenue=annual_facts(facts,["RevenueFromContractWithCustomerExcludingAssessedTax","Revenues","SalesRevenueNet"],"USD")
    earnings=annual_facts(facts,["NetIncomeLoss"],"USD")
    eps=annual_facts(facts,["EarningsPerShareDiluted"],"USD/shares")
    periods=[]
    for end in sorted(revenue,reverse=True)[:4]:
        r=revenue[end]
        periods.append(dict(end=end,revenue=r["val"],income=earnings.get(end,{}).get("val"),eps=eps.get(end,{}).get("val"),
            filed=r["filed"],filing=f"https://www.sec.gov/Archives/edgar/data/{int(cik)}/{r['accn'].replace('-','')}/{r['accn']}-index.htm"))
    if not periods:
        raise ValueError("No annual results")
    return dict(symbol=symbol,name=data["entityName"],periods=periods,source=url)


@router.get("/research")
def stock(symbol:str="AAPL",user:Actor=Depends(actor)):
    with transaction(user) as conn:
        require_company(conn)
    if symbol not in ISSUERS:
        raise HTTPException(422,"Choose a supported issuer.")
    with cache_lock:
        saved=cache.get(symbol)
        if saved and monotonic()-saved[0]<21600:
            return saved[1]
        try:
            report=research(symbol)
        except (httpx.HTTPError,ValueError,KeyError):
            raise HTTPException(503,"SEC filings are temporarily unavailable. Try again later.")
        cache[symbol]=(monotonic(),report)
        return report


class Document(BaseModel):
    number:str=Field(min_length=1,max_length=100)
    kind:Literal["invoice","bill"]
    party:str=Field(min_length=1,max_length=150)
    due:date
    currency:str=Field(pattern="^[A-Z]{3}$")
    total:Decimal=Field(gt=0,max_digits=18,decimal_places=2)
    bank_reference:str=Field(min_length=1,max_length=100)


@router.post("/documents")
def add_document(body:Document,user:Actor=Depends(actor)):
    with transaction(user) as conn:
        require_company(conn)
        result=execsql(conn,"""insert into company_documents(number,kind,party,due,currency,total,bank_reference)
        values(:number,:kind,:party,:due,:currency,:total,:bank_reference) on conflict do nothing""",**body.model_dump())
        if not result.rowcount:
            raise HTTPException(409,"This document number or bank reference is already in use.")
        audit(conn,"company.document",f"Recorded {body.kind} {body.number}")
    return {"ok":True}
