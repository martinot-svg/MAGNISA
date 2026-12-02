-- Persist the geographic selectors already present in the SMIE partner form.
-- Keep the existing contact/address text for backward compatibility.
alter table public.payroll_rule_sets
  add column if not exists smie_country_iso2 text,
  add column if not exists smie_region_name text,
  add column if not exists smie_locality_name text;

alter table public.payroll_rule_sets
  add constraint payroll_rule_sets_smie_country_iso2_format
  check (smie_country_iso2 is null or smie_country_iso2 ~ '^[A-Z]{2}$')
  not valid;

alter table public.payroll_rule_sets
  validate constraint payroll_rule_sets_smie_country_iso2_format;
