import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

const ACCESS_COOKIE = "magnisa_personal_budget_access";

function secret() {
  const value = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!value) throw new Error("Configuration de sécurité personnelle indisponible.");
  return value;
}

export function createPersonalBudgetAccessToken(userId: string) {
  const payload = Buffer.from(JSON.stringify({
    sub: userId,
    exp: Date.now() + 60 * 60 * 1000,
    nonce: randomUUID(),
  })).toString("base64url");
  const signature = createHmac("sha256", secret()).update(payload).digest("base64url");
  return payload + "." + signature;
}

export function verifyPersonalBudgetAccessToken(userId: string, token: string | undefined) {
  if (!token) return false;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return false;
  const expected = createHmac("sha256", secret()).update(payload).digest("base64url");
  const suppliedBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (suppliedBuffer.length !== expectedBuffer.length || !timingSafeEqual(suppliedBuffer, expectedBuffer)) return false;
  try {
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {sub?:string;exp?:number};
    return decoded.sub === userId && typeof decoded.exp === "number" && decoded.exp > Date.now();
  } catch {
    return false;
  }
}

export const PERSONAL_BUDGET_ACCESS_COOKIE = ACCESS_COOKIE;

export function getSessionIdFromAccessToken(accessToken: string | undefined) {
  if (!accessToken) return null;
  try {
    const encodedClaims = accessToken.split(".")[1];
    if (!encodedClaims) return null;
    const claims = JSON.parse(Buffer.from(encodedClaims, "base64url").toString("utf8")) as { session_id?: unknown };
    return typeof claims.session_id === "string" ? claims.session_id : null;
  } catch {
    return null;
  }
}
