begin;

create function public.folio_is_admin() returns boolean language sql stable security invoker
set search_path = '' as $$
 select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->'app_metadata'->>'role' = 'admin', false)
$$;

create table public.tool_plans (
  code text primary key check (code in ('free','premium','pro')),
  monthly_price numeric(9,2) not null check(monthly_price >= 0),
  currency text not null default 'USD' check(currency ~ '^[A-Z]{3}$'),
  daily_questions integer not null check(daily_questions between 1 and 1000),
  max_active_rules integer not null check(max_active_rules between 0 and 7),
  updated_at timestamptz not null default now()
);
insert into public.tool_plans(code,monthly_price,daily_questions,max_active_rules) values
('free',0,5,2),('premium',12,30,5),('pro',29,100,7);
create table public.tool_subscriptions (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  plan text not null references public.tool_plans(code),
  mode text not null default 'sandbox' check(mode='sandbox'),
  updated_at timestamptz not null default now()
);
create table public.assistant_permissions (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  scopes text[] not null default '{}'
    check(scopes <@ array['income','expenses','budgets','goals','housing','shopping','investments','objectives']::text[]),
  external_model boolean not null default false,
  updated_at timestamptz not null default now()
);
create table public.ai_conversations (
  id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  question text not null check(length(question) between 1 and 1200), recommendation jsonb not null,
  provider text not null check(provider in ('rules','openai-compatible','ollama')), explanation text not null default '',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index ai_conversations_owner_time on public.ai_conversations(user_id,created_at desc);
create table public.automation_rules (
  id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check(kind in ('recurring','budget','savings','promotion','rent','milestone','research')),
  enabled boolean not null default false, last_checked_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(user_id, kind)
);
create table public.tool_notifications (
  id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  event_key text not null, title text not null, body text not null, destination text not null,
  read_at timestamptz, created_at timestamptz not null default now(),
  unique(user_id,event_key)
);
create index tool_notifications_recent on public.tool_notifications(user_id,created_at desc);
create table public.tool_activity (
 id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 action text not null, details text not null, created_at timestamptz not null default now()
);
create index tool_activity_recent on public.tool_activity(user_id,created_at desc);
do $$
declare tbl text;
begin
 foreach tbl in array array['tool_subscriptions','assistant_permissions','ai_conversations','automation_rules','tool_notifications','tool_activity'] loop
   execute format('alter table public.%I enable row level security',tbl);
   execute format('revoke all on public.%I from public,anon,authenticated',tbl);
   execute format('grant select,insert on public.%I to authenticated',tbl);
   execute format('create policy own_read on public.%I for select to authenticated using(user_id=(select auth.uid()))',tbl);
   execute format('create policy own_insert on public.%I for insert to authenticated with check(user_id=(select auth.uid()))',tbl);
 end loop;
 foreach tbl in array array['tool_subscriptions','assistant_permissions','ai_conversations','automation_rules','tool_notifications'] loop
   execute format('create policy own_update on public.%I for update to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()))',tbl);
 end loop;
end $$;
grant update(plan,updated_at) on public.tool_subscriptions to authenticated;
grant update(scopes,external_model,updated_at) on public.assistant_permissions to authenticated;
grant update(explanation,provider,updated_at) on public.ai_conversations to authenticated;
grant update(enabled,last_checked_at,updated_at) on public.automation_rules to authenticated;
grant update(read_at) on public.tool_notifications to authenticated;
create policy administrative_activity on public.tool_activity for select to authenticated using ((select public.folio_is_admin()));
alter table public.tool_plans enable row level security;
revoke all on public.tool_plans from public,anon,authenticated;
grant select,update(monthly_price,currency,daily_questions,max_active_rules,updated_at) on public.tool_plans to authenticated;
create policy member_plan_catalog on public.tool_plans for select to authenticated using(true);
create policy admin_plan_update on public.tool_plans for update to authenticated using((select public.folio_is_admin())) with check((select public.folio_is_admin()));
-- Aggregate operational metrics exclude messages and financial values.
create function public.folio_admin_usage() returns table(provider text,day date,questions bigint)
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.folio_is_admin() then raise insufficient_privilege; end if;
 return query select c.provider,(c.created_at at time zone 'UTC')::date,count(*) from public.ai_conversations c
 where c.created_at >= now()-interval '30 days' group by 1,2 order by 2 desc,1;
end $$;
revoke all on function public.folio_admin_usage() from public;
grant execute on function public.folio_admin_usage() to authenticated;
commit;
