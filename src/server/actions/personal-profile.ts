"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/current-org";
import {
  REGISTRATION_COUNTRY_CODE,
  REGISTRATION_REGIONS,
  NEW_USERNAME_PATTERN,
  isValidRegistrationRegion,
  normalizeUsername,
} from "@/lib/auth/magnisa-identity";

export async function savePersonalIdentity(formData: FormData) {
  const { supabase, user } = await requireUser();
  const fullName = String(formData.get("full_name") || "").trim();
  const username = normalizeUsername(String(formData.get("username") || ""));
  const region = String(formData.get("region_code") || "");
  const localityName = String(formData.get("locality_name") || "").trim();

  const [{ data: registered, error: registrationError }, { data: oldProfile, error: profileError }] = await Promise.all([
    supabase.rpc("has_magnisa_registration"),
    supabase.from("profiles").select("username").eq("id", user.id).single(),
  ]);
  if (registrationError || profileError || !oldProfile) {
    throw new Error("Impossible de vérifier les informations de ton profil.");
  }
  if (fullName.length < 2 || fullName.length > 120 ||
      (username !== oldProfile.username && !NEW_USERNAME_PATTERN.test(username))) {
    throw new Error("Le nouveau nom d’utilisateur doit comporter de 3 à 10 lettres.");
  }
  if (!registered && (!isValidRegistrationRegion(REGISTRATION_COUNTRY_CODE, region) ||
      localityName.length < 2 || localityName.length > 160)) {
    throw new Error("Région ou localité d'inscription invalide.");
  }

  const { error } = registered
    ? await supabase.rpc("claim_magnisa_identity", {
        p_full_name: fullName, p_username: username, p_country: "", p_locality: "",
      })
    : await supabase.rpc("claim_magnisa_identity_with_location", {
        p_full_name: fullName, p_username: username,
        p_region_code: region, p_locality_name: localityName,
      });
  if (error) {
    if (error.code === "23505") throw new Error("Ce nom d’utilisateur est déjà utilisé.");
    throw new Error(error.message || "Impossible d'enregistrer ton identité MAGNISA.");
  }
  revalidatePath("/espace-personnel/identite");
  revalidatePath("/espace-personnel/identite/modifier");
  revalidatePath("/mon-profil");
}
