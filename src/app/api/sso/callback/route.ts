import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { db, users } from "@/db";
import { audit } from "@/server/audit";
import { assertLoginAllowed } from "@/server/modules/auth";
import { clientIp, startSession, viewerByUser } from "@/server/session";
import { origin, SSO_COOKIE, ssoConfig } from "@/server/sso";

export async function GET(req: Request) {
  const base = origin(req);
  const no = (why: string) => Response.redirect(`${base}/login?error=${why}`);
  const q = new URL(req.url).searchParams;
  const jar = await cookies();
  const [state, verifier] = (jar.get(SSO_COOKIE)?.value ?? "").split(".");
  jar.delete({ name: SSO_COOKIE, path: "/api/sso" });
  const code = q.get("code");
  if (!state || !code || q.get("state") !== state) return no("sso");
  try {
    const c = await ssoConfig();
    if (!c) return no("sso");
    const t = await fetch(c.token, { method: "POST", body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: `${base}/api/sso/callback`, client_id: c.clientId, client_secret: c.clientSecret, code_verifier: verifier }), signal: AbortSignal.timeout(10_000) });
    if (!t.ok) return no("sso");
    const { access_token } = (await t.json()) as { access_token: string };
    const me = await fetch(c.userinfo, { headers: { authorization: `Bearer ${access_token}` }, signal: AbortSignal.timeout(10_000) });
    const { email, email_verified } = (await me.json()) as { email?: string; email_verified?: boolean };
    if (!email || email_verified === false) return no("email");
    await assertLoginAllowed(email.toLowerCase(), await clientIp());
    const [u] = await db.select().from(users).where(eq(users.email, email.toLowerCase()));
    const v = u && (await viewerByUser(u.id));
    if (!v) return no("unknown");
    await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, u.id));
    await startSession(u.id);
    await audit({ actorId: v.id, actorName: v.name, module: "auth", action: "sso", summary: "Signed in with company SSO" });
    return Response.redirect(base);
  } catch {
    return no("sso");
  }
}
