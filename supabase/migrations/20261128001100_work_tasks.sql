begin;
create table public.work_tasks (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 title text not null check(length(trim(title)) between 1 and 160),
 project text not null default '' check(length(project)<=80),
 notes text not null default '' check(length(notes)<=2000),
 priority text not null default 'Normal' check(priority in ('High','Normal','Low')),
 scheduled_on date, start_time time, completed boolean not null default false,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(start_time is null or scheduled_on is not null)
);
create index work_tasks_schedule on public.work_tasks(user_id,scheduled_on);
alter table public.work_tasks enable row level security;
revoke all on public.work_tasks from public,anon,authenticated;
grant select,delete on public.work_tasks to authenticated;
grant insert(user_id,title,project,notes,priority,scheduled_on,start_time,completed),
update(title,project,notes,priority,scheduled_on,start_time,completed) on public.work_tasks to authenticated;
create policy own_tasks on public.work_tasks to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
create trigger work_task_touch before update on public.work_tasks for each row execute function public.folio_touch_record();
commit;
