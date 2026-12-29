import { and, eq, inArray, ne } from "drizzle-orm";
import { db, employees, notifications, outbox, roles, users } from "@/db";

type Note = { kind?: string; title: string; body?: string; href?: string; dedupe?: string };

export async function notify(to: string | string[] | null | undefined, note: Note) {
  const ids = [...new Set((Array.isArray(to) ? to : [to]).filter((x): x is string => Boolean(x)))];
  if (!ids.length) return 0;
  const rows = await db.insert(notifications).values(ids.map((employeeId) => ({ employeeId, ...note }))).onConflictDoNothing().returning({ id: notifications.id });
  return rows.length;
}
/** Everyone whose role grants a permission. */
export async function holders(permission: string) {
  const rows = await db.select({ id: users.employeeId, permissions: roles.permissions }).from(users).innerJoin(roles, eq(users.roleId, roles.id)).where(eq(users.active, true));
  return rows.filter((r) => r.permissions.includes("*") || r.permissions.includes(permission)).map((r) => r.id);
}
export const notifyHolders = async (permission: string, note: Note) => notify(await holders(permission), note);
export async function notifyDepartment(name: string, note: Note) {
  const rows = await db.query.departments.findMany({ where: (d, { eq }) => eq(d.name, name) });
  if (!rows.length) return 0;
  const people = await db.select({ id: employees.id }).from(employees).where(and(inArray(employees.departmentId, rows.map((r) => r.id)), ne(employees.status, "exited")));
  return notify(people.map((p) => p.id), note);
}
/** Puts an email in the outbox. The hourly job delivers it once SMTP is set. */
export const queueEmail = async (recipient: string, subject: string, body: string) => {
  if (recipient) await db.insert(outbox).values({ channel: "email", recipient, subject, body });
};
