import { unseal } from "./crypto";
import { getSetting } from "./settings";

export type SsoConfig = { issuer: string; clientId: string; clientSecret: string; authorize: string; token: string; userinfo: string };
/** Reads the sign-in addresses from the provider's OpenID Connect discovery document. */
export async function ssoConfig(): Promise<SsoConfig | null> {
  const s = await getSetting("security");
  if (!s.ssoIssuer.startsWith("https://") || !s.ssoClientId) return null;
  const issuer = s.ssoIssuer.replace(/\/$/, "");
  const r = await fetch(`${issuer}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(10_000) });
  if (!r.ok) return null;
  const d = (await r.json()) as { authorization_endpoint: string; token_endpoint: string; userinfo_endpoint: string };
  return { issuer, clientId: s.ssoClientId, clientSecret: unseal(s.ssoClientSecret), authorize: d.authorization_endpoint, token: d.token_endpoint, userinfo: d.userinfo_endpoint };
}
export const SSO_COOKIE = "impala_sso";
export const origin = (req: Request) => process.env.APP_URL ?? new URL(req.url).origin;
