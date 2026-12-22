import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("Trésorerie: robustesse des données optionnelles", () => {
  const panels = readFileSync(resolve(process.cwd(),"src/components/treasury-progressive-panels.tsx"),"utf8");
  it("sépare les erreurs PostgREST de la véritable absence de transferts", () => {
    expect(panels).toContain('from("magnisa_internal_transfers")');
    expect(panels).toContain('.eq("organization_id", ctx.organizationId)');
    expect(panels).toContain("const { data, error } = await ctx.supabase.from");
  });
  it("ne permet pas d'enregistrer un virement si le registre ne répond pas", () => {
    expect(panels).toContain('{error ? <p role="alert" className="error">');
    expect(panels).toContain("Le suivi des transferts internes est temporairement indisponible.");
    expect(panels).toContain("Aucun nouveau virement ne peut être confirmé depuis cet écran");
  });
});


describe("Trésorerie: référentiel des banques et microfinances", () => {
  const accountFields = readFileSync(resolve(process.cwd(),"src/components/financial-account-creation-fields.tsx"),"utf8");
  const accountDialog = readFileSync(resolve(process.cwd(),"src/components/treasury-account-dialog.tsx"),"utf8");
  const source = readFileSync(resolve(process.cwd(),"src/app/(app)/tresorerie/page.tsx"),"utf8") + readFileSync(resolve(process.cwd(),"src/components/treasury-progressive-panels.tsx"),"utf8");

  it("affiche les banques et microfinances depuis le catalogue, sans liste bancaire dupliquée", () => {
    expect(accountFields).toContain("institutions.map(item");
    expect(accountFields).toContain('item.category==="microfinance"');
    expect(accountFields).toContain("institutionLocations.map(item");
    expect(accountFields).toContain('institutionId==="manual"');
    expect(accountFields).not.toContain('["BNI Madagascar","BOA Madagascar"');
    expect(accountDialog).toContain("institutions={institutions}");
    expect(accountDialog).toContain("locations={locations}");
  });

  it("charge uniquement les établissements malgaches actifs accessibles à l'organisation", () => {
    expect(source).toContain('from("financial_institutions")');
    expect(source).toContain('.eq("country_code","MG").eq("is_active",true)');
    expect(source).toContain("organization_id.is.null,organization_id.eq.");
    expect(source).toContain('from("financial_institution_locations")');
    expect(source).toMatch(/\.eq\("is_active",\s*true\)\s*\.or\(/);
  });

  it("revalide côté serveur l'établissement et rattache chaque agence à celui-ci", () => {
    expect(source).toContain('.eq("id",institutionId).eq("country_code","MG").eq("is_active",true)');
    expect(source).toContain('["bank","microfinance"].includes(institution.category)');
    expect(source).toContain('.eq("institution_id",institution.id)');
    expect(source).toContain('.eq("id",locationId).eq("institution_id",institution.id).eq("is_active",true)');
    expect(source).toContain("Agence ou point de service invalide pour cet établissement.");
  });
});


describe("Trésorerie: alimentation automatique depuis les modules", () => {
  const core = readFileSync(resolve(process.cwd(),"src/server/actions/core.ts"),"utf8");
  const accounting = readFileSync(resolve(process.cwd(),"src/server/actions/accounting.ts"),"utf8");
  const payroll = readFileSync(resolve(process.cwd(),"src/app/(app)/paie/page.tsx"),"utf8");
  const loans = readFileSync(resolve(process.cwd(),"src/app/(app)/emprunts/[id]/page.tsx"),"utf8");
  const commissions = readFileSync(resolve(process.cwd(),"src/server/actions/commissions.ts"),"utf8");

  it("conserve les RPC sécurisées et idempotentes pour les encaissements et décaissements courants", () => {
    expect(core).toContain('rpc("lot1_record_invoice_payment_idempotent"');
    expect(core).toContain('rpc("lot1_transfer_funds_idempotent"');
    expect(accounting).toContain('rpc("lot1_record_expense_v2_idempotent"');
    expect(accounting).toContain('rpc("lot2_record_supplier_payment_v2_idempotent"');
    expect(payroll).toContain('rpc("lot2_record_payroll_payment_idempotent"');
  });

  it("rattache les remboursements d'emprunt et commissions à un compte de trésorerie", () => {
    expect(loans).toContain('rpc("record_loan_repayment"');
    expect(loans).toContain("p_financial_account_id");
    expect(loans).toContain("p_request_key");
    expect(commissions).toContain('rpc("record_commission_payment"');
    expect(commissions).toContain("p_account:");
    expect(commissions).toContain("p_request_key:");
  });
});


describe("Trésorerie: navigation complète et prévisions sécurisées", () => {
  const navigation = readFileSync(resolve(process.cwd(),"src/components/treasury-navigation.tsx"),"utf8");
  const page = readFileSync(resolve(process.cwd(),"src/app/(app)/tresorerie/page.tsx"),"utf8") + readFileSync(resolve(process.cwd(),"src/components/treasury-progressive-panels.tsx"),"utf8");
  const forecastMigration = readFileSync(resolve(process.cwd(),"supabase/migrations/20261206130000_treasury_forecast_read_model.sql"),"utf8");

  it("expose les neuf espaces avec la famille d'icônes MAGNISA", () => {
    for (const id of ["dashboard","accounts","receipts","disbursements","transfers","reconciliation","forecasts","cashJournal","reports"]) {
      expect(navigation).toContain(`id: "${id}"`);
    }
    // Contrat aligné sur les icônes SVG à dégradé MAGNISA.
    expect(navigation).toContain("linearGradient");
    for (const token of [
      "var(--mg-logo-cyan)",
      "var(--mg-logo-blue)",
      "var(--mg-logo-indigo)",
      "var(--mg-logo-violet)",
      "var(--mg-logo-magenta)",
    ]) {
      expect(navigation).toContain(token);
    }
    expect(navigation).toContain("url(#");
  });

  it("sépare encaissements, décaissements, journal et rapports sans compter les transferts comme flux externes", () => {
    expect(page).toContain('select("id,magnisa_reference,financial_account_id,transaction_date,amount,kind,source_type,description,reference")');
    expect(page).toContain('t.source_type === "transfer"');
    expect(page).toContain("receiptTransactions");
    expect(page).toContain("disbursementTransactions");
    expect(page).toContain("cashJournal=");
    expect(page).toContain('href="/rapports"');
    expect(page).toContain('href="/etats-financiers"');
    expect(page).toContain("TreasuryBankStatementImport");
    expect(page).toContain('rpc("create_financial_bank_statement"');
    expect(page).toContain('rpc("match_financial_bank_statement_line"');
    expect(page).toContain('rpc("ignore_financial_bank_statement_line"');
    expect(page).toContain('rpc("finalize_financial_bank_statement"');
  });

  it("protège les prévisions par permissions et les garde strictement en lecture seule", () => {
    expect(page).toContain('rpc("get_treasury_forecast"');
    expect(forecastMigration).toContain("SECURITY DEFINER");
    expect(forecastMigration).toContain("public.assert_org_access(p_org)");
    expect(forecastMigration).toContain("public.has_org_permission(p_org, 'treasury.view')");
    expect(forecastMigration).toContain("public.has_org_permission(p_org, 'billing.view')");
    expect(forecastMigration).toContain("public.has_org_permission(p_org, 'suppliers.view')");
    expect(forecastMigration).toContain("public.has_org_permission(p_org, 'finance.view')");
    expect(forecastMigration).toContain("public.has_org_permission(p_org, 'payroll.view')");
    expect(forecastMigration).toContain("GRANT EXECUTE ON FUNCTION public.get_treasury_forecast(uuid, integer) TO authenticated");
    expect(forecastMigration).not.toMatch(/insert into public\.|update public\.|delete from public\./i);
  });
});


describe("Trésorerie: intégrité des devises", () => {
  const accountFields = readFileSync(resolve(process.cwd(),"src/components/financial-account-creation-fields.tsx"),"utf8");
  const transferForm = readFileSync(resolve(process.cwd(),"src/components/internal-transfer-form.tsx"),"utf8");
  const page = readFileSync(resolve(process.cwd(),"src/app/(app)/tresorerie/page.tsx"),"utf8");
  const currencyMigration = readFileSync(resolve(process.cwd(),"supabase/migrations/20261206140000_treasury_currency_integrity.sql"),"utf8");

  it("impose MGA aux portefeuilles Mobile Money dans l'interface, le serveur et la base", () => {
    expect(accountFields).toContain('type==="mobile_money"');
    expect(accountFields).toContain('name="currency" value="MGA"');
    expect(page).toContain('type==="mobile_money" && currency!=="MGA"');
    expect(currencyMigration).toContain("financial_accounts_mobile_money_mga_only");
  });

  it("bloque les transferts entre comptes de devises différentes", () => {
    expect(transferForm).toContain("compatibleDestinations");
    expect(transferForm).toContain("sameCurrency");
    expect(transferForm).toContain("Les transferts entre devises différentes sont bloqués");
    expect(currencyMigration).toContain("v_source_currency <> v_destination_currency");
  });

  it("préserve la devise source des mouvements et applique la conversion uniquement à l’affichage", () => {
    expect(page).toContain("const accountCurrency");
    expect(page).toContain("const transactionCurrency");
    expect(page).toContain("totalsByCurrency");
    expect(page).toContain("sourceCurrency={transactionCurrency(t)}");
    expect(page).toContain("sourceCurrency={accountCurrency(a)}");
  });
});


describe("Trésorerie: permission de rapprochement externe", () => {
  const permissions = readFileSync(resolve(process.cwd(),"src/lib/permissions.ts"),"utf8");
  const migration = readFileSync(resolve(process.cwd(),"supabase/migrations/20261206150000_treasury_reconciliation_permission.sql"),"utf8");
  const sqlContract = readFileSync(resolve(process.cwd(),"supabase/tests/treasury-reconciliation-permission.sql"),"utf8");

  it("réserve l'import et le lettrage aux rôles de direction et de finance", () => {
    expect(permissions).toContain('"treasury.reconcile"');
    for (const role of ["owner","admin","director","finance_manager","accountant"]) {
      const start = permissions.indexOf(`  ${role}: new Set<Permission>([`);
      const end = permissions.indexOf("  ]),",start);
      expect(start).toBeGreaterThanOrEqual(0);
      expect(permissions.slice(start,end)).toContain('"treasury.reconcile"');
    }
    const cashierStart = permissions.indexOf('  cashier: new Set<Permission>([');
    const cashierEnd = permissions.indexOf("  ]),",cashierStart);
    expect(permissions.slice(cashierStart,cashierEnd)).not.toContain('"treasury.reconcile"');
  });

  it("applique la même séparation des rôles côté PostgreSQL", () => {
    expect(migration).toContain("'treasury.reconcile'");
    expect(sqlContract).toContain("treasury.reconcile");
    expect(sqlContract).toContain("Cashier role must remain read-only");
  });
});


describe("Trésorerie: import sécurisé des relevés", () => {
  const nextConfig = readFileSync(resolve(process.cwd(),"next.config.ts"),"utf8");
  const storageMigration = readFileSync(resolve(process.cwd(),"supabase/migrations/20261206180000_treasury_statement_storage_policy_qualification.sql"),"utf8");
  const storageContract = readFileSync(resolve(process.cwd(),"supabase/tests/treasury-bank-statement-storage-policy.sql"),"utf8");

  it("autorise le téléversement plafonné à 10 Mio via Server Actions avec marge multipart", () => {
    expect(nextConfig).toContain('serverActions: { bodySizeLimit: "12mb" }');
  });

  it("qualifie le vrai chemin de l'objet dans les politiques privées de stockage", () => {
    expect(storageMigration).toContain("storage.foldername(storage.objects.name)");
    expect(storageMigration).not.toMatch(/storage\.foldername\(a\.name\)/);
    expect(storageContract).toContain("objects.name");
  });
});
