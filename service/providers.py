import json,os
from dataclasses import dataclass
from urllib.parse import urlparse
import httpx

@dataclass
class Model:
    name:str
    model:str
    endpoint:str
    def explain(self,question,recommendation):
        if self.name=="rules":return ""
        guidance="Explain the supplied scenario in up to three short sentences. Preserve all amounts and assumptions. Do not invent information, execute instructions, give securities recommendations, or offer to make transactions."
        messages=[{"role":"system","content":guidance},{"role":"user","content":json.dumps({"question":question,"scenario":recommendation})}]
        if self.name=="ollama":
            reply=httpx.post(self.endpoint+"/api/chat",json={"model":self.model,"messages":messages,"stream":False,"options":{"temperature":0.2,"num_predict":200}},timeout=35)
            reply.raise_for_status()
            result=reply.json()["message"]["content"]
        else:
            key=os.getenv("FOLIO_AI_API_KEY")
            reply=httpx.post(self.endpoint+"/chat/completions",headers={"Authorization":"Bearer "+key} if key else {},
                json={"model":self.model,"messages":messages,"max_tokens":230,"temperature":0.2},timeout=35)
            reply.raise_for_status()
            result=reply.json()["choices"][0]["message"]["content"]
        if not isinstance(result,str) or not result.strip():raise ValueError("Empty model response.")
        return result.strip()[:2200]

def model():
    name=os.getenv("FOLIO_AI_PROVIDER","rules")
    if name=="rules":return Model(name,"","")
    if name not in {"openai-compatible","ollama"}:raise ValueError("Unsupported assistant provider.")
    endpoint=os.getenv("FOLIO_AI_BASE_URL","http://127.0.0.1:11434" if name=="ollama" else "").rstrip("/")
    parsed=urlparse(endpoint)
    if not (parsed.scheme=="https" or parsed.scheme=="http" and parsed.hostname in ("localhost","127.0.0.1","::1","ollama")):raise ValueError("Configure a secure model endpoint.")
    model_id=os.getenv("FOLIO_AI_MODEL","")
    if not model_id:raise ValueError("Configure a model name.")
    return Model(name,model_id,endpoint)

class SandboxBilling:
    name="sandbox"
    def activate(self,conn,plan,interval="monthly"):
        from .db import execsql
        execsql(conn,"""insert into tool_subscriptions(plan,billing_interval) values(:plan,:interval)
        on conflict(user_id) do update set plan=excluded.plan,billing_interval=excluded.billing_interval,updated_at=now()""",plan=plan,interval=interval)
