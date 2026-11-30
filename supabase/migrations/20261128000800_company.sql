begin;
alter table public.tool_plans drop constraint tool_plans_code_check;
alter table public.tool_plans add check(code in ('free','premium','pro','company'));
insert into public.tool_plans(code,monthly_price,yearly_price,daily_questions,max_active_rules) values
('company',199.99,2399.88,250,7);
create table public.company_journal (
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 reference text not null check(length(reference) between 1 and 100),
 booked date not null, description text not null check(length(description) between 1 and 300),
 currency text not null check(currency ~ '^[A-Z]{3}$'), amount numeric(18,2) not null check(amount<>0),
 account text not null, primary key(user_id,reference)
);
alter table public.company_journal enable row level security;
revoke all on public.company_journal from public,anon,authenticated;
grant select,insert,update(account) on public.company_journal to folio_tools_worker;
create policy company_owner on public.company_journal to folio_tools_worker using(user_id=auth.uid()) with check(user_id=auth.uid());
create table public.company_documents (
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 number text not null check(length(number) between 1 and 100), party text not null check(length(party) between 1 and 150),
 kind text not null check(kind in ('invoice','bill')), due date not null,
 currency text not null check(currency ~ '^[A-Z]{3}$'), total numeric(18,2) not null check(total>0),
 bank_reference text not null check(length(bank_reference) between 1 and 100),
 primary key(user_id,number), unique(user_id,bank_reference)
);
alter table public.company_documents enable row level security;
revoke all on public.company_documents from public,anon,authenticated;
grant select,insert on public.company_documents to folio_tools_worker;
create policy document_owner on public.company_documents to folio_tools_worker using(user_id=auth.uid()) with check(user_id=auth.uid());
commit;
