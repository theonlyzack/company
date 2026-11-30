begin;
grant select(code,monthly_price,currency,daily_questions,max_active_rules) on public.tool_plans to anon;
create policy public_price_list on public.tool_plans for select to anon using(true);

create table public.planning_profiles (
 id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 name text not null check(length(trim(name)) between 1 and 80), currency text not null check(currency ~ '^[A-Z]{3}$'),
 monthly_income numeric(14,2) not null check(monthly_income>=0 and monthly_income<1e12),
 monthly_expenses numeric(14,2) not null check(monthly_expenses>=0 and monthly_expenses<1e12),
 monthly_target numeric(14,2) not null check(monthly_target>=0 and monthly_target<1e12),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(user_id,name)
);
alter table public.planning_profiles enable row level security;
revoke all on public.planning_profiles from public,anon,authenticated;
grant select,delete on public.planning_profiles to authenticated;
grant insert(user_id,name,currency,monthly_income,monthly_expenses,monthly_target),
update(name,currency,monthly_income,monthly_expenses,monthly_target) on public.planning_profiles to authenticated;
create policy profile_read on public.planning_profiles for select to authenticated using(user_id=(select auth.uid()));
create policy profile_delete on public.planning_profiles for delete to authenticated using(user_id=(select auth.uid()));
create policy profile_add on public.planning_profiles for insert to authenticated with check(user_id=(select auth.uid())
 and exists(select 1 from public.tool_subscriptions where user_id=(select auth.uid()) and plan='pro'));
create policy profile_edit on public.planning_profiles for update to authenticated using(user_id=(select auth.uid()))
 with check(user_id=(select auth.uid()) and exists(select 1 from public.tool_subscriptions where user_id=(select auth.uid()) and plan='pro'));
create trigger profile_touch before update on public.planning_profiles for each row execute function public.folio_touch_record();
do $$
declare t text;
begin
 foreach t in array array['planning_profiles','housing_preferences','listing_favorites','shopping_items','product_favorites','watchlist_items','portfolio_holdings','risk_profiles'] loop
  execute format('create trigger audit after insert or update or delete on public.%I for each row execute function public.folio_log_change()',t);
 end loop;
end; $$;
commit;
