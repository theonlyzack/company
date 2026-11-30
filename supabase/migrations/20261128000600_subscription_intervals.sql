begin;
alter table public.tool_plans add column yearly_price numeric(9,2) check(yearly_price >= 0);
update public.tool_plans set monthly_price=7.99,yearly_price=89.99,currency='USD' where code='premium';
alter table public.tool_subscriptions add column billing_interval text not null default 'monthly' check(billing_interval in ('monthly','yearly'));
grant select(yearly_price) on public.tool_plans to anon;
grant update(yearly_price) on public.tool_plans to authenticated;
grant update(billing_interval) on public.tool_subscriptions to folio_tools_worker;
commit;
