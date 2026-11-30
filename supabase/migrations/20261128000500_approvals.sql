begin;
create table public.action_approvals (
 id uuid primary key default gen_random_uuid(),user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 goal_id uuid not null,monthly_amount numeric(14,2) not null check(monthly_amount>0 and monthly_amount<1e12),
 name text not null check(length(trim(name)) between 1 and 120),
 status text not null default 'pending' check(status in ('pending','approved','dismissed','undone')),
 rule_id uuid references public.savings_rules(id) on delete set null,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 foreign key(user_id,goal_id) references public.savings_goals(user_id,id) on delete cascade
);
create index on public.action_approvals(user_id,created_at desc);
alter table public.action_approvals enable row level security;
revoke all on public.action_approvals from public,anon,authenticated;
grant select,insert(user_id,name,goal_id,monthly_amount) on public.action_approvals to authenticated;
create policy owner_reads on public.action_approvals for select to authenticated using(user_id=(select auth.uid()));
create policy owner_proposes on public.action_approvals for insert to authenticated with check(user_id=(select auth.uid()));
create trigger approval_touch before update on public.action_approvals for each row execute function public.folio_touch_record();
create trigger approval_log after insert or update or delete on public.action_approvals for each row execute function public.folio_log_change();
create function public.decide_savings_proposal(proposal_id uuid,decision text) returns text
language plpgsql security definer set search_path='' as $$
declare p public.action_approvals; new_rule uuid; next_status text;
begin
 select * into strict p from public.action_approvals where id=proposal_id and user_id=(select auth.uid()) for update;
 if decision='approve' and p.status='pending' then
  insert into public.savings_rules(user_id,goal_id,name,monthly_amount,enabled)
  values(p.user_id,p.goal_id,p.name,p.monthly_amount,true) returning id into new_rule;
  next_status='approved';
 elsif decision='dismiss' and p.status='pending' then next_status='dismissed';
 elsif decision='undo' and p.status='approved' then
  update public.savings_rules set enabled=false where id=p.rule_id and user_id=p.user_id;
  next_status='undone';new_rule=p.rule_id;
 elsif (decision,p.status) in (('approve','approved'),('undo','undone'),('dismiss','dismissed')) then return p.status;
 else raise exception 'Invalid approval transition' using errcode='22023'; end if;
 update public.action_approvals set rule_id=new_rule,status=next_status where id=p.id;
 return next_status;
end; $$;
revoke all on function public.decide_savings_proposal(uuid,text) from public,anon;
grant execute on function public.decide_savings_proposal(uuid,text) to authenticated;
commit;
