-- Store the structured employee workplace/residential address in the existing text-address model.
alter table public.employees
  add column if not exists address text;
