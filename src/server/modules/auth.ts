import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { db, loginDomains, sessions, users } from "@/db";
import { checkPassword, hashPassword } from "../crypto";
import { endSession, startSession, viewerByUser } from "../session";
import { getSetting } from "../settings";
import { audit } from "../audit";
import { authed, fail, publicProcedure, router } from "../trpc";

export async function assertLoginAllowed(email: string, ip: string) {
  const s = await getSetting("security");
  if (s.allowedIps.length && !s.allowedIps.includes(ip)) fail("Sign-in is not allowed from this network.", "FORBIDDEN");
  const domains = await db.select().from(loginDomains);
  if (domains.length && !domains.some((d) => email.endsWith(`@${d.domain}`))) fail("This email domain is not allowed to sign in.", "FORBIDDEN");
  return s;
}

export const authRouter = router({
  options: publicProcedure.query(async () => {
    const s = await getSetting("security");
    return { passwordLogin: s.passwordLogin, sso: Boolean(s.ssoIssuer && s.ssoClientId), ssoLabel: s.ssoLabel };
  }),
  login: publicProcedure.input(z.object({ email: z.email().transform((s) => s.toLowerCase()), password: z.string().min(1).max(200) })).mutation(async ({ input, ctx }) => {
    const s = await assertLoginAllowed(input.email, ctx.ip);
    if (!s.passwordLogin) fail("Password sign-in is turned off. Use company SSO.", "FORBIDDEN");
    const [u] = await db.select().from(users).where(eq(users.email, input.email));
    if (u?.lockedUntil && u.lockedUntil > new Date()) fail("Too many attempts. Try again in 15 minutes.", "FORBIDDEN");
    const ok = await checkPassword(input.password, u?.passwordHash ?? null);
    const viewer = ok && u ? await viewerByUser(u.id) : null;
    if (!viewer) {
      if (u) {
        const failed = u.failedLogins + 1;
        await db.update(users).set(failed >= 5 ? { failedLogins: 0, lockedUntil: new Date(Date.now() + 15 * 60_000) } : { failedLogins: failed }).where(eq(users.id, u.id));
      }
      return fail("The email or password is not right.");
    }
    await db.update(users).set({ failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() }).where(eq(users.id, u.id));
    await startSession(u.id);
    await audit({ actorId: viewer.id, actorName: viewer.name, module: "auth", action: "login", summary: `Signed in from ${ctx.ip}` });
    return { ok: true };
  }),
  logout: publicProcedure.mutation(async () => {
    await endSession();
    return { ok: true };
  }),
  me: authed.query(({ ctx }) => ctx.viewer),
  changePassword: authed.input(z.object({ current: z.string(), next: z.string().min(10, "Use at least 10 characters").max(200) })).mutation(async ({ ctx, input }) => {
    const [u] = await db.select().from(users).where(eq(users.id, ctx.viewer.userId));
    if (!(await checkPassword(input.current, u.passwordHash))) fail("Your current password is not right.");
    await db.update(users).set({ passwordHash: await hashPassword(input.next) }).where(eq(users.id, u.id));
    // Sign out everywhere, then sign this browser back in.
    await db.delete(sessions).where(and(eq(sessions.userId, u.id), ne(sessions.id, "")));
    await startSession(u.id);
    return { summary: "Changed their password" };
  }),
});
