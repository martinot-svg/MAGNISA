import Link from "next/link";
import { DisplayAmount, CurrencyDisplayProvider } from "@/components/currency-display-context";
import { DisplayCurrencySelector } from "@/components/display-currency-selector";
import type { DisplayCurrency, OfficialCurrencyRate } from "@/lib/currency-display";
import { cookies } from "next/headers";
import { requireUser } from "@/lib/current-org";
import { PendingSubmitButton } from "@/components/pending-submit-button";
import { returnToPersonalSpaceAction } from "@/server/actions/organization";
import { PERSONAL_BUDGET_ACCESS_COOKIE, verifyPersonalBudgetAccessToken } from "@/lib/auth/personal-budget-access";
import {
  createPersonalBudgetAccount,
  createPersonalBudgetCategory,
  createPersonalBudgetGoal,
  createPersonalBudgetTransaction,
  updatePersonalBudgetGoal,
  unlockPersonalBudgetAction,
} from "@/server/actions/personal-budget";

const dateLabel = (value: string) => new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(new Date(value + (value.length === 10 ? "T12:00:00" : "")));

export default async function PersonalBudgetPage() {
  const { supabase, user } = await requireUser();
  const cookieStore = await cookies();
  const accessToken = cookieStore.get(PERSONAL_BUDGET_ACCESS_COOKIE)?.value;
  if (!verifyPersonalBudgetAccessToken(user.id, accessToken)) {
    return <main className="auth authPremium" style={{maxWidth:560,margin:"48px auto"}}>
      <p className="eyebrow">MAGNISA — Sécurité personnelle</p>
      <h1>Confirmer ton identité</h1>
      <p className="muted">Saisis à nouveau le mot de passe de ton compte MAGNISA pour ouvrir ton budget personnel.</p>
      <form action={unlockPersonalBudgetAction} className="form">
        <label>Mot de passe MAGNISA<input name="password" type="password" autoComplete="current-password" required /></label>
        <PendingSubmitButton pendingLabel="Vérification en cours…">Déverrouiller mon budget</PendingSubmitButton>
      </form>
      <Link href="/espace-personnel" className="button">Annuler et revenir à Mon espace</Link>
    </main>;
  }
  const [accountsResult, categoriesResult, transactionsResult, goalsResult, reportsResult, userCurrencyResult, ratesResult] = await Promise.all([
    (supabase as any).from("personal_budget_account_balances").select("*").eq("user_id", user.id).order("account_name"),
    (supabase as any).from("personal_budget_categories").select("id,name,kind").eq("user_id", user.id).order("name"),
    (supabase as any).from("personal_budget_transactions").select("id,kind,amount,currency,transaction_date,description,notes,category_id,account_id").eq("user_id", user.id).order("transaction_date", { ascending: false }).order("created_at", { ascending: false }).limit(50),
    (supabase as any).from("personal_budget_goals").select("id,title,target_amount,current_amount,currency,target_date,status").eq("user_id", user.id).order("created_at", { ascending: false }),
    (supabase as any).from("personal_budget_monthly_reports").select("month,currency,total_income,total_expenses,net_total,transaction_count").eq("user_id", user.id).order("month", { ascending: false }).limit(12),
    (supabase as any).from("user_display_preferences").select("display_currency").eq("user_id", user.id).maybeSingle(),
    (supabase as any).from("currency_exchange_rates").select("base_currency,quote_currency,rate,rate_date,checked_at,source_code,source_label,source_url").eq("source_code","BFM_REFERENCE").order("rate_date",{ascending:false}).order("checked_at",{ascending:false}).limit(10),
  ]);
  if ([accountsResult,categoriesResult,transactionsResult,goalsResult,reportsResult].some(result => result.error)) {
    throw new Error("Impossible de charger le budget personnel.");
  }
  const accounts = accountsResult.data ?? [];
  const categories = categoriesResult.data ?? [];
  const transactions = transactionsResult.data ?? [];
  const goals = goalsResult.data ?? [];
  const reports = reportsResult.data ?? [];
  const categoryNames = new Map<string, string>(categories.map((item: any) => [String(item.id), String(item.name)]));
  const accountNames = new Map<string, string>(accounts.map((item: any) => [String(item.account_id), String(item.account_name)]));
  const accountCurrencies = [...new Set(accounts.map((item: any) => item.currency))] as string[];
  const storedCurrency = userCurrencyResult.data?.display_currency;
  const displayCurrency: DisplayCurrency = storedCurrency === "EUR" || storedCurrency === "USD" ? storedCurrency : "MGA";
  const currencyRates = (ratesResult.data ?? []) as OfficialCurrencyRate[];
  const currencyToday = new Intl.DateTimeFormat("en-CA", { timeZone: "Indian/Antananarivo" }).format(new Date());

  return <CurrencyDisplayProvider currency={displayCurrency} rates={currencyRates}><main className="auth authPremium" style={{maxWidth:1120,margin:"0 auto",paddingBottom:40}}>
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}>
      <div><p className="eyebrow">MAGNISA — Compte personnel</p><h1>Mon budget personnel</h1><p className="muted">Revenus, dépenses et épargne personnels.</p></div>
      <div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}><DisplayCurrencySelector initialCurrency={displayCurrency} rates={currencyRates} today={currencyToday}/><form action={returnToPersonalSpaceAction}><PendingSubmitButton className="button" pendingLabel="Retour en cours…">Quitter cet espace</PendingSubmitButton></form></div>
    </div>

    <section className="card section">
      <h2>Mes soldes</h2>
      {!accounts.length ? <p className="muted">Crée un compte personnel pour commencer à suivre tes soldes.</p> : <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,220px),1fr))",gap:12}}>
        {accounts.map((account:any)=><article className="card" key={account.account_id} style={{padding:16}}>
          <p className="muted">{account.account_name}</p><h2>{<DisplayAmount amount={Number(account.current_balance)} sourceCurrency={account.currency}/>}</h2>
          <small className="muted">Solde initial : {<DisplayAmount amount={Number(account.opening_balance)} sourceCurrency={account.currency}/>}</small>
        </article>)}
      </div>}
      <form action={createPersonalBudgetAccount} className="form" style={{marginTop:16}}>
        <h3>Ajouter un compte ou portefeuille</h3>
        <label>Nom du compte<input name="name" required minLength={2} maxLength={100} placeholder="Ex. Portefeuille principal"/></label>
        <label>Devise<select name="currency" defaultValue="MGA"><option value="MGA">MGA — Ariary</option><option value="EUR">EUR — Euro</option><option value="USD">USD — Dollar US</option></select></label>
        <label>Solde initial<input name="opening_balance" type="number" step="0.01" defaultValue="0" required/></label>
        <PendingSubmitButton pendingLabel="Création en cours…">Créer le compte</PendingSubmitButton>
      </form>
    </section>

    <section className="card section">
      <h2>Enregistrer une opération</h2>
      {!accounts.length ? <p className="muted">Crée d'abord un compte personnel ci-dessus.</p> : <form action={createPersonalBudgetTransaction} className="form">
        <label>Type<select name="kind" defaultValue="expense"><option value="expense">Dépense</option><option value="income">Revenu</option></select></label>
        <label>Compte<select name="account_id" required>{accounts.map((a:any)=><option key={a.account_id} value={a.account_id}>{a.account_name} ({a.currency})</option>)}</select></label>
        <label>Catégorie<select name="category_id" defaultValue=""><option value="">Sans catégorie</option>{categories.map((c:any)=><option key={c.id} value={c.id}>{c.name} · {c.kind==="income"?"Revenu":c.kind==="expense"?"Dépense":"Mixte"}</option>)}</select></label>
        <label>Montant<input name="amount" type="number" min="0.01" step="0.01" required/></label>
        <label>Date<input name="transaction_date" type="date" defaultValue={new Date().toISOString().slice(0,10)} required/></label>
        <label>Libellé<input name="description" minLength={2} maxLength={240} required placeholder="Ex. Achat fournitures"/></label>
        <label>Note (facultatif)<textarea name="notes" maxLength={2000} rows={2}/></label>
        <PendingSubmitButton pendingLabel="Enregistrement en cours…">Enregistrer l'opération</PendingSubmitButton>
      </form>}
      <form action={createPersonalBudgetCategory} className="form" style={{marginTop:20}}>
        <h3>Créer une catégorie</h3>
        <label>Nom<input name="name" minLength={2} maxLength={80} required placeholder="Ex. Transport"/></label>
        <label>Type<select name="kind" defaultValue="expense"><option value="expense">Dépense</option><option value="income">Revenu</option><option value="both">Mixte</option></select></label>
        <PendingSubmitButton className="button" pendingLabel="Ajout en cours…">Ajouter la catégorie</PendingSubmitButton>
      </form>
    </section>

    <section className="card section">
      <h2>Historique des opérations</h2>
      {!transactions.length ? <p className="muted">Aucune opération enregistrée.</p> : <div className="tableWrap"><table><thead><tr><th>Date</th><th>Libellé</th><th>Compte</th><th>Catégorie</th><th>Type</th><th>Montant</th></tr></thead><tbody>
        {transactions.map((t:any)=><tr key={t.id}><td>{dateLabel(t.transaction_date)}</td><td>{t.description}</td><td>{accountNames.get(t.account_id)||"Compte"}</td><td>{categoryNames.get(t.category_id)||"—"}</td><td>{t.kind==="income"?"Revenu":"Dépense"}</td><td>{t.kind==="income"?"+":"−"}{<DisplayAmount amount={Number(t.amount)} sourceCurrency={t.currency}/>}</td></tr>)}
      </tbody></table></div>}
    </section>

    <section className="card section">
      <h2>Objectifs d'épargne</h2>
      <form action={createPersonalBudgetGoal} className="form">
        <label>Nom de l'objectif<input name="title" minLength={2} maxLength={120} required placeholder="Ex. Épargne de précaution"/></label>
        <label>Montant cible<input name="target_amount" type="number" min="0.01" step="0.01" required/></label>
        <label>Devise<select name="currency" defaultValue={accountCurrencies[0]||"MGA"}>{[...new Set(["MGA","EUR","USD",...accountCurrencies])].map(c=><option key={c} value={c}>{c}</option>)}</select></label>
        <label>Date cible (facultatif)<input name="target_date" type="date"/></label>
        <PendingSubmitButton pendingLabel="Création en cours…">Créer l'objectif</PendingSubmitButton>
      </form>
      {!goals.length ? <p className="muted">Aucun objectif d'épargne pour le moment.</p> : goals.map((goal:any)=><article className="card" key={goal.id} style={{padding:14,marginTop:12}}>
        <div style={{display:"flex",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}><strong>{goal.title}</strong><span>{<DisplayAmount amount={Number(goal.current_amount)} sourceCurrency={goal.currency}/>} / {<DisplayAmount amount={Number(goal.target_amount)} sourceCurrency={goal.currency}/>}</span></div>
        <progress value={Number(goal.current_amount)} max={Number(goal.target_amount)} style={{width:"100%",margin:"10px 0"}}/>
        <small className="muted">{goal.target_date ? "Échéance : " + dateLabel(goal.target_date) : "Sans échéance"} · {goal.status==="completed"?"Atteint":goal.status==="paused"?"En pause":"En cours"}</small>
        <form action={updatePersonalBudgetGoal} className="form" style={{marginTop:10}}>
          <input type="hidden" name="goal_id" value={goal.id}/>
          <label>Progression actuelle<input name="current_amount" type="number" min="0" max={goal.target_amount} step="0.01" defaultValue={goal.current_amount} required/></label>
          <PendingSubmitButton className="button" pendingLabel="Mise à jour…">Mettre à jour</PendingSubmitButton>
        </form>
      </article>)}
    </section>

    <section className="card section">
      <h2>Rapports mensuels</h2>
      {!reports.length ? <p className="muted">Les rapports apparaîtront dès l'enregistrement de tes premières opérations.</p> : <div className="tableWrap"><table><thead><tr><th>Mois</th><th>Revenus</th><th>Dépenses</th><th>Solde net</th><th>Opérations</th></tr></thead><tbody>
        {reports.map((r:any)=><tr key={r.month+r.currency}><td>{new Intl.DateTimeFormat("fr-FR",{month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(r.month))} · {r.currency}</td><td>{<DisplayAmount amount={Number(r.total_income)} sourceCurrency={r.currency}/>}</td><td>{<DisplayAmount amount={Number(r.total_expenses)} sourceCurrency={r.currency}/>}</td><td>{<DisplayAmount amount={Number(r.net_total)} sourceCurrency={r.currency}/>}</td><td>{r.transaction_count}</td></tr>)}
      </tbody></table></div>}
    </section>
  </main></CurrencyDisplayProvider>;
}
