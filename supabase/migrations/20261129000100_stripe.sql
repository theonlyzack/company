begin;
create schema if not exists folio_private;
revoke all on schema folio_private from public, anon, authenticated;
grant usage on schema folio_private to folio_tools_worker;
create table folio_private.billing_customers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  customer_id text unique,
  checkout_id text,
  generation integer not null default 0,
  closing boolean not null default false
);
alter table folio_private.billing_customers enable row level security;
create policy billing_worker on folio_private.billing_customers to folio_tools_worker using (true) with check (true);
grant select,insert,update on folio_private.billing_customers to folio_tools_worker;
alter table public.tool_subscriptions drop constraint tool_subscriptions_mode_check;
alter table public.tool_subscriptions add constraint tool_subscriptions_mode_check check (mode in ('sandbox','stripe'));
grant update(mode) on public.tool_subscriptions to folio_tools_worker;
commit;
