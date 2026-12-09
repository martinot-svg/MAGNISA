-- The original table CHECK constraint must accept the new generic account type.
ALTER TABLE public.financial_accounts
  DROP CONSTRAINT IF EXISTS financial_accounts_type_check;
ALTER TABLE public.financial_accounts
  ADD CONSTRAINT financial_accounts_type_check
  CHECK (type IN ('bank','cash','mobile_money','cheque_clearing','other')) NOT VALID;
ALTER TABLE public.financial_accounts
  VALIDATE CONSTRAINT financial_accounts_type_check;

-- Add the generic "other" treasury account without changing the accounting
-- classification of existing account types. Unknown PCG mapping remains NULL.
CREATE OR REPLACE FUNCTION public.lot1_create_financial_account(p_org uuid,p_name text,p_type text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public
AS $func$
DECLARE
  v_id uuid;
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org,'treasury.transfer');
  IF p_name IS NULL OR length(trim(p_name)) < 2 THEN
    RAISE EXCEPTION 'Nom de compte invalide';
  END IF;
  IF p_type NOT IN ('bank','cash','mobile_money','cheque_clearing','other') THEN
    RAISE EXCEPTION 'Type de compte invalide';
  END IF;
  INSERT INTO public.financial_accounts(organization_id,name,type,balance,is_active)
  VALUES(p_org,trim(p_name),p_type,0,true)
  RETURNING id INTO v_id;
  PERFORM public.audit_event(p_org,'financial_account.created','financial_account',v_id,NULL,
    jsonb_build_object('name',trim(p_name),'type',p_type));
  RETURN v_id;
END;
$func$;

REVOKE ALL ON FUNCTION public.lot1_create_financial_account(uuid,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.lot1_create_financial_account(uuid,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.create_financial_account_detailed(
  p_org uuid,
  p_type text,
  p_name text,
  p_details jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_id uuid;
  v_category text;
  v_ref text;
  v_currency text;
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org,'treasury.transfer');

  IF p_type NOT IN ('bank','cash','mobile_money','cheque_clearing','other') THEN
    RAISE EXCEPTION 'Type invalide';
  END IF;
  IF length(trim(coalesce(p_name,''))) < 2 OR jsonb_typeof(p_details) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Compte invalide';
  END IF;

  v_currency := upper(btrim(coalesce(p_details->>'currency','')));
  IF v_currency !~ '^[A-Z]{3}$' THEN
    RAISE EXCEPTION 'Code devise invalide : trois lettres ISO 4217 sont requises';
  END IF;
  IF p_type='mobile_money' AND v_currency <> 'MGA' THEN
    RAISE EXCEPTION 'Les comptes Mobile Money malgaches doivent être libellés en MGA';
  END IF;
  p_details := jsonb_set(p_details,'{currency}',to_jsonb(v_currency),true);

  IF p_type='mobile_money' THEN
    IF p_details->>'service' NOT IN ('MVola','Orange Money','Airtel Money') THEN
      RAISE EXCEPTION 'Service invalide';
    END IF;
    IF (p_details->>'operator') IS DISTINCT FROM
      (CASE p_details->>'service' WHEN 'MVola' THEN 'Yas' WHEN 'Orange Money' THEN 'Orange' ELSE 'Airtel' END) THEN
      RAISE EXCEPTION 'Operateur invalide';
    END IF;
    IF p_details->>'account_type' NOT IN ('personal','business','merchant') THEN
      RAISE EXCEPTION 'Categorie invalide';
    END IF;
    v_ref := regexp_replace(coalesce(p_details->>'phone',''),'[ .-]','','g');
    IF v_ref !~ '^\+261[0-9]{9}$' THEN RAISE EXCEPTION 'Numero invalide'; END IF;
    IF EXISTS (
      SELECT 1 FROM public.financial_accounts
      WHERE organization_id=p_org AND type='mobile_money'
        AND regexp_replace(coalesce(details->>'phone',''),'[ .-]','','g')=v_ref
    ) THEN RAISE EXCEPTION 'Numero deja associe'; END IF;
  ELSIF p_type='bank' THEN
    IF length(trim(coalesce(p_details->>'bank',''))) < 2
       OR length(trim(coalesce(p_details->>'holder',''))) < 2
       OR length(trim(coalesce(p_details->>'account_number',''))) < 2
       OR p_details->>'bank_type' NOT IN ('current','savings','term','other')
 THEN
      RAISE EXCEPTION 'Informations bancaires incompletes';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.financial_accounts
      WHERE organization_id=p_org AND type='bank'
        AND details->>'bank'=p_details->>'bank'
        AND details->>'account_number'=p_details->>'account_number'
    ) THEN RAISE EXCEPTION 'Compte bancaire deja existant'; END IF;
  ELSIF p_type='cash' THEN
    IF length(trim(coalesce(p_details->>'responsible',''))) < 2
       OR p_details->>'cash_type' NOT IN ('main','secondary','petty','sales','other') THEN
      RAISE EXCEPTION 'Informations de caisse incompletes';
    END IF;
  ELSIF p_type='cheque_clearing' THEN
    IF p_details->>'category' NOT IN ('clients','other','all') THEN
      RAISE EXCEPTION 'Categorie invalide';
    END IF;
  ELSIF p_type='other' THEN
    IF length(trim(coalesce(p_name,''))) < 2 THEN
      RAISE EXCEPTION 'Nom de compte invalide';
    END IF;
  END IF;

  v_id := public.lot1_create_financial_account(p_org,p_name,p_type);
  v_category := p_details->>'account_type';
  UPDATE public.financial_accounts
  SET details=p_details,
      mvola_account_category=CASE WHEN p_type='mobile_money' AND p_details->>'service'='MVola'
        THEN v_category ELSE NULL END
  WHERE id=v_id AND organization_id=p_org;

  PERFORM public.audit_event(p_org,'financial_account.details_set','financial_account',v_id,NULL,
    jsonb_build_object('type',p_type,'currency',v_currency));
  RETURN v_id;
END;
$function$;

ALTER FUNCTION public.create_financial_account_detailed(uuid,text,text,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_financial_account_detailed(uuid,text,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.create_financial_account_detailed(uuid,text,text,jsonb) TO authenticated;
