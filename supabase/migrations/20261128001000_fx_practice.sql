begin;
create table public.fx_practice (
 id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 pair text not null, side text not null check(side in ('Long','Short')), units integer not null check(units between 1 and 10000),
 entry numeric not null check(entry>0), opened_at timestamptz not null default now(), strategy text not null,
 exit_price numeric check(exit_price>0), closed_at timestamptz, check((exit_price is null)=(closed_at is null))
);
create unique index fx_one_open on public.fx_practice(user_id,pair) where closed_at is null;
alter table public.fx_practice enable row level security;
revoke all on public.fx_practice from public,anon,authenticated;
grant select,insert,update(exit_price,closed_at) on public.fx_practice to folio_tools_worker;
create policy own_fx on public.fx_practice to folio_tools_worker using(user_id=auth.uid()) with check(user_id=auth.uid());
commit;
