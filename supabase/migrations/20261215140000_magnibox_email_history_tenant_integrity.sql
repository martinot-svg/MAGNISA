-- Phase 2: enforce tenant ownership for every optional business reference
-- written to email_history. Simple UUID foreign keys only prove existence;
-- they do not prove that the referenced record belongs to the same tenant.

drop policy if exists email_history_insert_own_connection on public.email_history;
create policy email_history_insert_own_connection
on public.email_history
for insert
to authenticated
with check (
  public.is_org_member(organization_id)
  and (created_by is null or created_by = (select auth.uid()))
  and exists (
    select 1
    from public.email_connections ec
    where ec.id = email_history.connection_id
      and ec.organization_id = email_history.organization_id
      and ec.user_id = (select auth.uid())
  )
  and (
    customer_id is null
    or exists (
      select 1 from public.customers c
      where c.id = email_history.customer_id
        and c.organization_id = email_history.organization_id
    )
  )
  and (
    quote_id is null
    or exists (
      select 1 from public.quotes q
      where q.id = email_history.quote_id
        and q.organization_id = email_history.organization_id
    )
  )
  and (
    invoice_id is null
    or exists (
      select 1 from public.invoices i
      where i.id = email_history.invoice_id
        and i.organization_id = email_history.organization_id
    )
  )
  and (
    project_id is null
    or exists (
      select 1 from public.projects p
      where p.id = email_history.project_id
        and p.organization_id = email_history.organization_id
    )
  )
  and (
    credit_note_id is null
    or exists (
      select 1 from public.credit_notes cn
      where cn.id = email_history.credit_note_id
        and cn.organization_id = email_history.organization_id
    )
  )
  and (
    payment_id is null
    or exists (
      select 1 from public.payments pay
      where pay.id = email_history.payment_id
        and pay.organization_id = email_history.organization_id
    )
  )
);

drop policy if exists email_history_update_own_connection on public.email_history;
create policy email_history_update_own_connection
on public.email_history
for update
to authenticated
using (
  public.is_org_member(organization_id)
  and exists (
    select 1
    from public.email_connections ec
    where ec.id = email_history.connection_id
      and ec.organization_id = email_history.organization_id
      and ec.user_id = (select auth.uid())
  )
)
with check (
  public.is_org_member(organization_id)
  and (created_by is null or created_by = (select auth.uid()))
  and exists (
    select 1
    from public.email_connections ec
    where ec.id = email_history.connection_id
      and ec.organization_id = email_history.organization_id
      and ec.user_id = (select auth.uid())
  )
  and (
    customer_id is null
    or exists (
      select 1 from public.customers c
      where c.id = email_history.customer_id
        and c.organization_id = email_history.organization_id
    )
  )
  and (
    quote_id is null
    or exists (
      select 1 from public.quotes q
      where q.id = email_history.quote_id
        and q.organization_id = email_history.organization_id
    )
  )
  and (
    invoice_id is null
    or exists (
      select 1 from public.invoices i
      where i.id = email_history.invoice_id
        and i.organization_id = email_history.organization_id
    )
  )
  and (
    project_id is null
    or exists (
      select 1 from public.projects p
      where p.id = email_history.project_id
        and p.organization_id = email_history.organization_id
    )
  )
  and (
    credit_note_id is null
    or exists (
      select 1 from public.credit_notes cn
      where cn.id = email_history.credit_note_id
        and cn.organization_id = email_history.organization_id
    )
  )
  and (
    payment_id is null
    or exists (
      select 1 from public.payments pay
      where pay.id = email_history.payment_id
        and pay.organization_id = email_history.organization_id
    )
  )
);
