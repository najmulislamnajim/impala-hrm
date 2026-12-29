import { and, eq, gt } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { db, employees, roles, sessions, users } from "@/db";
import type { Permission } from "@/lib/permissions";
import { ALL_PERMISSIONS } from "@/lib/permissions";
import { newToken, sha256 } from "./crypto";
import { getSetting } from "./settings";

export const COOKIE = "impala_session";

export type Viewer = {
  userId: string;
  id: string;
  name: string;
  email: string;
  title: string;
  companyId: string;
  departmentId: string;
  role: { id: string; name: string; scope: "all" | "team" | "self"; includeIndirect: boolean };
  permissions: Permission[];
};

export const clientIp = async () => (await headers()).get("x-forwarded-for")?.split(",")[0].trim() ?? "local";

export async function startSession(userId: string) {
  const token = newToken();
  const { sessionHours } = await getSetting("security");
  const expiresAt = new Date(Date.now() + sessionHours * 3_600_000);
  const h = await headers();
  await db.insert(sessions).values({ id: sha256(token), userId, expiresAt, ip: await clientIp(), userAgent: h.get("user-agent")?.slice(0, 200) ?? "" });
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: (h.get("x-forwarded-proto") ?? "http") === "https", path: "/", expires: expiresAt });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await db.delete(sessions).where(eq(sessions.id, sha256(token)));
  jar.delete(COOKIE);
}

export async function viewerByUser(userId: string): Promise<Viewer | null> {
  const [row] = await db.select().from(users).innerJoin(employees, eq(users.employeeId, employees.id)).innerJoin(roles, eq(users.roleId, roles.id)).where(and(eq(users.id, userId), eq(users.active, true)));
  if (!row || row.employees.status === "exited") return null;
  const { employees: e, roles: r, users: u } = row;
  return {
    userId: u.id, id: e.id, name: e.name, email: u.email, title: e.title, companyId: e.companyId, departmentId: e.departmentId,
    role: { id: r.id, name: r.name, scope: r.scope, includeIndirect: r.includeIndirect },
    permissions: r.permissions.includes("*") ? ALL_PERMISSIONS : (r.permissions as Permission[]),
  };
}

export const getViewer = cache(async (): Promise<Viewer | null> => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [s] = await db.select().from(sessions).where(and(eq(sessions.id, sha256(token)), gt(sessions.expiresAt, new Date())));
  return s ? viewerByUser(s.userId) : null;
});
