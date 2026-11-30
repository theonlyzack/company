update public.tool_plans
set yearly_price=round(monthly_price*12*0.80,2),updated_at=now()
where code='company';
