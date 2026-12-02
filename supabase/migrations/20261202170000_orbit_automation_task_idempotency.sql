-- Make task creation idempotent across automation worker retries.
-- A retried task.create job must never create a second Orbit task.
begin;

alter table public.orbit_action_tasks
  add column automation_job_id uuid
  references public.automation_jobs(id)
  on delete set null;

-- PostgreSQL unique indexes allow multiple NULL values by default. A non-partial
-- index is required so PostgREST can infer the ON CONFLICT (automation_job_id) target.
create unique index orbit_action_tasks_automation_job_uidx
  on public.orbit_action_tasks (automation_job_id);

comment on column public.orbit_action_tasks.automation_job_id is
  'Automation queue job that created this task; unique to make worker retries idempotent.';

commit;
