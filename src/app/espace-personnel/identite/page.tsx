import Link from "next/link";
import { requireUser } from "@/lib/current-org";
import { PersonalSpaceDetail } from "@/components/personal-space-detail";

export default async function PersonalIdentityPage() {
  const { supabase, user } = await requireUser();
  const { data: profile, error } = await supabase.from("profiles").select("full_name,username,public_id,email").eq("id", user.id).maybeSingle();
  if (error) throw new Error("Impossible de charger ton identité.");
  return <PersonalSpaceDetail title="Mon identité" description="Informations de ton compte personnel.">
    <section className="card section">
      <h2>Informations du compte</h2>
      <p><strong>{profile?.full_name || "Profil à compléter"}</strong></p>
      <p>@{profile?.username || "à définir"} · {profile?.email || user.email || ""}</p>
      <p className="muted">ID MAGNISA : {profile?.public_id || "Attribution en cours"}</p>
      <p className="muted">Ton compte personnel est indépendant des données de chaque entreprise.</p>
      <Link className="button" href="/espace-personnel/identite/modifier">Modifier mon profil</Link>
    </section>
  </PersonalSpaceDetail>;
}
