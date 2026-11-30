begin;
-- The API's trusted database login can select this role. Supabase never issues its name in member JWTs.
-- Inheriting authenticated keeps member table policies and all ownership checks in force.
create role folio_tools_worker nologin inherit;
grant authenticated to folio_tools_worker;
grant folio_tools_worker to authenticator;
do $$
declare tbl text;
begin
 foreach tbl in array array['tool_subscriptions','assistant_permissions','ai_conversations','automation_rules','tool_notifications','tool_activity'] loop
   execute format('revoke insert on public.%I from authenticated',tbl);
   execute format('grant insert on public.%I to folio_tools_worker',tbl);
 end loop;
end $$;
revoke update(plan,updated_at) on public.tool_subscriptions from authenticated;
revoke update(scopes,external_model,updated_at) on public.assistant_permissions from authenticated;
revoke update(explanation,provider,updated_at) on public.ai_conversations from authenticated;
revoke update(enabled,last_checked_at,updated_at) on public.automation_rules from authenticated;
revoke update(read_at) on public.tool_notifications from authenticated;
grant update(plan,updated_at) on public.tool_subscriptions to folio_tools_worker;
grant update(scopes,external_model,updated_at) on public.assistant_permissions to folio_tools_worker;
grant update(explanation,provider,updated_at) on public.ai_conversations to folio_tools_worker;
grant update(enabled,last_checked_at,updated_at) on public.automation_rules to folio_tools_worker;
grant update(read_at) on public.tool_notifications to folio_tools_worker;
commit;
