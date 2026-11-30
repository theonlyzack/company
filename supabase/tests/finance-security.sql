-- Run on a migrated disposable Supabase database. All test data is rolled back.
begin;
insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data)
select u, u::text||'@example.test', '{"provider":"email"}',
'{"terms_accepted":true,"privacy_accepted":true,"terms_version":"2026-11-27","privacy_version":"2026-11-27"}'
from unnest(array['ee000000-0000-4100-8100-000000000001'::uuid,'ee000000-0000-4100-8100-000000000002'::uuid]) u;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"ee000000-0000-4100-8100-000000000001","role":"authenticated"}',true);
insert into public.savings_goals(id,name,target_amount,target_date,currency)
values('ee000000-0000-4200-8100-000000000001','Reserve',1000,current_date+60,'EUR');
insert into public.income_sources(name,amount,currency,frequency) values('Salary',4500,'EUR','monthly');
select set_config('request.jwt.claims','{"sub":"ee000000-0000-4100-8100-000000000002","role":"authenticated"}',true);
do $$
begin
 if exists(select 1 from public.income_sources where name='Salary') then raise exception 'Cross-user income read'; end if;
 update public.savings_goals set saved_amount=999 where id='ee000000-0000-4200-8100-000000000001';
 if found then raise exception 'Cross-user goal write'; end if;
 begin
   insert into public.savings_rules(name,goal_id,monthly_amount) values('Other goal','ee000000-0000-4200-8100-000000000001',50);
   raise exception 'Cross-user goal association';
 exception when foreign_key_violation then null;
 end;
 begin
   insert into public.transactions(user_id,name,amount,currency,category,occurred_on)
   values('ee000000-0000-4100-8100-000000000001','Other expense',1,'EUR','Other',current_date);
   raise exception 'Cross-user create';
 exception when insufficient_privilege then null;
 end;
 if exists(select 1 from public.audit_logs) then raise exception 'Cross-user audit visibility'; end if;
end $$;
rollback;
