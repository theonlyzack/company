-- Run with psql --set ON_ERROR_STOP=1 against a disposable migrated Supabase
-- database as postgres. The fixtures are rolled back on success.
begin;
create function pg_temp.check_rule(ok boolean, label text) returns void
language plpgsql as $$
begin
  if ok is distinct from true then raise exception 'Regression: %', label; end if;
end;
$$;

create function pg_temp.register_user(user_id uuid, email_address text, provider text, metadata jsonb)
returns void language sql as $$
  insert into auth.users(id, email, raw_app_meta_data, raw_user_meta_data)
  values (user_id, email_address, jsonb_build_object('provider', provider), metadata);
$$;
do $$
declare
  consent jsonb := '{"terms_accepted":true,"privacy_accepted":true,"terms_version":"2026-11-27","privacy_version":"2026-11-27"}';
  invalid jsonb;
  provider text;
begin
  foreach invalid in array array[
    null::jsonb, '{}'::jsonb, consent - 'terms_accepted', consent - 'privacy_accepted',
    consent || '{"terms_accepted":false}', consent || '{"privacy_accepted":"true"}',
    consent || '{"terms_version":"old"}', consent || '{"privacy_version":"old"}'
  ] loop
    begin
      perform pg_temp.register_user('10000000-0000-4000-a000-000000000001','a@folio.example','email',invalid);
      raise exception 'Regression: missing or invalid legal consent allowed registration';
    exception when check_violation then null; end;
  end loop;
  foreach provider in array array['google','apple'] loop
    begin
      perform pg_temp.register_user('10000000-0000-4000-a000-000000000001','a@folio.example',provider,consent);
      raise exception 'Regression: direct social creation bypassed verified registration';
    exception when check_violation then null; end;
  end loop;
  perform pg_temp.check_rule(not exists(select from auth.users where id='10000000-0000-4000-a000-000000000001'),'failed account inserts rollback');
  perform pg_temp.register_user('10000000-0000-4000-a000-000000000001','a@privaterelay.appleid.com','email',
      consent || '{"first_name":"Ada","last_name":"Baker","country":"MA","currency":"MAD"}');
  perform pg_temp.register_user('20000000-0000-4000-a000-000000000002','b@folio.example','email',consent);
end;
$$;

select pg_temp.check_rule(first_name='Ada' and country='MA' and currency='MAD'
  and terms_version='2026-11-27' and privacy_version='2026-11-27'
  and terms_accepted_at is not null and privacy_accepted_at is not null
  and monthly_income is null and monthly_expenses is null and not onboarding_completed,
  'new profile records consent without financial details')
from public.profiles where id='10000000-0000-4000-a000-000000000001';

set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-a000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-a000-000000000001","role":"authenticated"}',true);
select pg_temp.check_rule((select count(*) from public.profiles)=1, 'profile reads limited to owner');
update public.profiles set monthly_income=123.45, monthly_expenses=0,
  financial_preferences=array['monthly'],financial_goals=array['Savings'],onboarding_step=7,onboarding_completed=true
where id='10000000-0000-4000-a000-000000000001';
do $$
declare affected bigint;
begin
  update public.profiles set first_name='Changed' where id='20000000-0000-4000-a000-000000000002';
  get diagnostics affected = row_count;
  perform pg_temp.check_rule(affected=0,'other member writes denied');
  begin
    update public.profiles set privacy_version='obsolete';
    raise exception 'Regression: member edited legal history';
  exception when insufficient_privilege then null; end;
  begin
    update public.profiles set id='30000000-0000-4000-a000-000000000003';
    raise exception 'Regression: member transferred profile ownership';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.profiles;
    raise exception 'Regression: member bypassed account deletion';
  exception when insufficient_privilege then null; end;
  begin
    update public.profiles set monthly_income=-1;
    raise exception 'Regression: negative amount saved';
  exception when check_violation then null; end;
end; $$;
reset role;
update auth.users set raw_user_meta_data='{"name":"Replacement"}',raw_app_meta_data='{"provider":"apple","providers":["email","apple"]}'
where id='10000000-0000-4000-a000-000000000001';
select pg_temp.check_rule(first_name='Ada' and monthly_income=123.45 and
  financial_preferences=array['monthly'] and onboarding_completed, 'metadata refresh preserves financial profile')
from public.profiles where id='10000000-0000-4000-a000-000000000001';
set local role anon;
do $$ begin
  begin
    perform 1 from public.profiles;
    raise exception 'Regression: anon can read financial profiles';
  exception when insufficient_privilege then null; end;
end; $$;
reset role;
delete from auth.users where id='10000000-0000-4000-a000-000000000001';
select pg_temp.check_rule(not exists(select from public.profiles where id='10000000-0000-4000-a000-000000000001')
  and exists(select from public.profiles where id='20000000-0000-4000-a000-000000000002'), 'account deletion cascades only to its profile');
rollback;
