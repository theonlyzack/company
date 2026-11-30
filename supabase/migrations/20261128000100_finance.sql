begin;
create table public.income_sources (
 id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 name text not null check(length(trim(name)) between 1 and 120),
 amount numeric(14,2) not null check(amount>0 and amount<1e12),
 frequency text not null check(frequency in ('weekly','biweekly','monthly','annual')),
 currency text not null check(currency ~ '^[A-Z]{3}$'),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.expense_categories (
 name text primary key, created_at timestamptz not null default now()
);
insert into public.expense_categories(name) values ('Housing'),('Groceries'),('Transport'),('Utilities'),('Healthcare'),('Dining'),('Shopping'),('Subscriptions'),('Education'),('Entertainment'),('Travel'),('Debt'),('Other');
alter table public.expense_categories enable row level security;
grant select on public.expense_categories to authenticated;
create policy categories_read on public.expense_categories for select to authenticated using(true);
create table public.transactions (
 id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 name text not null check(length(trim(name)) between 1 and 120),
 amount numeric(14,2) not null check(amount>0 and amount<1e12),
 category text not null check(length(trim(category)) between 1 and 60),
 occurred_on date not null, recurring boolean not null default false,
 currency text not null check(currency ~ '^[A-Z]{3}$'),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.budgets (
 id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 category text not null check(length(trim(category)) between 1 and 60), amount numeric(14,2) not null check(amount>0 and amount<1e12),
 month date not null check(extract(day from month)=1),
 currency text not null check(currency ~ '^[A-Z]{3}$'),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(user_id,category,month,currency)
);
create table public.savings_goals (
 id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 name text not null check(length(trim(name)) between 1 and 120),
 target_amount numeric(14,2) not null check(target_amount>0 and target_amount<1e12),
 saved_amount numeric(14,2) not null default 0 check(saved_amount>=0 and saved_amount<1e12),
 target_date date not null, currency text not null check(currency ~ '^[A-Z]{3}$'),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(user_id,id)
);
create table public.savings_rules (
 id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 name text not null check(length(trim(name)) between 1 and 120),
 goal_id uuid not null, monthly_amount numeric(14,2) not null check(monthly_amount>0 and monthly_amount<1e12),
 enabled boolean not null default true, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 foreign key(user_id,goal_id) references public.savings_goals(user_id,id) on delete cascade
);
create table public.audit_logs (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 action text not null, table_name text not null, record_id uuid, created_at timestamptz not null default now()
);
create index finance_audit_owner_time on public.audit_logs(user_id,created_at desc);
alter table public.audit_logs enable row level security;
revoke all on public.audit_logs from public,anon,authenticated;
grant select on public.audit_logs to authenticated;
create policy audit_owner on public.audit_logs for select to authenticated using(user_id=(select auth.uid()) or (current_setting('request.jwt.claims',true)::jsonb #>> '{app_metadata,role}')='admin');
create function public.folio_touch_record() returns trigger language plpgsql set search_path='' as $$
begin new.updated_at=now(); return new; end; $$;
create function public.folio_log_change() returns trigger language plpgsql security definer set search_path='' as $$
declare owner_id uuid; row_id uuid;
begin
 if tg_op='DELETE' then owner_id=old.user_id; row_id=old.id; else owner_id=new.user_id; row_id=new.id; end if;
 if exists(select 1 from auth.users where id=owner_id) then
  insert into public.audit_logs(user_id,action,table_name,record_id) values(owner_id,lower(tg_op),tg_table_name,row_id);
 end if;
 return null;
end; $$;
revoke all on function public.folio_log_change() from public,authenticated,anon;
do $$
declare t text;
begin
 foreach t in array array['income_sources','transactions','budgets','savings_goals','savings_rules'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public, anon, authenticated',t);
  execute format('grant select,insert,update,delete on public.%I to authenticated',t);
  execute format('create policy owner_only on public.%I to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()))',t);
  execute format('create index on public.%I(user_id,created_at)',t);
  execute format('create trigger touch before update on public.%I for each row execute function public.folio_touch_record()',t);
  execute format('create trigger audit after insert or update or delete on public.%I for each row execute function public.folio_log_change()',t);
 end loop;
end; $$;
commit;
