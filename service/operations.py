from datetime import date
from decimal import Decimal as D
from .db import rows
from .engine import RULES, money

def context(c, scopes):
    queries={
        "income":"select name,amount,frequency,currency from income_sources order by created_at",
        "expenses":"select name,amount,category,currency,recurring from transactions where occurred_on>=date_trunc('month',current_date)::date and occurred_on<=current_date order by occurred_on",
        "budgets":"select category,amount,currency from budgets where left(month::text,7)=to_char(current_date,'YYYY-MM')",
        "goals":"select name,target_amount,saved_amount,target_date,currency from savings_goals order by target_date nulls last,created_at",
        "housing":"select city,country,currency,max_rent,min_bedrooms,max_commute_minutes from housing_preferences",
        "shopping":"select product_key,quantity,checked from shopping_items",
        "investments":"select symbol from watchlist_items",
        "objectives":"select financial_goals,financial_preferences from profiles where id=auth.uid()",
    }
    data={scope:rows(c,queries[scope]) for scope in scopes if scope in queries}
    sources=[]
    for scope,column,entry in (("income","monthly_income",{"name":"Onboarding estimate","frequency":"monthly"}),("expenses","monthly_expenses",{"name":"Onboarding estimate","category":"Uncategorized estimate"})):
        if scope in scopes and not data[scope]:
            profile=rows(c,"select "+column+" amount,currency from profiles where id=auth.uid() and "+column+" is not null")
            if profile:
                data[scope]=[dict(profile[0],**entry)]
                sources.append(scope)
    data["estimates"]=sources
    if "investments" in scopes:
        data["risk_profile"]=rows(c,"select emergency_savings,monthly_essentials,monthly_debt,monthly_obligations,currency,horizon_years,tolerance from risk_profiles")
    return data

def signals(c, kind):
    """Join on currency and identity; keep demonstration sources labeled in every result."""
    stamp=date.today().strftime("%Y-%m")
    events=[]
    def emit(key,title,body,link):
        events.append((f"{kind}:{stamp}:{key}",title,body,link))
    if kind=="budget":
        for r in rows(c,"""select b.category,b.amount,b.currency,sum(t.amount) spent from budgets b join transactions t on
          b.user_id=t.user_id and b.currency=t.currency and b.category=t.category and left(t.occurred_on::text,7)=left(b.month::text,7)
          where left(b.month::text,7)=to_char(current_date,'YYYY-MM') and t.occurred_on<=current_date
          group by b.id having sum(t.amount)>=b.amount*0.8"""):
            emit(r['category']+r['currency'],"Budget approaching its limit",f"{r['category']}: {r['currency']} {r['spent']} recorded against {r['amount']} budgeted.","/budgets")
    elif kind=="recurring":
        for r in rows(c,"""select lower(name) as name,currency,sum(amount) amount,count(*) entries from transactions
          where occurred_on >=current_date-90 and occurred_on<=current_date group by lower(name),currency
          having bool_or(recurring) or count(distinct date_trunc('month',occurred_on))>=2 order by sum(amount) desc limit 10"""):
            emit(r['name']+r['currency'],"Review a recurring expense",f"{r['name']} totals {r['currency']} {r['amount']} across {r['entries']} entries in the last 90 days. Check whether it still fits.","/expenses")
    elif kind=="savings":
        for r in rows(c,"""select r.id,g.name,g.currency,r.monthly_amount from savings_rules r join savings_goals g on g.id=r.goal_id
          and g.user_id=r.user_id where r.enabled"""):
            emit(str(r['id']),"Savings rule simulation",f"Your rule models {r['currency']} {r['monthly_amount']} per month toward {r['name']}. No funds moved.","/savings")
    elif kind=="milestone":
        for r in rows(c,"select id,name,target_amount,saved_amount from savings_goals where target_amount>0 and saved_amount>=target_amount*0.25"):
            level=min(100,int(100*r['saved_amount']/r['target_amount'])//25*25)
            emit(str(r['id'])+str(level),"Savings milestone reached",f"{r['name']} has reached its {level}% milestone. Review your timeline and investment-readiness education.","/savings")
    elif kind=="rent":
        for r in rows(c,"""select l.listing_key,l.title,l.source_kind,l.currency,l.monthly_rent,p.max_rent from listing_favorites f
          join rent_listings l on f.listing_key=l.listing_key join housing_preferences p on p.user_id=f.user_id
          and p.currency=l.currency and p.max_rent>=l.monthly_rent and p.country=l.country and l.feed_active and (l.available_until is null or l.available_until>=current_date)
          order by l.monthly_rent limit 10"""):
            emit(r['listing_key'],"Saved rent within budget",f"{r['title']} · {r['source_kind']} listing. Base rent {r['currency']} {r['monthly_rent']} fits your {r['max_rent']} ceiling; check extras.","/modules/rent")
    elif kind=="promotion":
        for r in rows(c,"""select distinct on (p.product_key,o.currency) p.product_key,p.name,o.store,o.source_kind,o.price,o.currency
          from shopping_items i join shopping_products p using(product_key) join shopping_offers o using(product_key)
          where not i.checked and (o.expires_on is null or o.expires_on>=current_date) and o.regular_price>o.price
          order by p.product_key,o.currency,o.price limit 12"""):
            emit(r['product_key']+r['currency'],"Shopping-list offer",f"{r['name']} · {r['source_kind']} offer at {r['store']}: {r['currency']} {r['price']}. Confirm availability.","/modules/shopping")
    elif kind=="research":
        for r in rows(c,"select a.symbol,a.risk_note,a.source_kind from market_assets a join watchlist_items w using(symbol) limit 12"):
            emit(r['symbol'],"Watchlist research note",f"{r['symbol']} · {r['source_kind']} data. {r['risk_note']}","/modules/investments")
    return events
