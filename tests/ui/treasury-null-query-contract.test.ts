import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("Trésorerie: robustesse des données optionnelles", () => {
  const source = readFileSync(resolve(process.cwd(),"src/app/(app)/tresorerie/page.tsx"),"utf8");
  it("sépare les erreurs PostgREST de la véritable absence de transferts", () => {
    expect(source).toContain("const internalTransfers=internalTransfersData??[];");
    expect(source).toContain("const reconciliations=reconciliationsData??[];");
    expect(source).toContain("internalTransfersError");
    expect(source).toContain("reconciliationsError");
  });
  it("ne permet pas d'enregistrer un virement si le registre ne répond pas", () => {
    expect(source).toContain("internalTransfersError\n              ?");
    expect(source).toContain("Le suivi des transferts internes est temporairement indisponible.");
    expect(source).toContain("role=\"alert\"");
  });
});


describe("Trésorerie: référentiel des banques et microfinances", () => {
  const accountFields = readFileSync(resolve(process.cwd(),"src/components/financial-account-creation-fields.tsx"),"utf8");
  const accountDialog = readFileSync(resolve(process.cwd(),"src/components/treasury-account-dialog.tsx"),"utf8");
  const source = readFileSync(resolve(process.cwd(),"src/app/(app)/tresorerie/page.tsx"),"utf8");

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
    expect(source).toContain('.eq("is_active",true).or(');
  });

  it("revalide côté serveur l'établissement et rattache chaque agence à celui-ci", () => {
    expect(source).toContain('.eq("id",institutionId).eq("country_code","MG").eq("is_active",true)');
    expect(source).toContain('["bank","microfinance"].includes(institution.category)');
    expect(source).toContain('.eq("institution_id",institution.id)');
    expect(source).toContain('.eq("id",locationId).eq("institution_id",institution.id).eq("is_active",true)');
    expect(source).toContain("Agence ou point de service invalide pour cet établissement.");
  });
});
