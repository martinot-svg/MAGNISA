export type WorkingCapitalNature = "operating_asset" | "operating_liability";
export type WorkingCapitalMovement = {
  code: string;
  openingBalance: number;
  closingBalance: number;
  nature: WorkingCapitalNature | null;
};
export type OperatingCashFlowBridgeInput = {
  profitBeforeTax: number;
  nonCashExpenses: number;
  nonCashIncome: number;
  workingCapitalMovements: WorkingCapitalMovement[];
  directOperatingCashFlow: number;
  sourceDataComplete: boolean;
};
export type OperatingCashFlowBridge = {
  profitBeforeTax: number;
  nonCashExpenses: number;
  nonCashIncome: number;
  workingCapitalEffect: number;
  calculatedOperatingCashFlow: number;
  directOperatingCashFlow: number;
  reconciliationDifference: number;
  unclassifiedCodes: string[];
  blockingIssues: string[];
  ready: boolean;
};
const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

/**
 * Reconciles the indirect operating cash-flow calculation with independently
 * classified direct cash movements. Asset increases consume cash; liability
 * increases provide cash. Balances must use consistent PCG-normal signs.
 */
export function buildOperatingCashFlowBridge(
  input: OperatingCashFlowBridgeInput,
): OperatingCashFlowBridge {
  const blockingIssues: string[] = [];
  const unclassifiedCodes: string[] = [];
  const numericValues = [
    input.profitBeforeTax,
    input.nonCashExpenses,
    input.nonCashIncome,
    input.directOperatingCashFlow,
  ];
  if (!numericValues.every(Number.isFinite)) {
    blockingIssues.push("Une donnée numérique du rapprochement des flux opérationnels est invalide.");
  }
  if (!input.sourceDataComplete) {
    blockingIssues.push("Les données sources du rapprochement indirect ne sont pas complètes.");
  }

  let workingCapitalEffect = 0;
  for (const movement of input.workingCapitalMovements) {
    if (!Number.isFinite(movement.openingBalance) || !Number.isFinite(movement.closingBalance)) {
      blockingIssues.push("Solde de fonds de roulement invalide pour le compte " + movement.code + ".");
      continue;
    }
    if (!movement.nature) {
      unclassifiedCodes.push(movement.code);
      continue;
    }
    const change = movement.closingBalance - movement.openingBalance;
    workingCapitalEffect += movement.nature === "operating_asset" ? -change : change;
  }

  const roundedWorkingCapitalEffect = round(workingCapitalEffect);
  const calculatedOperatingCashFlow = round(
    input.profitBeforeTax + input.nonCashExpenses - input.nonCashIncome + roundedWorkingCapitalEffect,
  );
  const reconciliationDifference = round(
    calculatedOperatingCashFlow - input.directOperatingCashFlow,
  );
  if (unclassifiedCodes.length) {
    blockingIssues.push(
      "Comptes de fonds de roulement sans nature opérationnelle confirmée : " +
      unclassifiedCodes.join(", ") + ".",
    );
  }
  if (Math.abs(reconciliationDifference) >= 0.01) {
    blockingIssues.push(
      "Écart de rapprochement entre flux opérationnel indirect et direct : " +
      reconciliationDifference + ".",
    );
  }

  return {
    profitBeforeTax: round(input.profitBeforeTax),
    nonCashExpenses: round(input.nonCashExpenses),
    nonCashIncome: round(input.nonCashIncome),
    workingCapitalEffect: roundedWorkingCapitalEffect,
    calculatedOperatingCashFlow,
    directOperatingCashFlow: round(input.directOperatingCashFlow),
    reconciliationDifference,
    unclassifiedCodes,
    blockingIssues,
    ready: blockingIssues.length === 0,
  };
}
