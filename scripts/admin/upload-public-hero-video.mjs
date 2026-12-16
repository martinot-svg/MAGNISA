import { readFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";

const filePath = process.argv[2];
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const maxBytes = 100 * 1024 * 1024;
const destination = "landing/magnisa-hero.mp4";

if (!filePath || !supabaseUrl || !serviceRoleKey) {
  throw new Error("Usage: SUPABASE_SERVICE_ROLE_KEY=... NEXT_PUBLIC_SUPABASE_URL=... node scripts/admin/upload-public-hero-video.mjs <local-mp4>");
}

const bytes = await readFile(filePath);
if (bytes.length < 12 || bytes.length > maxBytes) {
  throw new Error("La vidéo doit peser entre 12 octets et 100 Mio.");
}
if (bytes.toString("ascii", 4, 8) !== "ftyp") {
  throw new Error("Le fichier ne possède pas une signature MP4 valide.");
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const { error } = await supabase.storage.from("public-assets").upload(destination, bytes, {
  contentType: "video/mp4",
  cacheControl: "3600",
  upsert: true,
});
if (error) throw new Error("Upload sécurisé impossible : " + error.message);
process.stdout.write("Vidéo héro mise à jour dans public-assets/landing/magnisa-hero.mp4\n");
