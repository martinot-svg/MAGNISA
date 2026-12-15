DO $contract$
DECLARE
  v_definition text;
  v_budget_insert text;
  v_budget_update text;
  v_project_insert text;
  v_project_update text;
BEGIN
  SELECT pg_get_functiondef('public.has_org_permission(uuid,text)'::regprocedure)
    INTO v_definition;

  IF v_definition NOT LIKE '%projects.manage%'
    OR v_definition NOT LIKE '%budget.manage%' THEN
    RAISE EXCEPTION 'NEXUS SQL permission defaults are missing projects.manage or budget.manage';
  END IF;

  SELECT with_check INTO v_budget_insert
  FROM pg_policies WHERE schemaname='public' AND tablename='budgets'
    AND policyname='budgets_manage_insert' AND cmd='INSERT';
  SELECT coalesce(qual,'') || ' ' || coalesce(with_check,'') INTO v_budget_update
  FROM pg_policies WHERE schemaname='public' AND tablename='budgets'
    AND policyname='budgets_manage_update' AND cmd='UPDATE';
  SELECT with_check INTO v_project_insert
  FROM pg_policies WHERE schemaname='public' AND tablename='projects'
    AND policyname='projects_manage_insert' AND cmd='INSERT';
  SELECT coalesce(qual,'') || ' ' || coalesce(with_check,'') INTO v_project_update
  FROM pg_policies WHERE schemaname='public' AND tablename='projects'
    AND policyname='projects_manage_update' AND cmd='UPDATE';

  IF coalesce(v_budget_insert,'') NOT LIKE '%has_org_permission%'
    OR coalesce(v_budget_insert,'') NOT LIKE '%budget.manage%'
    OR coalesce(v_budget_update,'') NOT LIKE '%has_org_permission%'
    OR coalesce(v_budget_update,'') NOT LIKE '%budget.manage%' THEN
    RAISE EXCEPTION 'Budget write policies must enforce NEXUS budget.manage';
  END IF;

  IF coalesce(v_project_insert,'') NOT LIKE '%has_org_permission%'
    OR coalesce(v_project_insert,'') NOT LIKE '%projects.manage%'
    OR coalesce(v_project_update,'') NOT LIKE '%has_org_permission%'
    OR coalesce(v_project_update,'') NOT LIKE '%projects.manage%' THEN
    RAISE EXCEPTION 'Project write policies must enforce NEXUS projects.manage';
  END IF;
END;
$contract$;
