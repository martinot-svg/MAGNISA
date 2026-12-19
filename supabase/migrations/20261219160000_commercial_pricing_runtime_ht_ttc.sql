-- Runtime HT/TTC pricing, source-line integrity and complete immutable fiscal snapshots.
-- Existing documents and order-line prices remain HT snapshots and are never reinterpreted.
-- CI stock-order fixtures must set an explicit company price-entry mode before adding catalogue items.
BEGIN;

-- Server-authoritative normalization for prices entered HT or TTC.
CREATE OR REPLACE FUNCTION private.commercial_price_to_ht(
  p_entry_mode text,
  p_entered_price numeric,
  p_tax_rate numeric
)
RETURNS numeric
LANGUAGE plpgsql
IMMUTABLE
SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
BEGIN
  IF p_entered_price IS NULL OR p_entered_price < 0 THEN
    RAISE EXCEPTION 'Prix unitaire invalide';
  END IF;
  IF p_tax_rate IS NULL OR p_tax_rate < 0 OR p_tax_rate > 100 THEN
    RAISE EXCEPTION 'Taux de taxe invalide';
  END IF;
  IF p_entry_mode = 'ht' THEN
    RETURN round(p_entered_price, 2);
  ELSIF p_entry_mode = 'ttc' THEN
    RETURN round(p_entered_price / (1 + p_tax_rate / 100), 2);
  END IF;
  RAISE EXCEPTION 'Mode de saisie HT/TTC invalide';
END;
$function$;
REVOKE ALL ON FUNCTION private.commercial_price_to_ht(text,numeric,numeric) FROM PUBLIC, anon, authenticated;


CREATE OR REPLACE FUNCTION private.add_catalog_item_to_order(p_organization_id uuid, p_order_id uuid, p_item_id uuid, p_quantity numeric, p_unit_price numeric, p_tax_rate numeric, p_discount_pct numeric)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'auth'
AS $function$
DECLARE v_order public.orders%rowtype; v_item public.catalog_items%rowtype;
 v_line_id uuid; v_entry_mode text; v_unit_price_ht numeric; v_gross numeric; v_discount numeric; v_taxable numeric; v_tax numeric; v_total numeric; v_kind text;
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_org_member(p_organization_id) THEN RAISE EXCEPTION 'Access denied.'; END IF;
 PERFORM public.assert_org_access(p_organization_id);
 PERFORM public.assert_org_permission(p_organization_id,'orders.manage');
 SELECT cs.price_entry_mode INTO v_entry_mode FROM public.company_settings cs WHERE cs.organization_id=p_organization_id FOR SHARE;
 IF v_entry_mode IS NULL THEN RAISE EXCEPTION 'Configurez le mode de saisie HT/TTC dans les paramètres de l’entreprise'; END IF;
 v_unit_price_ht:=private.commercial_price_to_ht(v_entry_mode,p_unit_price,p_tax_rate);
 IF p_quantity IS NULL OR p_quantity<=0 OR p_unit_price IS NULL OR p_unit_price<0 OR p_tax_rate IS NULL OR p_tax_rate NOT BETWEEN 0 AND 100 OR p_discount_pct IS NULL OR p_discount_pct NOT BETWEEN 0 AND 100 THEN
  RAISE EXCEPTION 'Invalid item order line amounts.';
 END IF;
 SELECT * INTO v_order FROM public.orders WHERE id=p_order_id AND organization_id=p_organization_id FOR UPDATE;
 IF NOT FOUND OR v_order.status NOT IN ('confirmed','in_progress') THEN RAISE EXCEPTION 'Order is not open for item lines.'; END IF;
 IF EXISTS(SELECT 1 FROM public.invoices WHERE order_id=p_order_id AND organization_id=p_organization_id AND status<>'cancelled')
 OR EXISTS(SELECT 1 FROM public.sales_deliveries WHERE order_id=p_order_id AND organization_id=p_organization_id AND status='posted') THEN
  RAISE EXCEPTION 'Order lines cannot be added after invoicing or delivery has started.';
 END IF;
 SELECT * INTO v_item FROM public.catalog_items WHERE id=p_item_id AND organization_id=p_organization_id AND is_active;
 IF NOT FOUND OR v_item.tracking_mode<>'quantity' THEN RAISE EXCEPTION 'Active quantity-tracked catalogue item required.'; END IF;
 -- A catalog item is a commercial good when sold; its physical item_kind remains separate.
 v_kind:='merchandise';
 v_gross:=round(p_quantity*v_unit_price_ht,2);
 v_discount:=round(v_gross*p_discount_pct/100,2);
 v_taxable:=v_gross-v_discount;
 v_tax:=round(v_taxable*p_tax_rate/100,2);
 v_total:=v_taxable+v_tax;
 INSERT INTO public.order_lines(organization_id,order_id,service_id,item_id,line_kind,description,quantity,unit,unit_price,tax_rate,line_total,sort_order,discount_pct,discount_amount,taxable_amount,delivered_quantity)
 VALUES(p_organization_id,p_order_id,NULL,p_item_id,v_kind,v_item.name,p_quantity,v_item.base_unit,v_unit_price_ht,p_tax_rate,v_total,
 COALESCE((SELECT max(sort_order)+1 FROM public.order_lines WHERE organization_id=p_organization_id AND order_id=p_order_id),0),
 p_discount_pct,v_discount,v_taxable,0)
 RETURNING id INTO v_line_id;
 UPDATE public.orders o SET
  subtotal=COALESCE((SELECT SUM(round(ol.quantity*ol.unit_price-ol.discount_amount,2)) FROM public.order_lines ol WHERE ol.organization_id=p_organization_id AND ol.order_id=p_order_id),0),
  tax_total=COALESCE((SELECT SUM(round((ol.quantity*ol.unit_price-ol.discount_amount)*ol.tax_rate/100,2)) FROM public.order_lines ol WHERE ol.organization_id=p_organization_id AND ol.order_id=p_order_id),0),
  total=COALESCE((SELECT SUM(ol.line_total) FROM public.order_lines ol WHERE ol.organization_id=p_organization_id AND ol.order_id=p_order_id),0),
  updated_at=now()
 WHERE o.id=p_order_id AND o.organization_id=p_organization_id;
 PERFORM public.audit_event(p_organization_id,'order.catalog_item_added','order',p_order_id,NULL,jsonb_build_object('order_line_id',v_line_id,'item_id',p_item_id,'quantity',p_quantity,'line_total',v_total));
 RETURN v_line_id;
END $function$;


CREATE OR REPLACE FUNCTION public.create_quote_draft(p_org uuid, p_customer uuid, p_valid_until date, p_lines jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_quote uuid;v_number text;r jsonb;s public.services%rowtype;q numeric;d numeric;unit_price numeric;gross numeric;disc numeric;taxable numeric;tax numeric;total numeric;v_sub numeric:=0;v_disc numeric:=0;v_tax numeric:=0;v_total numeric:=0;v_sort integer:=1;v_entry_mode text;
begin
 perform public.assert_org_access(p_org);perform public.assert_org_permission(p_org,'quotes.create');
 select cs.price_entry_mode into v_entry_mode from public.company_settings cs where cs.organization_id=p_org for share;
 if v_entry_mode is null then raise exception 'Configurez le mode de saisie HT/TTC dans les paramètres de l’entreprise'; end if;
 if not exists(select 1 from public.customers where id=p_customer and organization_id=p_org and is_active) then raise exception 'Client invalide';end if;
 if p_valid_until is null or p_valid_until<public.magnisa_business_date() then raise exception 'Date de validité invalide';end if;
 if p_lines is null or jsonb_typeof(p_lines)<>'array' then raise exception 'Les lignes du devis doivent être un tableau';end if;
 if jsonb_array_length(p_lines)<1 or jsonb_array_length(p_lines)>100 then raise exception 'Le devis doit contenir entre 1 et 100 prestations';end if;
 for r in select value from jsonb_array_elements(p_lines) loop
  q:=coalesce((r->>'quantity')::numeric,0);d:=coalesce((r->>'discount_pct')::numeric,0);
  if q<=0 or d<0 or d>100 or not (r ? 'unit_price') then raise exception 'Ligne de devis invalide';end if;
  unit_price:=(r->>'unit_price')::numeric;if unit_price<0 then raise exception 'Prix unitaire invalide';end if;
  select * into s from public.services where id=(r->>'service_id')::uuid and organization_id=p_org and is_active;
  if not found then raise exception 'Prestation invalide';end if;
  unit_price:=private.commercial_price_to_ht(v_entry_mode,unit_price,s.tax_rate);
  gross:=round(q*unit_price,2);disc:=round(gross*d/100,2);taxable:=gross-disc;tax:=round(taxable*s.tax_rate/100,2);total:=taxable+tax;
  v_sub:=v_sub+taxable;v_disc:=v_disc+disc;v_tax:=v_tax+tax;v_total:=v_total+total;
 end loop;
 v_number:=public.next_document_number(p_org,'quote');
 insert into public.quotes(organization_id,customer_id,number,valid_until,subtotal,discount_total,tax_total,total,created_by)
 values(p_org,p_customer,v_number,p_valid_until,v_sub,v_disc,v_tax,v_total,auth.uid()) returning id into v_quote;
 for r in select value from jsonb_array_elements(p_lines) loop
  q:=(r->>'quantity')::numeric;d:=coalesce((r->>'discount_pct')::numeric,0);unit_price:=(r->>'unit_price')::numeric;
  select * into s from public.services where id=(r->>'service_id')::uuid and organization_id=p_org and is_active;
  unit_price:=private.commercial_price_to_ht(v_entry_mode,unit_price,s.tax_rate);
  gross:=round(q*unit_price,2);disc:=round(gross*d/100,2);taxable:=gross-disc;tax:=round(taxable*s.tax_rate/100,2);total:=taxable+tax;
  insert into public.quote_lines(organization_id,quote_id,service_id,description,quantity,unit,unit_price,discount_pct,discount_amount,taxable_amount,tax_rate,tax_amount,line_total,sort_order)
  values(p_org,v_quote,s.id,s.name,q,s.unit,unit_price,d,disc,taxable,s.tax_rate,tax,total,v_sort);v_sort:=v_sort+1;
 end loop;
 perform public.audit_event(p_org,'quote.created','quote',v_quote,null,jsonb_build_object('number',v_number,'lines',jsonb_array_length(p_lines),'total',v_total));return v_quote;
end;$function$;

CREATE OR REPLACE FUNCTION public.create_invoice_draft(p_org uuid, p_customer uuid, p_due_date date, p_lines jsonb, p_order uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
 v_invoice uuid;v_number text;r jsonb;s public.services%rowtype;ol public.order_lines%rowtype;
 v_order public.orders%rowtype;q numeric;d numeric;unit_price numeric;tax_rate numeric;
 v_description text;v_unit text;v_kind text;v_item uuid;v_order_line_id uuid;
 gross numeric;disc numeric;taxable numeric;tax numeric;total numeric;
 v_sub numeric:=0;v_disc numeric:=0;v_tax numeric:=0;v_total numeric:=0;v_sort integer:=1;
 v_billed numeric;v_returned numeric;v_remaining numeric;v_seen_order_lines uuid[]:=ARRAY[]::uuid[];v_entry_mode text;
BEGIN
 PERFORM public.assert_org_access(p_org);
 PERFORM public.assert_org_permission(p_org,'invoices.create');
 IF p_order IS NULL THEN
  SELECT cs.price_entry_mode INTO v_entry_mode FROM public.company_settings cs WHERE cs.organization_id=p_org FOR SHARE;
  IF v_entry_mode IS NULL THEN RAISE EXCEPTION 'Configurez le mode de saisie HT/TTC dans les paramètres de l’entreprise'; END IF;
 END IF;
 IF p_due_date IS NULL OR p_due_date<public.magnisa_business_date() THEN RAISE EXCEPTION 'Échéance invalide'; END IF;
 IF p_lines IS NULL OR jsonb_typeof(p_lines)<>'array' OR jsonb_array_length(p_lines)<1 OR jsonb_array_length(p_lines)>100 THEN
  RAISE EXCEPTION 'La facture doit contenir entre 1 et 100 lignes';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.customers WHERE id=p_customer AND organization_id=p_org AND is_active) THEN
  RAISE EXCEPTION 'Client invalide';
 END IF;
 IF p_order IS NOT NULL THEN
  SELECT * INTO v_order FROM public.orders WHERE id=p_order AND organization_id=p_org FOR UPDATE;
  IF NOT FOUND OR v_order.customer_id<>p_customer OR v_order.status NOT IN ('confirmed','in_progress','completed') THEN
   RAISE EXCEPTION 'Commande ou client invalide';
  END IF;
 END IF;

 -- Validate all lines and remaining quantities before creating the invoice header.
 FOR r IN SELECT value FROM jsonb_array_elements(p_lines) LOOP
  v_kind:=COALESCE(NULLIF(r->>'line_kind',''),'service');
  q:=COALESCE((r->>'quantity')::numeric,0);
  d:=COALESCE((r->>'discount_pct')::numeric,0);
  v_order_line_id:=NULLIF(r->>'order_line_id','')::uuid;
  IF q<=0 OR d<0 OR d>100 THEN RAISE EXCEPTION 'Ligne de facture invalide'; END IF;

  IF v_kind='service' THEN
   IF NULLIF(r->>'service_id','') IS NULL THEN RAISE EXCEPTION 'Prestation manquante'; END IF;
   SELECT * INTO s FROM public.services WHERE id=(r->>'service_id')::uuid AND organization_id=p_org AND is_active;
   IF NOT FOUND THEN RAISE EXCEPTION 'Prestation invalide'; END IF;
   unit_price:=COALESCE(NULLIF(r->>'unit_price','')::numeric,s.unit_price);
   IF unit_price<0 THEN RAISE EXCEPTION 'Prix unitaire invalide'; END IF;
   tax_rate:=s.tax_rate;v_description:=s.name;v_unit:=s.unit;v_item:=NULL;
   IF p_order IS NOT NULL THEN
    IF v_order_line_id IS NULL OR v_order_line_id=ANY(v_seen_order_lines) THEN RAISE EXCEPTION 'Chaque prestation d’une commande doit être rattachée une seule fois à sa ligne source'; END IF;
    SELECT * INTO ol FROM public.order_lines
     WHERE id=v_order_line_id AND organization_id=p_org AND order_id=p_order AND service_id=s.id AND line_kind='service' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Ligne de prestation source invalide'; END IF;
    SELECT COALESCE(SUM(il.quantity),0) INTO v_billed
     FROM public.invoice_lines il JOIN public.invoices inv ON inv.id=il.invoice_id AND inv.organization_id=il.organization_id
     WHERE il.organization_id=p_org AND il.source_order_line_id=ol.id AND inv.status<>'cancelled';
    v_remaining:=ol.quantity-v_billed;
    IF q>v_remaining+0.00000001 THEN RAISE EXCEPTION 'La quantité facturée dépasse le reliquat de la prestation'; END IF;
    unit_price:=ol.unit_price;d:=ol.discount_pct;tax_rate:=ol.tax_rate;v_description:=ol.description;v_unit:=ol.unit;
    v_seen_order_lines:=array_append(v_seen_order_lines,ol.id);
   ELSIF v_order_line_id IS NOT NULL THEN
    RAISE EXCEPTION 'Ligne source fournie sans commande';
   ELSE unit_price:=private.commercial_price_to_ht(v_entry_mode,unit_price,tax_rate);
   END IF;
  ELSIF v_kind='merchandise' THEN
   IF p_order IS NULL OR v_order_line_id IS NULL OR NULLIF(r->>'item_id','') IS NULL THEN
    RAISE EXCEPTION 'Une marchandise doit provenir d’une ligne de commande client';
   END IF;
   IF v_order_line_id=ANY(v_seen_order_lines) THEN RAISE EXCEPTION 'Une ligne de commande ne peut apparaître qu’une fois par facture'; END IF;
   SELECT * INTO ol FROM public.order_lines
    WHERE id=v_order_line_id AND organization_id=p_org AND order_id=p_order
      AND item_id=(r->>'item_id')::uuid AND line_kind='merchandise' FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Ligne de marchandise source invalide'; END IF;
   SELECT COALESCE(SUM(il.quantity),0) INTO v_billed
    FROM public.invoice_lines il JOIN public.invoices inv ON inv.id=il.invoice_id AND inv.organization_id=il.organization_id
    WHERE il.organization_id=p_org AND il.source_order_line_id=ol.id AND inv.status<>'cancelled';
   v_returned:=private.unbilled_customer_return_quantity(p_org,ol.id);
   v_remaining:=ol.delivered_quantity-v_billed-v_returned;
   IF v_remaining<=0 OR q>v_remaining+0.00000001 THEN RAISE EXCEPTION 'La quantité facturée dépasse les marchandises effectivement livrées et non encore facturées'; END IF;
   unit_price:=ol.unit_price;d:=ol.discount_pct;tax_rate:=ol.tax_rate;
   v_description:=ol.description;v_unit:=ol.unit;v_item:=ol.item_id;
   v_seen_order_lines:=array_append(v_seen_order_lines,ol.id);
  ELSE
   RAISE EXCEPTION 'Nature de ligne de facture non prise en charge';
  END IF;

  gross:=round(q*unit_price,2);disc:=round(gross*d/100,2);taxable:=gross-disc;
  tax:=round(taxable*tax_rate/100,2);total:=taxable+tax;
  v_sub:=v_sub+taxable;v_disc:=v_disc+disc;v_tax:=v_tax+tax;v_total:=v_total+total;
 END LOOP;

 v_number:=public.next_document_number(p_org,'invoice');
 INSERT INTO public.invoices(organization_id,customer_id,order_id,number,status,issue_date,due_date,subtotal,discount_total,tax_total,total,paid_amount,balance_due,created_by)
 VALUES(p_org,p_customer,p_order,v_number,'draft',public.magnisa_business_date(),p_due_date,v_sub,v_disc,v_tax,v_total,0,v_total,auth.uid())
 RETURNING id INTO v_invoice;

 -- Rebuild the validated snapshot and persist the mixed invoice lines.
 FOR r IN SELECT value FROM jsonb_array_elements(p_lines) LOOP
  v_kind:=COALESCE(NULLIF(r->>'line_kind',''),'service');
  q:=(r->>'quantity')::numeric;v_order_line_id:=NULLIF(r->>'order_line_id','')::uuid;
  IF v_kind='service' THEN
   SELECT * INTO s FROM public.services WHERE id=(r->>'service_id')::uuid AND organization_id=p_org AND is_active;
   unit_price:=COALESCE(NULLIF(r->>'unit_price','')::numeric,s.unit_price);
   d:=COALESCE((r->>'discount_pct')::numeric,0);tax_rate:=s.tax_rate;
   v_description:=s.name;v_unit:=s.unit;v_item:=NULL;
   IF v_order_line_id IS NOT NULL THEN
    SELECT source_line.unit_price,source_line.discount_pct,source_line.tax_rate,source_line.description,source_line.unit INTO unit_price,d,tax_rate,v_description,v_unit FROM public.order_lines source_line
    WHERE source_line.id=v_order_line_id AND source_line.organization_id=p_org AND source_line.order_id=p_order AND source_line.service_id=s.id;
   ELSE unit_price:=private.commercial_price_to_ht(v_entry_mode,unit_price,tax_rate);
   END IF;
  ELSE
   SELECT source_line.unit_price,source_line.discount_pct,source_line.tax_rate,source_line.description,source_line.unit,source_line.item_id
    INTO unit_price,d,tax_rate,v_description,v_unit,v_item
   FROM public.order_lines source_line WHERE source_line.id=v_order_line_id AND source_line.organization_id=p_org AND source_line.order_id=p_order;
  END IF;
  gross:=round(q*unit_price,2);disc:=round(gross*d/100,2);taxable:=gross-disc;
  tax:=round(taxable*tax_rate/100,2);total:=taxable+tax;
  INSERT INTO public.invoice_lines(organization_id,invoice_id,service_id,item_id,line_kind,source_order_line_id,description,quantity,unit,unit_price,discount_pct,discount_amount,taxable_amount,tax_rate,tax_amount,line_total,sort_order)
  VALUES(p_org,v_invoice,CASE WHEN v_kind='service' THEN s.id ELSE NULL END,v_item,v_kind,v_order_line_id,
    v_description,q,v_unit,unit_price,d,disc,taxable,tax_rate,tax,total,v_sort);
  v_sort:=v_sort+1;
 END LOOP;
 PERFORM public.audit_event(p_org,'invoice.created_draft','invoice',v_invoice,NULL,
  jsonb_build_object('number',v_number,'order_id',p_order,'lines',jsonb_array_length(p_lines),'total',v_total));
 RETURN v_invoice;
END;
$function$;

-- Capture a self-contained, immutable fiscal snapshot on the first finalization only.
CREATE OR REPLACE FUNCTION public.capture_commercial_pricing_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_currency text;
  v_settings public.company_settings%rowtype;
  v_lines jsonb := '[]'::jsonb;
  v_should_capture boolean := false;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.commercial_pricing_snapshot IS NOT NULL THEN
    IF NEW.commercial_pricing_snapshot IS DISTINCT FROM OLD.commercial_pricing_snapshot THEN
      RAISE EXCEPTION 'Le snapshot fiscal commercial est immuable';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.commercial_pricing_snapshot IS NOT NULL THEN
    RAISE EXCEPTION 'Le snapshot fiscal commercial est généré exclusivement par la base';
  END IF;

  -- Never reconstruct a missing snapshot on an already-finalized legacy document.
  IF TG_OP = 'UPDATE' AND OLD.status <> 'draft' THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'invoices' THEN
    v_should_capture := NEW.status = 'issued';
    IF v_should_capture THEN
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'line_kind', line_kind, 'service_id', service_id, 'item_id', item_id,
        'source_order_line_id', source_order_line_id, 'description', description,
        'quantity', quantity, 'unit', unit, 'unit_price_ht', unit_price,
        'discount_pct', discount_pct, 'discount_amount', discount_amount,
        'taxable_amount', taxable_amount, 'tax_rate', tax_rate,
        'tax_amount', tax_amount, 'line_total', line_total, 'sort_order', sort_order
      ) ORDER BY sort_order), '[]'::jsonb)
      INTO v_lines FROM public.invoice_lines
      WHERE organization_id = NEW.organization_id AND invoice_id = NEW.id;
    END IF;
  ELSIF TG_TABLE_NAME = 'quotes' THEN
    v_should_capture := NEW.status IN ('sent','accepted','converted');
    IF v_should_capture THEN
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'service_id', service_id, 'description', description,
        'quantity', quantity, 'unit', unit, 'unit_price_ht', unit_price,
        'discount_pct', discount_pct, 'discount_amount', discount_amount,
        'taxable_amount', taxable_amount, 'tax_rate', tax_rate,
        'tax_amount', tax_amount, 'line_total', line_total, 'sort_order', sort_order
      ) ORDER BY sort_order), '[]'::jsonb)
      INTO v_lines FROM public.quote_lines
      WHERE organization_id = NEW.organization_id AND quote_id = NEW.id;
    END IF;
  END IF;

  IF NOT v_should_capture THEN RETURN NEW; END IF;

  SELECT currency INTO v_currency FROM public.organizations WHERE id = NEW.organization_id;
  SELECT * INTO v_settings FROM public.company_settings WHERE organization_id = NEW.organization_id;

  NEW.commercial_pricing_snapshot := jsonb_build_object(
    'version', 2,
    'captured_at', statement_timestamp(),
    'captured_by', auth.uid(),
    'currency', v_currency,
    'price_entry_mode', v_settings.price_entry_mode,
    'amount_display_mode', v_settings.amount_display_mode,
    'vat_status', v_settings.vat_status,
    'vat_rate', v_settings.vat_rate,
    'fiscal_profile_confirmed', v_settings.fiscal_profile_confirmed,
    'rounding_rule', 'unit_price_2dp_line_tax_2dp',
    'document_totals', jsonb_build_object(
      'subtotal', NEW.subtotal,
      'discount_total', NEW.discount_total,
      'tax_total', NEW.tax_total,
      'total', NEW.total
    ),
    'line_items', v_lines
  );
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.capture_commercial_pricing_snapshot() FROM PUBLIC, anon, authenticated;


-- A quote becomes externally issued when sent; freeze its appearance at that first transition.
DROP TRIGGER IF EXISTS capture_quote_appearance ON public.quotes;
CREATE TRIGGER capture_quote_appearance
AFTER INSERT OR UPDATE OF status ON public.quotes
FOR EACH ROW EXECUTE FUNCTION public.capture_document_appearance('quote','sent,accepted,converted');

COMMIT;
