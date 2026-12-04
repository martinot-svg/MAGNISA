import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const email = process.env.TEST_EMAIL;
const password = process.env.TEST_PASSWORD;
if (!url || !anon || !email || !password) throw new Error("Personal workspace UI seed requires isolated local Supabase credentials.");

const client = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
const signed = await client.auth.signInWithPassword({ email, password });
if (signed.error) throw signed.error;
const created = await client.rpc("create_organization", {
  p_name: "MAGNISA Personal Workspace UI " + Date.now(),
  p_currency: "MGA",
});
if (created.error || !created.data) throw created.error || new Error("Could not seed the personal workspace UI organization.");
console.log("Seeded isolated personal workspace UI organization:", created.data);
