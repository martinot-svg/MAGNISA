import Link from "next/link";
import { requireUser } from "@/lib/current-org";
import { REGISTRATION_COUNTRY_NAME, REGISTRATION_REGIONS, USERNAME_PATTERN } from "@/lib/auth/magnisa-identity";
import { PersonalSpaceDetail } from "@/components/personal-space-detail";
import { PendingSubmitButton } from "@/components/pending-submit-button";
import { savePersonalIdentity } from "@/server/actions/personal-profile";

export default async function EditPersonalIdentityPage() {
  const { supabase, user } = await requireUser();
  const [{ data: profile, error }, { data: registered, error: registrationError }] = await Promise.all([
    supabase.from("profiles").select("full_name,username").eq("id", user.id).maybeSingle(),
    supabase.rpc("has_magnisa_registration"),
  ]);
  if (error || !profile) throw new Error("Profil indisponible.");
  if (registrationError) throw new Error("Impossible de vérifier le lieu d'inscription.");

  return <PersonalSpaceDetail title="Modifier mon identité" description="Modifie les informations de ton compte MAGNISA. Ces informations restent liées à ton compte personnel, indépendamment de tes entreprises.">
    <section className="card section">
      <form action={savePersonalIdentity} className="form">
        <label htmlFor="personal-full-name">Nom complet
          <input id="personal-full-name" name="full_name" required minLength={2} maxLength={120} autoComplete="name" defaultValue={profile.full_name || ""} />
        </label>
        <label htmlFor="personal-username">Nom d’utilisateur (@)
          <input id="personal-username" name="username" required minLength={3} maxLength={30} autoComplete="username"
            pattern={USERNAME_PATTERN.source.slice(1,-1)} defaultValue={profile.username || ""} />
          <small>Tout nouveau nom doit comporter de 3 à 10 lettres minuscules. Une modification ultérieure reste soumise au délai de sécurité MAGNISA.</small>
        </label>
        {!registered ? <>
          <label>Pays au moment de l'inscription
            <input value={REGISTRATION_COUNTRY_NAME} readOnly />
            <input type="hidden" name="country_code" value="MG" />
          </label>
          <label htmlFor="personal-region">Région d'inscription
            <select id="personal-region" name="region_code" required defaultValue="">
              <option value="" disabled>Sélectionner une région</option>
              {REGISTRATION_REGIONS.map(item => <option key={item.code} value={item.code}>{item.name}</option>)}
            </select>
          </label>
          <label htmlFor="personal-locality">Ville, commune, fokontany ou village d'inscription
            <input id="personal-locality" name="locality_name" required minLength={2} maxLength={160} />
          </label>
        </> : null}
        <PendingSubmitButton pendingLabel="Enregistrement en cours…">Enregistrer mon profil</PendingSubmitButton>
      </form>
      <p><Link className="button" href="/espace-personnel/identite">Annuler et revenir à Mon identité</Link></p>
    </section>
  </PersonalSpaceDetail>;
}
