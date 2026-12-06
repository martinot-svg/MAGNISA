"use client";

import { FinancialAccountCreationFields } from "@/components/financial-account-creation-fields";
import { FormDialog } from "@/components/form-dialog";

type Institution = {id:string;display_name:string;category:"bank"|"microfinance";verification_status:string};
type InstitutionLocation = {id:string;institution_id:string;branch_name:string;city:string;region:string|null;address:string|null;verification_status:string};

export function TreasuryAccountDialog({
  createAccount,
  institutions = [],
  locations = [],
}: {
  createAccount: (data: FormData) => Promise<void>;
  institutions?: Institution[];
  locations?: InstitutionLocation[];
}) {
  return (
    <FormDialog title="Nouveau compte" buttonLabel="+ Nouveau compte">
      <form action={createAccount} className="form">
        <p className="muted">
          Le solde n'est jamais saisi manuellement : il évolue uniquement par les opérations enregistrées.
        </p>
        <FinancialAccountCreationFields institutions={institutions} locations={locations} />
      </form>
    </FormDialog>
  );
}
