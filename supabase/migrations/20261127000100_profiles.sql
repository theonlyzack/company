begin;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  first_name text check (length(first_name) between 1 and 80),
  last_name text check (length(last_name) between 1 and 80),
  country text check (country ~ '^[A-Z]{2}$'),
  currency text check (currency ~ '^[A-Z]{3}$'),
  employment_status text check (employment_status in ('employed','self-employed','student','retired','unemployed','other')),
  monthly_income numeric(14,2) check (monthly_income >= 0 and monthly_income <> 'NaN'::numeric),
  monthly_expenses numeric(14,2) check (monthly_expenses >= 0 and monthly_expenses <> 'NaN'::numeric),
  financial_goals text[] not null default '{}' check (cardinality(financial_goals) <= 20),
  financial_preferences text[] not null default '{}' check (cardinality(financial_preferences) <= 20),
  onboarding_step smallint not null default 1 check (onboarding_step between 1 and 7),
  onboarding_completed boolean not null default false,
  terms_version text not null,
  privacy_version text not null,
  terms_accepted_at timestamptz not null default now(),
  privacy_accepted_at timestamptz not null default now(),
  check (not onboarding_completed or (onboarding_step = 7 and first_name is not null and last_name is not null and country is not null and currency is not null))
);

alter table public.profiles enable row level security;
revoke all on table public.profiles from public, anon, authenticated;
grant select on public.profiles to authenticated;
grant update (first_name, last_name, country, currency, employment_status,
  monthly_income, monthly_expenses, financial_goals, financial_preferences,
  onboarding_step, onboarding_completed) on public.profiles to authenticated;
create policy read_own_profile on public.profiles for select to authenticated
  using ((select auth.uid()) = id);
create policy update_own_profile on public.profiles for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- Account creation and consent recording share a transaction. Updating an identity
-- or signing in again never fires this trigger.
create function public.create_consented_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  if new.raw_app_meta_data->>'provider' is distinct from 'email'
     or new.email is null
     or meta->'terms_accepted' is distinct from 'true'::jsonb
     or meta->'privacy_accepted' is distinct from 'true'::jsonb
     or meta->>'terms_version' is distinct from '2026-11-27'
     or meta->>'privacy_version' is distinct from '2026-11-27' then
    raise exception 'Complete Folio registration and accept the current policies.' using errcode = '23514';
  end if;

  insert into public.profiles (id, first_name, last_name, country, currency, terms_version, privacy_version)
    values (new.id, nullif(trim(meta->>'first_name'), ''), nullif(trim(meta->>'last_name'), ''),
      nullif(meta->>'country', ''), nullif(meta->>'currency', ''), meta->>'terms_version', meta->>'privacy_version');
  return new;
end;
$$;
revoke all on function public.create_consented_profile() from public, anon, authenticated;
create trigger create_folio_profile after insert on auth.users
  for each row execute function public.create_consented_profile();
commit;
