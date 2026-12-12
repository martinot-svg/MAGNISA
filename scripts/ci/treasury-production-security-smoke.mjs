const base = (process.env.NEXT_PUBLIC_APP_URL || "https://magnisa.vercel.app").replace(/\/$/, "");
const protectedPaths = ["/tresorerie", "/dashboard", "/factures", "/comptabilite"];
const assert = (condition, message) => { if (!condition) throw new Error(message); };

const home = await fetch(base + "/", { redirect: "manual", signal: AbortSignal.timeout(20000) });
assert(home.status >= 200 && home.status < 400, "La production ne répond pas correctement sur / : HTTP " + home.status);
console.log("OK production publique / : HTTP " + home.status);

const login = await fetch(base + "/login", { redirect: "manual", signal: AbortSignal.timeout(20000) });
assert(login.status >= 200 && login.status < 400, "La page de connexion est inaccessible : HTTP " + login.status);

for (const path of protectedPaths) {
  const response = await fetch(base + path, { redirect: "manual", signal: AbortSignal.timeout(20000) });
  const location = response.headers.get("location");
  assert([301, 302, 303, 307, 308].includes(response.status),
    path + " doit rediriger un visiteur non authentifié, reçu HTTP " + response.status);
  assert(location, path + " ne fournit aucune destination de redirection.");
  const destination = new URL(location, base);
  assert(destination.origin === new URL(base).origin && destination.pathname === "/login",
    path + " ne redirige pas vers la connexion MAGNISA : " + destination.href);
  assert(destination.pathname === "/login",
    path + " doit rester protégé et rediriger vers /login.");
  console.log("Destination observée pour " + path + " : " + destination.pathname + destination.search);
  console.log("OK route protégée " + path + " : HTTP " + response.status + " → /login");
}
console.log("OK sécurité de base : aucune route protégée n'est exposée sans session.");
