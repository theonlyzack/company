import hmac,json,os
from contextlib import contextmanager
from dataclasses import dataclass
from uuid import UUID
import httpx
from fastapi import Header,HTTPException
from sqlalchemy import create_engine,text

_engine=None
def engine():
    global _engine
    if _engine is None:
        dsn=os.environ.get("FOLIO_DATABASE_URL")
        if not dsn:raise HTTPException(503,"The financial tools database is not configured.")
        _engine=create_engine(dsn,pool_pre_ping=True,pool_size=4,max_overflow=4)
    return _engine

@dataclass
class Actor:
    id:UUID
    admin:bool

def actor(authorization:str=Header(default=""),x_folio_service_key:str=Header(default="")):
    secret=os.environ.get("FOLIO_SERVICE_KEY","")
    if not secret or not hmac.compare_digest(secret,x_folio_service_key):raise HTTPException(403,"Private service access required.")
    if not authorization.startswith("Bearer "):raise HTTPException(401,"Sign in to continue.")
    try:
        result=httpx.get(os.environ["SUPABASE_URL"].rstrip("/")+"/auth/v1/user",
            headers={"apikey":os.environ["SUPABASE_PUBLISHABLE_KEY"],"Authorization":authorization},timeout=6)
        if result.status_code in (401,403):raise HTTPException(401,"Your session has expired.")
        result.raise_for_status()
        user=result.json()
        return Actor(UUID(user["id"]),user.get("app_metadata",{}).get("role")=="admin")
    except (httpx.HTTPError,ValueError,KeyError) as exc:raise HTTPException(503,"Account verification is unavailable.") from exc

@contextmanager
def transaction(user):
    with engine().begin() as conn:
        conn.execute(text("set local role folio_tools_worker"))
        claims={"sub":str(user.id),"role":"authenticated","app_metadata":{"role":"admin" if user.admin else "member"}}
        conn.execute(text("select set_config('request.jwt.claims',:claims,true)"),{"claims":json.dumps(claims)})
        yield conn

def rows(conn,sql,**values):
    return [dict(row) for row in conn.execute(text(sql),values).mappings()]
def execsql(conn,sql,**values):
    return conn.execute(text(sql),values)
def audit(c,action,details):
    execsql(c,"insert into public.tool_activity(action,details) values(:action,:details)",action=action,details=details)
