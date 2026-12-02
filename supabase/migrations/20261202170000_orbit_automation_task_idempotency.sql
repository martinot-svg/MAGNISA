-- Make task creation idempotent across automation worker retries.
-- A retried task.create job must never create a second Orbit task.
begin;

alter table public.orbit_action_tasks
  add column automation_job_id uuid
  references public.automation_jobs(id)
  on delete set null;

create unique index orbit_action_tasks_automation_job_uidx
  on public.orbit_action_tasks (automation_job_id)
  where automation_job_id is not null;

comment on column public.orbit_action_tasks.automation_job_id is
  'Automation queue job that created this task; unique to make worker retries idempotent.';

commit;
