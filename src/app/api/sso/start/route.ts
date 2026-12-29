import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { newToken } from "@/server/crypto";
import { origin, SSO_COOKIE, ssoConfig } from "@/server/sso";

export async function GET(req: Request) {
  const c = await ssoConfig().catch(() => null);
  if (!c) return Response.redirect(`${origin(req)}/login?error=sso`);
  const [state, verifier] = [newToken(), newToken()];
  (await cookies()).set(SSO_COOKIE, `${state}.${verifier}`, { httpOnly: true, sameSite: "lax", secure: origin(req).startsWith("https"), path: "/api/sso", maxAge: 600 });
  const url = new URL(c.authorize);
  url.search = new URLSearchParams({ response_type: "code", client_id: c.clientId, redirect_uri: `${origin(req)}/api/sso/callback`, scope: "openid email profile", state, code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256" }).toString();
  return Response.redirect(url.toString());
}
